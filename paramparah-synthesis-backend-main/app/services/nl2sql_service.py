# app/services/nl2sql_service.py
"""
Self-contained NL-to-SQL execution service.

Encapsulates the full pipeline:
  few_shot retrieval → SQL generation → validation → error correction → execution

Called by:
  - Existing graph nodes (as thin wrappers — behaviour unchanged)
  - why_executor (per sub-question, in parallel)

Returns a clean NL2SQLResult dataclass — no QUERY_ERROR string prefixes,
no graph state manipulation. Callers decide what to do with errors.
"""
import re
import math
import logging
from dataclasses import dataclass, field

from langchain_core.messages import SystemMessage
from langchain_core.output_parsers.string import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from app.core.config import settings
from app.utils.llm_factory import get_structured_llm
from app.utils.llm_retry import aretry
from app.services.prompt_builder import PromptBuilderService
from app.services.period.calconfig import today_in
from app.services.period.provider import get_calendar
from app.services.period.runtime import bind_sql, finish_binding
from app.utils.csv_formatter import parse_sql_result_dict, format_csv_style
from app.utils.sql_context_extracter import extract_sql_context
from app.utils.sql_validator import SqlValidator
from app.utils.query_parser import SQLQueryProcessor
from app.utils.token_tracker import TokenCountingCallback, log_token_usage
from app.db.source_db import get_source_db

log = logging.getLogger(__name__)

builder = PromptBuilderService()

# Structured-output LLM for SQL generation/correction — model choice
# controlled by settings.USE_SONNET_MODEL (see app.utils.llm_factory).
sql_llm = get_structured_llm(temperature=0, max_retries=2)


# ---------------------------------------------------------------------------
# Result dataclass
# ---------------------------------------------------------------------------

@dataclass
class NL2SQLResult:
    """
    Clean result object returned by run_nl2sql().

    success     — True if SQL ran and returned data (even empty rows)
    sql         — the final SQL query that was executed (or attempted)
    rows        — list of result dicts (empty list on failure)
    csv         — CSV-formatted string of rows (empty string on failure)
    sql_context — extracted context string for citation / summary prompts
    error       — human-readable error message, None on success
    tokens      — accumulated token counts across all internal LLM calls
    attempts    — how many generation attempts were made
    pagination  — pagination meta for page 1 so chart_generator can reuse the
                  rows without re-executing the query
    time_period — the stored period object after binding (app.services.period.model), or None when the question
                  named no period; its sql_template is what makes the answer's period editable
    """
    success: bool
    sql: str | None
    rows: list[dict]
    csv: str
    sql_context: str
    error: str | None
    tokens: dict = field(default_factory=lambda: {
        "input_tokens": 0,
        "output_tokens": 0,
        "total_tokens": 0,
    })
    attempts: int = 1
    pagination: dict = field(default_factory=dict)
    time_period: dict | None = None


# ---------------------------------------------------------------------------
# Debug helpers
# ---------------------------------------------------------------------------

def _dump_prompt_to_file(
    prompt: str,
    question: str,
    table_names: list,
    attempt: int,
) -> None:
    """
    Writes the full LLM prompt to a timestamped file in logs/nl2sql_debug/.

    Enabled only when NL2SQL_DEBUG=1 env var is set.
    Each call creates one file named:
      logs/nl2sql_debug/YYYYMMDD_HHMMSS_attempt{N}_{first40chars_of_question}.txt

    The file contains:
      - The question and tables
      - The complete system prompt sent to the LLM
    This makes it easy to diff between a working standalone call
    and a failing why-pipeline call to find the prompt difference.
    """
    from datetime import datetime
    from pathlib import Path

    debug_dir = Path("logs/nl2sql_debug")
    debug_dir.mkdir(parents=True, exist_ok=True)

    ts        = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    q_slug    = "".join(c if c.isalnum() or c in " _-" else "_" for c in question[:40]).strip()
    filename  = debug_dir / f"{ts}_attempt{attempt}_{q_slug}.txt"

    try:
        with open(filename, "w", encoding="utf-8") as f:
            f.write(f"QUESTION:    {question}")
            f.write(f"TABLES:      {table_names}")
            f.write(f"ATTEMPT:     {attempt}")
            f.write(f"TIMESTAMP:   {datetime.now().isoformat()}")
            f.write("=" * 80 + "")
            f.write("FULL PROMPT:")
            f.write(prompt)
        log.info("NL2SQL_DEBUG: prompt written to %s", filename)
    except Exception as e:
        log.warning("NL2SQL_DEBUG: could not write debug file: %s", e)


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------


def _accumulate(tokens: dict, callback: TokenCountingCallback) -> dict:
    """Adds callback token counts into the running tokens dict."""
    new = callback.get_tokens()
    return {
        "input_tokens":  tokens["input_tokens"]  + new.get("input_tokens", 0),
        "output_tokens": tokens["output_tokens"] + new.get("output_tokens", 0),
        "total_tokens":  tokens["total_tokens"]  + new.get("total_tokens", 0),
    }


def _clean_sql(raw: str) -> str:
    """
    Extracts the raw SQL from LLM output.

    Handles:
      - Markdown fences (```sql ... ```)
      - Chat-history format bleed: the LLM sometimes mimics the
        "**Executed SQL Query:**" / "**Result Preview**" format it
        sees in the chat_history_for_sql history view (see
        app.services.chat_history_service). Strip those headers and
        truncate at the preview section so only the SQL remains.
    """
    text = raw.strip()

    # 1. If wrapped in a markdown fence, extract just the SQL inside
    fence_match = re.search(r"```(?:sql|SQL)?\s*(.*?)\s*```", text, flags=re.DOTALL)
    if fence_match:
        return fence_match.group(1).strip()

    # 2. Strip "**Executed SQL Query:**" prefix if present
    text = re.sub(r"^\*\*Executed SQL Query:\*\*\s*", "", text, flags=re.IGNORECASE).strip()

    # 3. Truncate at "**Result Preview" section (and anything after)
    text = re.sub(r"\*\*Result Preview.*", "", text, flags=re.DOTALL | re.IGNORECASE).strip()

    return text


def _format_few_shot(examples: list[dict]) -> str:
    if not examples:
        return "No examples found."
    return "\n---\n".join(
        f"Question: {ex['question']}\nSQL Query: {ex['sql_query']}"
        for ex in examples
    )


# ---------------------------------------------------------------------------
# Public service function
# ---------------------------------------------------------------------------

async def run_nl2sql(
    question: str,
    table_names: list[str],
    current_date_time: str,
    current_financial_year: str,
    current_financial_quarter: str,
    chat_history: list | None = None,
    result_size_override: int | None = None,
    # Semantic layer context — when provided, build_semantic_sql_prompt is
    # used instead of build_sql_prompt and schema is NOT fetched from the DB.
    semantic_schema: dict | None = None,
    semantic_matched_terms: list | None = None,
    semantic_business_rules: list | None = None,
    semantic_tribal_knowledge: list | None = None,
    semantic_matched_examples: list | None = None,
    # Only passed for response_source="both" turns — the /context/auto
    # response's own explanation of how it split the question across both
    # sources, so SQL generation knows exactly which part is its to answer
    # instead of returning QUERY_ERROR for a compound question. See
    # PromptBuilderService.build_semantic_sql_prompt.
    routing_reasoning: str | None = None,
    # The period the question names (app.services.period): the SQL is told to write its dates as tokens, which are
    # rendered with the resolved dates before it runs and kept in the stored template. None = no period.
    time_period: dict | None = None,
    # Optional async callback (str) -> None for pushing live status messages
    # to the UI (e.g. retry notifications). Injected from the graph state.
    status_callback=None,
) -> NL2SQLResult:
    """
    Runs the full NL-to-SQL pipeline for a single question.

    Pipeline:
      1. Generate SQL once (full semantic prompt + LLM)
      2. Validate SQL (SqlValidator — deterministic, no LLM)
      3. Execute SQL (Source DB) — return on success
      4. If validation or execution fails → correction loop (max 2 attempts)
         Each correction feeds (failed_sql + error + schema + question) to the LLM.
         The corrected SQL carries forward; never regenerates from the full prompt.

    Returns an NL2SQLResult for every SQL-level outcome (invalid SQL, execution
    errors, insufficient schema). The LLM calls themselves are retried once on
    transient failures (rate limit / 5xx / timeout); an outage that survives
    that retry is raised to the caller, which owns the turn (the chat runner
    reports it as a typed `error`, why_executor records the step as failed).
    """
    chat_history = chat_history or []
    tokens: dict = {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0}

    # ------------------------------------------------------------------
    # Step 1 — Few-shot retrieval (Commented out for now — can re-enable when feedback index is populated.)
    # ------------------------------------------------------------------
    # examples = azure_ai_search_service.search_similar_examples(question, k=3)
    # formatted_examples = _format_few_shot(examples)
    # log.info("Few-shot retrieval: %d examples found for question %r", len(examples), question)

    # ------------------------------------------------------------------
    # Step 2 — Setup
    # ------------------------------------------------------------------
    sql_query: str | None = None
    last_error: str | None = None

    # The period: only while the feature is on. `final_period` is what is stored with the answer once the SQL is bound.
    calendar = get_calendar()
    today = today_in(calendar)
    active_period = time_period if (time_period and settings.ENABLE_TIME_PERIOD) else None
    final_period = active_period

    def _prepare(candidate: str) -> tuple[str, str | None]:
        """(the SQL to run, a problem to send back to the LLM). With a period: the tokens are verified and rendered
        (or the exact dates it copied are converted); the SQL always runs rendered, the correction sees the template."""
        nonlocal final_period
        if active_period is None:
            return candidate, None
        bind = bind_sql(candidate, active_period, calendar, today)
        if bind.problems:
            return candidate, "The time period tokens are used wrongly: " + "; ".join(bind.problems)
        final_period = finish_binding(active_period, bind, calendar, today)
        return bind.sql, None

    async def _emit_status(message: str) -> None:
        """Pushes a status message to the UI if a callback is wired (non-fatal)."""
        if status_callback is None:
            return
        try:
            await status_callback(message)
        except Exception as cb_err:
            log.warning("status_callback failed (non-fatal): %s", cb_err)

    async def _finalize(sql: str) -> "NL2SQLResult | None":
        """
        Executes a validated SQL query.
        Returns a successful NL2SQLResult on success, or None on failure
        (sets last_error so the loop can correct / retry).
        """
        nonlocal last_error
        source_db = get_source_db()
        try:
            rows = source_db._execute(sql)
            cap = (
                result_size_override
                if result_size_override is not None
                else settings.SQL_RESULT_MAX_LENGTH
            )
            if len(rows) > cap:
                rows = rows[:cap]
            csv_str = format_csv_style(parse_sql_result_dict(rows))
            sql_ctx = extract_sql_context(sql)

            # Build page-1 pagination meta so chart_generator can reuse these
            # rows instead of re-executing the query. total_rows comes from a
            # count query (matches execute_paginated_query's behaviour).
            total_rows = len(rows)
            try:
                count_sql = SQLQueryProcessor.generate_count_query(sql.strip().rstrip(";"))
                count_res = source_db._execute(count_sql)
                if count_res and len(count_res) > 0:
                    total_rows = count_res[0].get("total_count", total_rows)
            except Exception as count_err:
                log.warning("Count query failed (using row count): %s", count_err)

            pagination_meta = {
                "current_page": 1,
                "page_size": cap,
                "total_rows": total_rows,
                "total_pages": math.ceil(total_rows / cap) if cap else 1,
            }

            log.info(
                "run_nl2sql: executed successfully, %d rows (total %d) for question %r.",
                len(rows), total_rows, question,
            )
            return NL2SQLResult(
                success=True,
                sql=sql,
                rows=rows,
                csv=csv_str,
                sql_context=sql_ctx,
                error=None,
                tokens=tokens,
                pagination=pagination_meta,
                time_period=final_period,
            )
        except Exception as exc:
            last_error = f"SQL execution error: {exc}"
            log.error(
                "run_nl2sql: execution failed for question %r: %s",
                question, last_error,
            )
            return None

    # ------------------------------------------------------------------
    # Step 2 — Initial SQL generation (once, full semantic prompt)
    # ------------------------------------------------------------------
    sql_prompt = builder.build_semantic_sql_prompt(
        semantic_schema=semantic_schema or {},
        semantic_matched_terms=semantic_matched_terms or [],
        semantic_business_rules=semantic_business_rules or [],
        semantic_tribal_knowledge=semantic_tribal_knowledge or [],
        semantic_matched_examples=semantic_matched_examples or [],
        selected_table_names=table_names,
        chat_history=chat_history,
        context_vars={
            "current_date_time": current_date_time,
            "current_financial_year": current_financial_year,
            "current_financial_quarter": current_financial_quarter,
        },
        routing_reasoning=routing_reasoning,
        period_block=builder.build_period_block(active_period, calendar, today) if active_period else None,
    )

    import os
    if os.getenv("NL2SQL_DEBUG") == "1":
        _dump_prompt_to_file(
            prompt=sql_prompt,
            question=question,
            table_names=table_names,
            attempt=1,
        )

    prompt = ChatPromptTemplate.from_messages([
        SystemMessage(content=sql_prompt),
        MessagesPlaceholder(variable_name="chat_history"),
        ("human", "{question}"),
    ])
    chain = prompt | sql_llm | StrOutputParser()

    token_cb = TokenCountingCallback()
    raw_response = await aretry(lambda: chain.ainvoke(
        {"chat_history": chat_history, "question": question},
        config={"callbacks": [token_cb]},
    ))
    log_token_usage("nl2sql_service.generation.attempt_1", token_cb.get_tokens())
    tokens = _accumulate(tokens, token_cb)

    candidate_sql = _clean_sql(raw_response)
    log.info("Generated SQL (attempt 1):\n%s", candidate_sql)

    # LLM signalled the schema is insufficient — no point correcting.
    if candidate_sql.startswith("QUERY_ERROR"):
        last_error = candidate_sql.replace("QUERY_ERROR:", "").strip()
        log.error(
            "SQL generation QUERY_ERROR — schema insufficient for question %r: %s",
            question, last_error,
        )
        return NL2SQLResult(
            success=False,
            sql=None,
            rows=[],
            csv="",
            sql_context="",
            error=f"Insufficient schema: {last_error}",
            tokens=tokens,
            attempts=1,
        )

    sql_query = candidate_sql
    validator = SqlValidator()

    # ------------------------------------------------------------------
    # Step 3 — Validate & execute the initial SQL
    # ------------------------------------------------------------------
    run_sql, period_problem = _prepare(candidate_sql)
    validation = validator.validate_read_only_sql(run_sql) if period_problem is None else None
    if validation is not None and validation.is_valid:
        await _emit_status("Executing SQL query...")
        result = await _finalize(run_sql)
        if result is not None:
            return result
        # Execution failed — last_error set by _finalize; fall through to correction.
        await _emit_status("Query failed — retrying with corrections...")
    else:
        last_error = period_problem or validation.error_message
        log.warning("Initial SQL validation failed: %s — entering correction loop.", last_error)
        await _emit_status("Correcting the query...")

    # ------------------------------------------------------------------
    # Step 4 — Correction loop (max 2 correction attempts)
    # Each iteration feeds the previous failed SQL + error forward.
    # Never regenerates from the full prompt — only corrects.
    # ------------------------------------------------------------------
    correction_schema_text = builder._format_schema_block(semantic_schema)

    for correction_attempt in range(1, 3):
        log.info(
            "SQL correction attempt %d/2 for question %r. Last error: %s",
            correction_attempt, question, last_error,
        )

        correction_prompt = builder.build_sql_error_correction_prompt(
            failed_sql=candidate_sql,
            error_message=last_error,
            schema_text=correction_schema_text,
            attempt_number=correction_attempt,
            question=question,
        )
        correction_chain = (
            ChatPromptTemplate.from_messages([
                SystemMessage(content=correction_prompt),
                ("human", "Fix the SQL query based on the error and schema above. Return only the corrected SQL."),
            ])
            | sql_llm
            | StrOutputParser()
        )
        corr_cb = TokenCountingCallback()
        corrected_raw = await aretry(lambda: correction_chain.ainvoke(
            {}, config={"callbacks": [corr_cb]}
        ))
        log_token_usage(
            f"nl2sql_service.correction.attempt_{correction_attempt}", corr_cb.get_tokens()
        )
        tokens = _accumulate(tokens, corr_cb)

        candidate_sql = _clean_sql(corrected_raw)
        sql_query = candidate_sql
        log.info("Corrected SQL (correction %d):\n%s", correction_attempt, candidate_sql)

        run_sql, period_problem = _prepare(candidate_sql)
        corr_validation = validator.validate_read_only_sql(run_sql) if period_problem is None else None
        if corr_validation is None or not corr_validation.is_valid:
            last_error = period_problem or corr_validation.error_message
            log.warning(
                "Corrected SQL still invalid on correction %d: %s",
                correction_attempt, last_error,
            )
            continue

        await _emit_status("Executing corrected SQL query...")
        result = await _finalize(run_sql)
        if result is not None:
            return result
        # Execution failed — last_error updated by _finalize; next correction iteration picks it up.
        if correction_attempt < 2:
            await _emit_status("Still failing — applying another correction...")

    # All attempts exhausted
    log.error(
        "run_nl2sql: all correction attempts exhausted for question %r. Last error: %s",
        question, last_error,
    )
    return NL2SQLResult(
        success=False,
        sql=sql_query,
        rows=[],
        csv="",
        sql_context="",
        error=last_error or "All correction attempts failed.",
        tokens=tokens,
        attempts=3,
        time_period=final_period,
    )