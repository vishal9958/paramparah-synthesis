# app/graph/why_nodes.py
"""
Nodes for the why / diagnostic investigation graph.

Node inventory:
  why_reframe       — LLM call 1: structured understanding + ambiguity detection
  why_clarify       — Terminal: formats clarification question, sets reframe_pending
  why_planner       — LLM call 2: generates investigation plan (Phase 3)
  why_executor      — Orchestrator: runs all steps in parallel (Phase 4)
  why_synthesizer   — LLM call 3: final answer from all findings (Phase 4)

Phase 2 implements: why_reframe, why_clarify
Phase 3 implements: why_planner
Phase 4 implements: why_executor, why_synthesizer
"""
import json
import logging
import asyncio

from langchain_core.messages import SystemMessage
from langchain_core.output_parsers.string import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
from app.utils.llm_factory import get_reasoning_llm, get_structured_llm

from app.graph.why_state import WhyGraphState, WhyReframe
from app.services.prompt_builder import PromptBuilderService
from app.services.semantic_layer_service import (
    fetch_ontology_terms,
    fetch_why_rules,
    fetch_structured_context,
)
from app.services.why_semantic_layer import (
    format_terms_for_reframe,
    format_terms_for_planner,
    format_kpi_terms_for_synthesis,
    format_why_rules,
)
from app.utils.llm_retry import aretry, astream_text
from app.utils.token_tracker import TokenCountingCallback, log_token_usage

log = logging.getLogger(__name__)

builder = PromptBuilderService()

# Reasoning LLM — free-form text: why_reframe, per-step insights, why_synthesizer.
llm = get_reasoning_llm(temperature=0, max_retries=2)

# Structured-output LLM — why_planner's investigation plan generation.
# Model choice controlled by settings.USE_SONNET_MODEL (see app.utils.llm_factory).
structured_llm = get_structured_llm(temperature=0, max_retries=2)


# ---------------------------------------------------------------------------
# why_reframe
# ---------------------------------------------------------------------------

async def why_reframe(state: WhyGraphState) -> WhyGraphState:
    """
    LLM Call 1 — converts the user's why question into a structured spec.

    Reads:  question, chat_history_for_narrative, current_date_time, current_financial_year,
            current_financial_quarter, is_followup, prior_reframe

    Writes: why_reframe (WhyReframe dict)
            input_tokens, output_tokens, total_tokens (accumulated)
    """
    log.info("---NODE: why_reframe---")

    # If this is a follow-up turn (user answered a clarification),
    # merge the prior reframe with the new answer before re-running.
    question = state["question"]
    if state.get("is_followup") and state.get("prior_reframe"):
        # Inject the prior context so the LLM has full picture
        prior = state["prior_reframe"]
        question = (
            f"[Prior context: investigating '{prior.get('subject', '')}', "
            f"scope: {prior.get('scope', {})}]\n\n"
            f"User's clarification: {question}"
        )
        log.info("why_reframe: follow-up turn — injecting prior context.")

    # Fetch ontology terms + why-rules ONCE from the semantic intelligence
    # layer (in parallel). Stored in state so why_planner / why_synthesizer
    # reuse them without any further API calls.
    ontology_terms: list = []
    why_rules: list = []
    semantic_layer_text: str | None = None
    try:
        ontology_terms, why_rules = await asyncio.gather(
            fetch_ontology_terms(),
            fetch_why_rules(),
        )
        semantic_layer_text = format_terms_for_reframe(ontology_terms)
    except Exception as e:
        log.warning(
            "why_reframe: semantic layer fetch failed (%s) — "
            "continuing with a placeholder (no semantic layer data available).", e,
        )

    # Build prompt (semantic_layer_text=None → builder substitutes a placeholder;
    # there is no hardcoded fallback dataset)
    prompt_str = builder.build_why_reframe_prompt(
        context_vars=state,
        semantic_layer_text=semantic_layer_text,
    )

    prompt = ChatPromptTemplate.from_messages([
        SystemMessage(content=prompt_str),
        MessagesPlaceholder(variable_name="chat_history_for_narrative"),
        ("human", "{question}"),
    ])

    chain = prompt | llm | StrOutputParser()

    token_cb = TokenCountingCallback()
    raw_response = await aretry(lambda: chain.ainvoke(
        {
            "chat_history_for_narrative": state.get("chat_history_for_narrative", []),
            "question": question,
        },
        config={"callbacks": [token_cb]},
    ))
    tokens = token_cb.get_tokens()
    log_token_usage("why_reframe", tokens)

    # Parse the JSON response
    reframe: WhyReframe | None = None
    try:
        # Strip markdown fences if present
        clean = raw_response.strip()
        if clean.startswith("```"):
            clean = clean.split("```")[1]
            if clean.startswith("json"):
                clean = clean[4:]
        reframe = json.loads(clean.strip())
        log.info("why_reframe parsed: %s", reframe)
    except (json.JSONDecodeError, ValueError) as e:
        log.error("why_reframe: failed to parse LLM output: %s\nRaw: %s", e, raw_response)
        # Fallback — treat as needing clarification rather than crashing
        reframe = {
            "subject": state["question"],
            "scope": {},
            "comparison": None,
            "follow_up_needed": True,
            "follow_up_question": (
                "I had trouble understanding your question. "
                "Could you rephrase what you'd like me to investigate?"
            ),
        }

    return {
        "why_reframe": reframe,
        "ontology_terms": ontology_terms,
        "why_rules": why_rules,
        "input_tokens":  state.get("input_tokens", 0)  + tokens.get("input_tokens", 0),
        "output_tokens": state.get("output_tokens", 0) + tokens.get("output_tokens", 0),
        "total_tokens":  state.get("total_tokens", 0)  + tokens.get("total_tokens", 0),
    }


# ---------------------------------------------------------------------------
# why_clarify
# ---------------------------------------------------------------------------

async def why_clarify(state: WhyGraphState) -> WhyGraphState:
    """
    Terminal node — formats and stores the clarification question.

    Called when why_reframe sets follow_up_needed = True.
    Sets why_stage = 'reframe_pending' so chat_service knows to:
      1. Stream the clarification question to the user
      2. Save the Message with why_stage = 'reframe_pending' + why_plan = null
      3. On the next user message, detect the pending stage and resume

    Reads:  why_reframe
    Writes: final_response, why_stage
    """
    log.info("---NODE: why_clarify---")

    reframe = state.get("why_reframe", {})
    follow_up_q = reframe.get("follow_up_question") or (
        "Could you give me a bit more context so I can investigate this properly?"
    )
    follow_up_options = reframe.get("follow_up_options") or []

    # Wrap in a friendly prefix so it reads naturally in the chat UI
    response = (
        f"Before I start investigating, I have a quick question:\n\n"
        f"{follow_up_q}"
    )

    return {
        "final_response": response,
        "why_stage": "reframe_pending",
        "why_reframe": {
            **reframe,
            "follow_up_options": follow_up_options,
        },
    }


# ---------------------------------------------------------------------------
# why_planner
# ---------------------------------------------------------------------------

async def why_planner(state: WhyGraphState) -> WhyGraphState:
    """
    LLM Call 2 — generates the investigation plan.

    Reads:  why_reframe, question, initial_table_names,
            current_date_time etc.

    Writes: why_plan (list[WhyStep])
            input_tokens, output_tokens, total_tokens (accumulated)
    """
    log.info("---NODE: why_planner---")

    reframe = state.get("why_reframe") or {}

    # ------------------------------------------------------------------ #
    # Build context vars for prompt builder                               #
    # ------------------------------------------------------------------ #
    context_vars = {
        "current_date_time":        state.get("current_date_time", ""),
        "current_financial_year":   state.get("current_financial_year", ""),
        "current_financial_quarter": state.get("current_financial_quarter", ""),
    }

    # ------------------------------------------------------------------ #
    # Semantic intelligence layer — reuse what why_reframe already fetched #
    # (no API calls here). The planner no longer selects tables.          #
    # ------------------------------------------------------------------ #
    ontology_terms = state.get("ontology_terms") or []
    why_rules = state.get("why_rules") or []

    semantic_layer_text = (
        format_terms_for_planner(ontology_terms) if ontology_terms else None
    )
    why_rules_text = format_why_rules(why_rules) if why_rules else None

    prompt_str = builder.build_why_planner_prompt(
        context_vars=context_vars,
        semantic_layer_text=semantic_layer_text,
        why_rules_text=why_rules_text,
    )

    # ------------------------------------------------------------------ #
    # Build user message — reframe + original question                    #
    # ------------------------------------------------------------------ #
    user_message = f"""REFRAME OUTPUT:
{json.dumps(reframe, indent=2)}

ORIGINAL QUESTION:
{state["question"]}

Generate the investigation plan now."""

    prompt = ChatPromptTemplate.from_messages([
        SystemMessage(content=prompt_str),
        MessagesPlaceholder(variable_name="chat_history_for_planning"),
        ("human", "{user_message}"),
    ])

    chain = prompt | structured_llm | StrOutputParser()

    token_cb = TokenCountingCallback()
    raw_response = await aretry(lambda: chain.ainvoke(
        {
            "chat_history_for_planning": state.get("chat_history_for_planning", []),
            "user_message": user_message,
        },
        config={"callbacks": [token_cb]},
    ))
    tokens = token_cb.get_tokens()
    log_token_usage("why_planner", tokens)

    # ------------------------------------------------------------------ #
    # Parse plan JSON                                                      #
    # ------------------------------------------------------------------ #
    why_plan = []
    try:
        clean = raw_response.strip()
        if clean.startswith("```"):
            clean = clean.split("```")[1]
            if clean.startswith("json"):
                clean = clean[4:]
        parsed = json.loads(clean.strip())

        raw_steps = parsed.get("steps", [])

        # Validate each step — reject steps with unknown tables
        # or missing required fields, log and skip rather than crash
        valid_steps = []
        for i, step in enumerate(raw_steps):
            step_id   = step.get("id") or f"s{i+1}"
            question  = step.get("question", "").strip()
            rationale = step.get("rationale", "").strip()

            if not question:
                log.warning("why_planner: step %s has no question — skipping.", step_id)
                continue

            valid_steps.append({
                "id":         step_id,
                "question":   question,
                "rationale":  rationale,
                "status":     "pending",
            })

        why_goal = parsed.get("goal", "")
        why_plan = valid_steps
        log.info("why_planner: generated %d steps. goal: %r", len(why_plan), why_goal)

    except (json.JSONDecodeError, ValueError, KeyError) as e:
        log.error(
            "why_planner: failed to parse plan JSON: %s\nRaw: %s",
            e, raw_response,
        )
        why_goal = ""
        # Fallback — one freeform step so the graph can still produce
        # something useful rather than failing silently
        why_plan = [{
            "id":         "s1",
            "question":   state["question"],
            "rationale":  "Investigating your question directly.",
            "status":     "pending",
        }]

    return {
        "why_plan":  why_plan,
        "why_goal":  why_goal,   # surfaced in astream_events for why_plan_ready SSE
        "why_stage": "plan_ready",
        "input_tokens":  state.get("input_tokens", 0)  + tokens.get("input_tokens", 0),
        "output_tokens": state.get("output_tokens", 0) + tokens.get("output_tokens", 0),
        "total_tokens":  state.get("total_tokens", 0)  + tokens.get("total_tokens", 0),
    }


# ---------------------------------------------------------------------------
# why_executor
# ---------------------------------------------------------------------------

# Max concurrent steps — controls DB + LLM load at scale
_EXECUTOR_CONCURRENCY = 3


async def why_executor(
    state: WhyGraphState,
    step_callback=None,   # async callable(finding: dict) → None
                          # called immediately when each step completes
                          # used by chat_service for real-time SSE streaming
) -> WhyGraphState:
    """
    Orchestrator — runs investigation steps with bounded parallelism.

    step_callback is called immediately when each step completes so
    chat_service can emit why_step_done SSE without waiting for all
    steps to finish. Without it, astream_events batches all findings
    into one event at node completion.

    Reads:  why_plan, user context fields
    Writes: why_plan (statuses updated), why_findings
    """
    log.info("---NODE: why_executor---")

    from app.services.nl2sql_service import run_nl2sql

    plan = state.get("why_plan") or []
    if not plan:
        log.warning("why_executor: empty plan — nothing to execute.")
        return {"why_findings": [], "why_plan": plan, "why_stage": "executing"}

    semaphore = asyncio.Semaphore(_EXECUTOR_CONCURRENCY)

    # step_callback can be injected via state (by chat_service) or via
    # the function parameter. State injection is needed because LangGraph
    # calls nodes with only the state dict — no extra kwargs.
    if step_callback is None:
        step_callback = state.get("_step_callback")

    # ------------------------------------------------------------------ #
    # Per-step insight generation — small focused LLM call                #
    # ------------------------------------------------------------------ #
    async def _generate_insight(step_id: str, rationale: str, question: str, csv: str) -> str:
        """
        Generates a one-line insight from the step's result data.
        Called immediately after SQL execution for each step.
        """
        csv_lines = csv.strip().split("\n") if csv.strip() else []
        csv_preview = "\n".join(csv_lines[:31])  # header + 30 rows
        if len(csv_lines) > 31:
            csv_preview += f"\n... ({len(csv_lines) - 31} more rows)"

        prompt_str = (
            "You are summarising one data finding for a PVR INOX cinema analytics investigation.\n\n"
            "Write ONE sentence (max 20 words) stating the key insight from this data.\n"
            "Be specific — include numbers where they add clarity.\n"
            "Do not start with \'The data shows\' or similar filler.\n"
            "If there is no data, say: \'No data was returned for this check.\'\n\n"
            "FORMATTING RULES:\n"
            "- Wrap all numeric values in backticks with units inside: `92303267.11 (₹)`, `67.5 (%)`, `351112`\n"
            "- Convert month numbers to names: 1→January, 2→February, 3→March, etc.\n"
            "- Format dates as: 1 Apr 2025 (not 2025-04-01)\n\n"
            "Return only the sentence — no JSON, no markdown."
        )
        user_msg = (
            f"Check: {rationale}\n"
            f"Question: {question}\n"
            f"Data:\n{csv_preview or '(empty result)'}"
        )

        insight_chain = (
            ChatPromptTemplate.from_messages([
                SystemMessage(content=prompt_str),
                ("human", "{user_msg}"),
            ])
            | llm
            | StrOutputParser()
        )
        token_cb = TokenCountingCallback()
        try:
            insight = await aretry(lambda: insight_chain.ainvoke(
                {"user_msg": user_msg},
                config={"callbacks": [token_cb]},
            ))
            log_token_usage(f"why_executor.insight.{step_id}", token_cb.get_tokens())
            return insight.strip(), token_cb.get_tokens()
        except Exception as e:
            log.warning("why_executor: insight generation failed for %s: %s", step_id, e)
            return "Could not generate insight for this step.", {}

    # ------------------------------------------------------------------ #
    # Per-step full pipeline: SQL → insight                                #
    # ------------------------------------------------------------------ #
    async def run_step(step: dict) -> dict:
        step_id = step["id"]

        async with semaphore:
            log.info(
                "why_executor: running step %s — %s",
                step_id, step["question"][:80],
            )

            # Step 0 — Fetch semantic context for THIS sub-question.
            # Mirrors the main graph's semantic_context_retriever: the
            # semantic layer selects the tables/schema/terms/rules/examples
            # for each self-contained step independently.
            try:
                ctx_envelope = await aretry(lambda: fetch_structured_context(step["question"]))
                ctx = ctx_envelope.get("structured_context") or {}
            except Exception as e:
                log.warning("why_executor: step %s semantic context fetch failed — %s", step_id, e)
                finding = {
                    "id":        step_id,
                    "question":  step["question"],
                    "rationale": step.get("rationale", ""),
                    "sql":       None,
                    "rows":      [],
                    "csv":       "",
                    "insight":   "Could not retrieve context for this check.",
                    "error":     f"Semantic layer error: {e}",
                    "tokens":    {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0},
                    "status":    "failed",
                }
                if step_callback:
                    await step_callback(finding)
                return finding

            raw_tables = ctx.get("selected_tables", [])
            ctx_table_names = [
                t["full_name"] if isinstance(t, dict) else t
                for t in raw_tables
            ]

            # Step 1 — SQL execution (semantic-layer driven)
            try:
                result = await run_nl2sql(
                    question=step["question"],
                    table_names=ctx_table_names,
                    current_date_time=state.get("current_date_time", ""),
                    current_financial_year=state.get("current_financial_year", ""),
                    current_financial_quarter=state.get("current_financial_quarter", ""),
                    # Why sub-questions are self-contained — do NOT pass chat history.
                    chat_history=[],
                    # Why pipeline needs more rows for accurate LLM analysis.
                    # Normal pipeline caps at SQL_RESULT_MAX_LENGTH (50) which
                    # causes partial-data insights when comparing many entities.
                    result_size_override=500,
                    # Semantic context for this step (same as main graph nl2sql_node)
                    semantic_schema=raw_tables,
                    semantic_matched_terms=ctx.get("matched_terms", []),
                    semantic_business_rules=ctx.get("business_rules", []),
                    semantic_tribal_knowledge=ctx.get("tribal_knowledge", []),
                    semantic_matched_examples=ctx.get("matched_examples", []),
                )
            except Exception as e:
                # The AI service stayed down through run_nl2sql's retries: this
                # check fails, the rest of the investigation carries on.
                log.warning("why_executor: step %s SQL generation raised — %s", step_id, e)
                finding = {
                    "id":        step_id,
                    "question":  step["question"],
                    "rationale": step.get("rationale", ""),
                    "sql":       None,
                    "rows":      [],
                    "csv":       "",
                    "insight":   "Could not retrieve data for this check.",
                    "error":     "The AI service did not respond while preparing this check.",
                    "tokens":    {"input_tokens": 0, "output_tokens": 0, "total_tokens": 0},
                    "status":    "failed",
                }
                if step_callback:
                    await step_callback(finding)
                return finding

            if not result.success:
                log.warning("why_executor: step %s failed — %s", step_id, result.error)
                finding = {
                    "id":        step_id,
                    "question":  step["question"],
                    "rationale": step.get("rationale", ""),
                    "sql":       result.sql,
                    "rows":      [],
                    "csv":       "",
                    "insight":   "Could not retrieve data for this check.",
                    "error":     result.error,
                    "tokens":    result.tokens,
                    "status":    "failed",
                }
                if step_callback:
                    await step_callback(finding)
                return finding

            # Treat empty result set as distinct from execution failure
            if not result.rows:
                log.info("why_executor: step %s returned 0 rows — no data available.", step_id)
                finding = {
                    "id":        step_id,
                    "question":  step["question"],
                    "rationale": step.get("rationale", ""),
                    "sql":       result.sql,
                    "rows":      [],
                    "csv":       "",
                    "insight":   "No data available for this check in the selected period.",
                    "error":     None,
                    "tokens":    result.tokens,
                    "status":    "no_data",
                }
                if step_callback:
                    await step_callback(finding)
                return finding

            log.info("why_executor: step %s SQL done — %d rows.", step_id, len(result.rows))

            # Step 2 — Insight generation (immediately after SQL)
            insight, insight_tokens = await _generate_insight(
                step_id=step_id,
                rationale=step.get("rationale", ""),
                question=step["question"],
                csv=result.csv,
            )

            # Merge SQL + insight tokens
            merged_tokens = {
                "input_tokens":  result.tokens.get("input_tokens", 0)  + insight_tokens.get("input_tokens", 0),
                "output_tokens": result.tokens.get("output_tokens", 0) + insight_tokens.get("output_tokens", 0),
                "total_tokens":  result.tokens.get("total_tokens", 0)  + insight_tokens.get("total_tokens", 0),
            }

            finding = {
                "id":        step_id,
                "question":  step["question"],
                "rationale": step.get("rationale", ""),
                "sql":       result.sql,
                "rows":      result.rows[:100],  # cap for DB storage
                "csv":       result.csv,          # full CSV for synthesizer
                "insight":   insight,             # one-liner shown in UI
                "error":     None,
                "tokens":    merged_tokens,
                "status":    "done",
            }
            if step_callback:
                await step_callback(finding)
            return finding

    # ------------------------------------------------------------------ #
    # Run all steps — semaphore limits to _EXECUTOR_CONCURRENCY at a time #
    # ------------------------------------------------------------------ #
    findings = list(await asyncio.gather(*[run_step(step) for step in plan]))

    # ------------------------------------------------------------------ #
    # Update step statuses in the plan                                     #
    # ------------------------------------------------------------------ #
    finding_map = {f["id"]: f["status"] for f in findings}
    updated_plan = [
        {**step, "status": finding_map.get(step["id"], "pending")}
        for step in plan
    ]

    # ------------------------------------------------------------------ #
    # Accumulate tokens across all steps                                   #
    # ------------------------------------------------------------------ #
    total_input  = state.get("input_tokens", 0)
    total_output = state.get("output_tokens", 0)
    for f in findings:
        total_input  += f["tokens"].get("input_tokens", 0)
        total_output += f["tokens"].get("output_tokens", 0)

    return {
        "why_plan":      updated_plan,
        "why_findings":  findings,
        "why_stage":     "executing",
        "input_tokens":  total_input,
        "output_tokens": total_output,
        "total_tokens":  total_input + total_output,
    }






# ---------------------------------------------------------------------------
# why_synthesizer
# ---------------------------------------------------------------------------

async def why_synthesizer(state: WhyGraphState) -> WhyGraphState:
    """
    LLM Call 3 — synthesises all findings into the final answer.

    Reads:  why_reframe, why_plan, why_findings, question
    Writes: why_synthesis, final_response, why_stage
            input_tokens, output_tokens, total_tokens (accumulated)
    """
    log.info("---NODE: why_synthesizer---")

    reframe  = state.get("why_reframe") or {}
    plan     = state.get("why_plan") or []
    findings = state.get("why_findings") or []

    # ------------------------------------------------------------------ #
    # Build findings block for the prompt                                  #
    # Compact — summaries only, not raw rows                              #
    # ------------------------------------------------------------------ #
    findings_text = ""
    for f in findings:
        step_id   = f["id"]
        rationale = f.get("rationale") or next(
            (s["rationale"] for s in plan if s["id"] == step_id), ""
        )
        question  = f.get("question", "")
        status    = f.get("status", "done")
        insight   = f.get("insight", "")

        findings_text += f"[{step_id}] {rationale}\n"
        findings_text += f"Question: {question}\n"

        if status == "failed":
            findings_text += f"Result: FAILED (SQL error) — {f.get('error', 'Unknown error')}\n\n"
        elif status == "no_data":
            findings_text += f"Result: NO DATA — query ran successfully but returned no rows for this period.\n\n"
        else:
            # Include the one-line insight AND the full CSV data.
            # Synthesizer can use the insight for narrative and the CSV
            # for precise numbers and to generate the summary SQL.
            if insight:
                findings_text += f"Key finding: {insight}\n"
            csv_data = f.get("csv", "").strip()
            if csv_data:
                findings_text += f"Data:\n{csv_data}\n\n"
            else:
                findings_text += "Result: No data returned.\n\n"

    # ------------------------------------------------------------------ #
    # Build comparison hint and citation example for user message          #
    # ------------------------------------------------------------------ #
    comparison      = reframe.get("comparison") or {}
    comparison_type = comparison.get("type", "none")
    comparison_hint = {
        "entity_vs_entity": f"Comparing two entities: {comparison.get('current')} vs {comparison.get('baseline')}. GROUP BY the entity dimension in summary.",
        "period_vs_period": f"Comparing two periods: {comparison.get('current')} vs {comparison.get('baseline')}. Pivot by period using CASE WHEN.",
        "vs_no_baseline":   f"Looking at {comparison.get('current')} without a direct baseline.",
        "none":             "No direct comparison — structural why question.",
    }.get(comparison_type, "")

    citation_example = (
        "FORMAT AND CITATION EXAMPLE — follow this structure exactly:"
        "Mumbai's GBOC (\u20b9117M) exceeded Delhi's (\u20b999M) primarily due to more shows and premium format mix [s1]."
        "## Key Reasons"
        "1. **More shows in Mumbai:** Mumbai ran `4,705` shows vs Delhi's `3,717` — `26 (%)` more [s2]."
        "2. **Stronger IMAX revenue:** Mumbai IMAX generated `\u20b920.1M` vs Delhi's `\u20b914.9M` [s4]."
        "## What Was Ruled Out"
        "- ATP was not a factor — Delhi's ATP (`\u20b9511`) was actually higher than Mumbai's (`\u20b9462`) [s6]."
        "## What Remains Unexplaine"
        "All key factors were explained by the data."
        "## Suggested Follow-ups"
        "1. Why does Mumbai have 988 more shows — more screens or longer hours?"
        "2. Which cinemas in Delhi have the lowest show counts?"
        "3. Does DHURANDHAR THE REVENGE's higher Mumbai admits reflect more shows or better occupancy?"
    )

    # ------------------------------------------------------------------ #
    # Build prompt — plain markdown synthesis, no JSON wrapper,           #
    # no summary SQL. Streaming is handled by chat_service via the        #
    # synthesis_token_callback injected into state.                       #
    # ------------------------------------------------------------------ #
    context_vars = {
        "current_date_time":         state.get("current_date_time", ""),
        "current_financial_year":    state.get("current_financial_year", ""),
        "current_financial_quarter": state.get("current_financial_quarter", ""),
    }
    # KPI definitions from the semantic intelligence layer (terms fetched in
    # why_reframe). Falls back to local kpi_definitions_*.md if unavailable.
    ontology_terms = state.get("ontology_terms") or []
    kpi_definitions_text = (
        format_kpi_terms_for_synthesis(ontology_terms) if ontology_terms else None
    )

    prompt_str = builder.build_why_synthesizer_prompt(
        context_vars=context_vars,
        kpi_definitions_text=kpi_definitions_text,
    )

    user_message = f"""ORIGINAL QUESTION:
{state["question"]}

INVESTIGATION SUBJECT:
{reframe.get("subject", "")}

COMPARISON TYPE: {comparison_type}
{comparison_hint}

COMPARISON DETAIL:
{json.dumps(reframe.get("comparison"), indent=2)}

FINDINGS:
{findings_text}

{citation_example}

Write the explanation now following the exact format shown above."""

    prompt = ChatPromptTemplate.from_messages([
        SystemMessage(content=prompt_str),
        ("human", "{user_message}"),
    ])

    # Stream tokens via callback if provided, otherwise collect in full
    synthesis_token_callback = state.get("_synthesis_token_callback")
    token_cb = TokenCountingCallback()

    if synthesis_token_callback:
        # Streaming mode — emit tokens as they arrive
        # (retried only before the first token: after that a retry would duplicate text)
        synthesis_parts = []
        async for chunk in astream_text(
            (prompt | llm | StrOutputParser()).with_config({"callbacks": [token_cb]}),
            {"user_message": user_message},
        ):
            synthesis_parts.append(chunk)
            await synthesis_token_callback(chunk)
        synthesis = "".join(synthesis_parts)
    else:
        # Non-streaming fallback
        chain = prompt | llm | StrOutputParser()
        synthesis = await aretry(lambda: chain.ainvoke(
            {"user_message": user_message},
            config={"callbacks": [token_cb]},
        ))

    tokens = token_cb.get_tokens()
    log_token_usage("why_synthesizer", tokens)
    token_totals = {
        "input_tokens":  state.get("input_tokens", 0)  + tokens.get("input_tokens", 0),
        "output_tokens": state.get("output_tokens", 0) + tokens.get("output_tokens", 0),
        "total_tokens":  state.get("total_tokens", 0)  + tokens.get("total_tokens", 0),
    }

    return {
        "why_synthesis":  synthesis,
        "final_response": synthesis,
        "why_stage":      "complete",
        **token_totals,
    }