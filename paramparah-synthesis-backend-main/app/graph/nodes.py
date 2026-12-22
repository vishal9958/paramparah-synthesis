# app/graph/nodes.py

import re
import json
import math
import asyncio
import logging
from decimal import Decimal
from datetime import datetime, date
from typing import Tuple, List, Dict, Any
from langchain_core.messages import SystemMessage
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder


from app.core.config import settings
from app.graph.state import GraphState
from app.utils.result_formatter import normalize_result
from app.services.prompt_builder import PromptBuilderService
from app.services.chart_transformer import ChartTransformer
from app.utils.query_parser import SQLQueryProcessor
from app.graph.parsers import ChartConfiguration, RewriterOutput
from app.db.source_db import get_source_db
from app.utils.token_tracker import TokenCountingCallback, accumulate_tokens, log_token_usage
from app.utils.llm_factory import get_reasoning_llm
from app.utils.chat_errors import ContextServiceError
from app.services.response_format import classify_format
from app.services.period.calconfig import today_in
from app.services.period.extract import extract_period
from app.services.period.provider import get_calendar
from app.services.period.runtime import start_from_extraction
from app.utils.llm_retry import aretry, retry_sync
from app.services.semantic_layer_service import (
    fetch_structured_context,
    fetch_unstructured_context,
    fetch_auto_context,
)

log = logging.getLogger(__name__)


builder = PromptBuilderService()

# --- LLM and Database Setup ---
# Large-llm for intent classification (query_rewriter_intent) and chart
# config generation (chart_generator) — always the large llm deployment,
# not affected by USE_SONNET_MODEL (see app.utils.llm_factory).
llm = get_reasoning_llm()

async def execute_paginated_query(
    query: str,
    page: int,
    page_size: int,
    db_instance=None,
    db_type: str = "mssql",
    search: str | None = None,
    sort_by: str | None = None,
    sort_dir: str = "asc",
    searchable_columns: list[str] | None = None,
    sortable_columns: list[str] | None = None,
    column_filters: dict[str, str] | None = None,
) -> Tuple[List[Dict], Dict[str, Any]]:
    """
    Executes Query.
    If page_size > 0: Returns Count + Paged Data.
    If page_size == 0: Returns Total Count + ALL Data (For Export).

    search / sort_by / sort_dir / column_filters narrow and order the rows on the server (the table's search box,
    column filters and column sort); total_rows / total_pages then describe the narrowed set. All omitted (the common
    case) is the plain count + page query. searchable_columns (string columns) is the allowlist for `search` and
    `column_filters`; sortable_columns (any column) is the allowlist for `sort_by`.
    """
    if db_instance is None:
        db_instance = get_source_db()

    clean_query = query.strip().rstrip(';')
    if search or sort_by or column_filters:
        count_sql = SQLQueryProcessor.generate_filtered_count_query(
            clean_query, search_term=search, searchable_columns=searchable_columns, column_filters=column_filters,
        )
    else:
        count_sql = SQLQueryProcessor.generate_count_query(clean_query)
    total_rows = 0
    try:
        count_res = db_instance._execute(count_sql)
        if count_res and len(count_res) > 0:
            total_rows = count_res[0].get('total_count', 0)
    except Exception as e:
        log.warning(f"Count query failed: {e}")

    if page_size > 0:
        # Standard Pagination
        total_pages = math.ceil(total_rows / page_size)
        final_sql = SQLQueryProcessor.wrap_query_with_pagination(
            clean_query, page, page_size, db_type,
            search_term=search, searchable_columns=searchable_columns,
            sort_column=sort_by, sort_dir=sort_dir,
            sortable_columns=sortable_columns, column_filters=column_filters,
        )
    else:
        total_pages = 1
        final_sql = clean_query
    
    data_rows = []
    try:
        data_rows = db_instance._execute(final_sql)
    except Exception as e:
        log.error(f"Query execution failed: {e}")
        raise e 

    pagination_meta = {
        "current_page": page,
        "page_size": page_size if page_size > 0 else total_rows,
        "total_rows": total_rows,
        "total_pages": total_pages
    }
    
    return data_rows, pagination_meta


def has_numeric_values(output: list[dict]) -> bool:
    """
    Check if the SQL executor output contains any numeric values.
    
    Args:
        output (list[dict]): A list of dictionaries returned from the SQL executor.
    
    Returns:
        bool: True if any value is numeric (int, float, Decimal), 
              excluding booleans and dates, else False.
    """
    for row in output:
        if not isinstance(row, dict):
            continue
        for value in row.values():
            # Skip None values
            if value is None:
                continue
            # Check for numeric types, but exclude booleans and dates
            if isinstance(value, bool):
                continue
            if isinstance(value, (date, datetime)):
                continue
            if isinstance(value, (int, float, Decimal)):
                return True
    return False

_VALID_AGGREGATION_OPS = {"sum", "avg", "min", "max", "median"}


def _sanitize_aggregation_config(aggregation_config: dict) -> dict:
    """
    Coerces aggregation-op values the LLM sometimes emits despite prompt
    instructions (e.g. "count", "distinct", "unique" — most commonly for
    ID/key columns being counted per group, which have no valid literal in
    the sum/avg/min/max/median vocabulary) into the schema-valid ["min",
    "max"] pair already used for count-style metrics elsewhere in the prompt.
    The underlying value is already computed by the SQL query; this only
    controls which further aggregation operations the frontend offers.
    Any other unrecognized op is dropped rather than failing the whole chart.
    """
    _COUNT_LIKE_OPS = {"count", "distinct", "unique", "nunique"}
    sanitized = {}
    for metric, ops in (aggregation_config or {}).items():
        if not isinstance(ops, list):
            continue
        clean_ops = []
        needs_count_substitute = False
        for op in ops:
            op_lower = str(op).strip().lower()
            if op_lower in _VALID_AGGREGATION_OPS:
                if op_lower not in clean_ops:
                    clean_ops.append(op_lower)
            elif op_lower in _COUNT_LIKE_OPS:
                needs_count_substitute = True
        if needs_count_substitute:
            for fallback in ("min", "max"):
                if fallback not in clean_ops:
                    clean_ops.append(fallback)
        if clean_ops:
            sanitized[metric] = clean_ops
    return sanitized


def _parse_chart_config_with_sanitization(raw_text: str):
    """
    Fallback for when strict ChartConfiguration validation fails specifically
    because of an invalid aggregation_config value. Extracts the JSON object
    from the raw completion, sanitizes aggregation_config, and retries
    validation once. Returns None if the completion can't be salvaged (e.g.
    it wasn't valid JSON, or some other field failed validation).
    """
    match = re.search(r"\{.*\}", raw_text, flags=re.DOTALL)
    if not match:
        return None
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None

    if isinstance(data.get("aggregation_config"), dict):
        data["aggregation_config"] = _sanitize_aggregation_config(data["aggregation_config"])

    try:
        return ChartConfiguration(**data)
    except Exception:
        return None


def format_error_context(state: GraphState) -> str:
    """Formats the error message for inclusion in a retry prompt."""
    if not state.get("error_message"):
        return "N/A"
    
    context = f"""
    Your previous attempt to generate sql query was failed.
    - The error message was: {state.get('error_message')}
    Please analyze this error carefully and try again.
    """
    return context

def query_rewriter_intent(state: GraphState) -> GraphState:
    """
    Entry-point node for the semantic layer pipeline.

    Performs two tasks in a single LLM call:
      1. Classifies the intent (data_query / diagnostic_why /
         conversational_qa / ambiguous_query).
      2. Rewrites the question to be fully self-contained by resolving
         pronouns, implicit carry-forwards, and relative time references
         using chat history — without truncating any part of the question.

    Replaces the old module_intent_classifier + intent_table_selector pair.
    Table selection is now handled downstream by semantic_context_retriever.
    """
    log.info("---NODE: query_rewriter_intent---")

    parser = PydanticOutputParser(pydantic_object=RewriterOutput)

    prompt_str = builder.build_query_rewriter_prompt(
        format_instructions=parser.get_format_instructions(),
        context_vars={
            "current_date_time": state["current_date_time"],
            "current_financial_year": state["current_financial_year"],
            "current_financial_quarter": state["current_financial_quarter"],
            "source_type": state.get("source_type"),
            "document_name": state.get("document_name"),
        },
    )

    prompt = ChatPromptTemplate.from_messages([
        SystemMessage(content=prompt_str),
        MessagesPlaceholder(variable_name="chat_history_for_narrative"),
        ("human", "{question}"),
    ])

    chain = prompt | llm | parser

    token_callback = TokenCountingCallback()

    # Transient LLM failures (429/5xx/timeouts) are retried once here; this is
    # a sync node, run by LangGraph in a worker thread, so retry_sync's
    # backoff sleep blocks only that thread.
    response = retry_sync(lambda: chain.invoke(
        {
            "chat_history_for_narrative": state.get("chat_history_for_narrative", []),
            "question": state["question"],
        },
        config={"callbacks": [token_callback]},
    ))

    tokens = token_callback.get_tokens()
    log_token_usage("query_rewriter_intent", tokens)
    token_update = accumulate_tokens(state, tokens)

    log.info(
        "query_rewriter_intent: intent=%s rewritten_question=%r",
        response.intent,
        response.rewritten_question,
    )

    return {
        "intent": response.intent,
        "rewritten_question": response.rewritten_question,
        "ambiguity_reason": response.ambiguity_reason,
        # Clear table_names — semantic_context_retriever will populate via
        # semantic_selected_tables once it runs.
        "table_names": [],
        **token_update,
    }

def _structured_state_update(payload: dict, raw_context: dict) -> dict:
    """
    Builds the GraphState update for a structured (SQL/DB) context payload.

    `payload` is the structured context dict itself — either the direct
    response body from /api/mcp/context/structured, or the `structured_context`
    sub-object from an /api/mcp/context/auto response.

    `raw_context` is what gets persisted verbatim on the message (the full
    API response envelope, so the auto-routing metadata isn't lost).
    """
    raw_tables = payload.get("selected_tables", [])
    table_full_names = [
        t["full_name"] if isinstance(t, dict) else t
        for t in raw_tables
    ]

    return {
        "semantic_context":           payload,
        "semantic_selected_tables":   table_full_names,
        "semantic_schema":            raw_tables,
        "semantic_business_rules":    payload.get("business_rules", []),
        "semantic_matched_terms":     payload.get("matched_terms", []),
        "semantic_matched_examples":  payload.get("matched_examples", []),
        "semantic_tribal_knowledge":  payload.get("tribal_knowledge", []),
        "semantic_relationships":     payload.get("relationships", []),
        "table_names":                table_full_names,
        "unstructured_documents":     [],
        "unstructured_chunks":        [],
        "response_source":            "db",
        "context":                    raw_context,
        "error_message":              None,
    }


def _unstructured_state_update(envelope: dict) -> dict:
    """
    Builds the GraphState update for an unstructured (document) context response.

    `envelope` is the full API response — either the direct response body
    from /api/mcp/context/unstructured, or the full /api/mcp/context/auto
    response (both carry an `unstructured_context` key with the same shape).
    """
    unstructured_context = envelope.get("unstructured_context", {}) or {}
    doc_semantic_context = unstructured_context.get("semantic_context", {}) or {}

    return {
        "unstructured_documents":     unstructured_context.get("documents", []),
        "unstructured_chunks":        unstructured_context.get("chunks", []),
        # Docs can also carry KPIs/rules/tribal knowledge — surface them the
        # same way the structured path does, in case a doc-grounded prompt
        # wants to use them.
        "semantic_matched_terms":     doc_semantic_context.get("kpis", []),
        "semantic_business_rules":    doc_semantic_context.get("rules", []),
        "semantic_tribal_knowledge":  doc_semantic_context.get("tribal", []),
        "semantic_selected_tables":   [],
        "semantic_schema":            {},
        "semantic_matched_examples":  [],
        "semantic_relationships":     [],
        "table_names":                [],
        "response_source":            "doc",
        "context":                    envelope,
        "error_message":              None,
    }


async def _extract_time_period(question: str, token_callback: TokenCountingCallback) -> tuple[dict | None, dict]:
    """
    The period the question names (app.services.period), as (stored object or None, audit). The extraction call returns
    only a description; the dates are resolved by code with the organisation's calendar. Never raises: a failure is
    "no period" and the turn goes on as it always did.
    """
    try:
        cfg = get_calendar()
        raw = await extract_period(question, cfg, today_in(cfg), token_callback=token_callback)
        return start_from_extraction(raw, question, cfg, today_in(cfg))
    except Exception as exc:
        log.warning("time period: extraction step failed (%s: %s)", type(exc).__name__, exc)
        return None, {"outcome": "failed"}


async def semantic_context_retriever(state: GraphState) -> GraphState:
    """
    Calls the Cogitx Semantic Layer API with the rewritten question and
    unpacks the response into GraphState.

    Routes to one of three endpoints based on state["source_type"]
    ("structured" | "unstructured" | "auto", default "auto"):
      - structured   → /api/mcp/context/structured  → response_source="db"
      - unstructured → /api/mcp/context/unstructured → response_source="doc"
      - auto         → /api/mcp/context/auto — inspects `source_used`
                       ("structured" | "unstructured") and applies the
                       matching update. Anything that is not "unstructured"
                       is treated as structured.

    Sets response_source and context (raw payload, persisted on the message)
    in addition to the existing semantic_* fields consumed by nl2sql_node
    and the document answer node.

    An outage of the semantic layer used to be swallowed into an `error_message`
    that the conversational handler then narrated as if SQL had failed. Transient
    failures are now retried, and if the layer is still down ContextServiceError
    is raised so the turn fails with a proper, retryable `error` event.
    """
    log.info("---NODE: semantic_context_retriever---")

    question = state.get("rewritten_question") or state["question"]
    source_type = state.get("source_type") or "auto"
    document_name = state.get("document_name")

    async def _fetch() -> dict:
        if source_type == "structured":
            return await fetch_structured_context(question, document_name)
        if source_type == "unstructured":
            return await fetch_unstructured_context(question, document_name)
        return await fetch_auto_context(question, document_name)

    # How the answer will be presented is decided from the question alone, so the classifier runs while the
    # semantic layer is being called: it adds no latency. Not for a document-only turn (nothing to format); an
    # auto turn that turns out to be a document answer drops it.
    format_token_callback = TokenCountingCallback()
    format_task = (
        asyncio.create_task(classify_format(question, token_callback=format_token_callback))
        if source_type != "unstructured" and settings.RESPONSE_FORMAT_MODE == "dynamic" else None
    )

    # The period the question names is decided from the question alone too, so it also runs while the semantic layer
    # is being called. Only for a data turn, and only while the feature and the v2 visual are on.
    period_token_callback = TokenCountingCallback()
    period_task = (
        asyncio.create_task(_extract_time_period(question, period_token_callback))
        if source_type != "unstructured" and settings.ENABLE_TIME_PERIOD and settings.VISUAL_MODE == "v2" else None
    )

    try:
        data = await aretry(_fetch, max_attempts=2)
    except Exception as e:
        if format_task is not None:
            format_task.cancel()
        if period_task is not None:
            period_task.cancel()
        log.error("semantic_context_retriever: API call failed — %s", e)
        raise ContextServiceError(f"Semantic layer API error: {e}") from e
    except asyncio.CancelledError:
        # Stop pressed while the semantic layer was being called: nothing is waiting for the classifier any more.
        if format_task is not None:
            format_task.cancel()
        if period_task is not None:
            period_task.cancel()
        raise

    if source_type == "structured":
        update = _structured_state_update(
            data.get("structured_context") or {}, raw_context=data
        )
    elif source_type == "unstructured":
        update = _unstructured_state_update(data)
    else:
        # auto
        source_used = data.get("source_used")
        if source_used == "unstructured":
            update = _unstructured_state_update(data)
        else:
            update = _structured_state_update(
                data.get("structured_context") or {}, raw_context=data
            )
        update.update({
            "routing_reasoning":  data.get("routing_reasoning"),
            "routing_confidence": data.get("routing_confidence"),
        })

    if format_task is not None:
        if update.get("response_source") == "db":
            # None (classifier failed / timed out) means "use today's fixed shape": never an error.
            update["response_decision"] = await format_task
            format_tokens = format_token_callback.get_tokens()
            log_token_usage("response_format", format_tokens)
            update.update(accumulate_tokens(state, format_tokens))
        else:
            format_task.cancel()

    if period_task is not None:
        if update.get("response_source") == "db":
            period, audit = await period_task
            period_tokens = period_token_callback.get_tokens()
            log_token_usage("time_period", period_tokens)
            # Chained on the update, not the state: the format call above already added its tokens to the update.
            update.update(accumulate_tokens({**state, **update}, period_tokens))
            update["time_period"] = period
            update["time_period_audit"] = audit
            context = update.get("context")
            if isinstance(context, dict):
                context["time_period_audit"] = audit
            log.info("semantic_context_retriever: time period for %r -> %s", question, audit)
        else:
            period_task.cancel()
    return update


async def chart_generator(state: GraphState) -> GraphState:
    log.info("---NODE: chart_generator (V3)---")
    
    sql_query = state.get('sql_query')
    if not sql_query:
        return {"chart_data": None}

    export_mode = state.get("export_mode", False)
    
    if export_mode:
        log.info("Export Mode Detected: Fetching ALL data.")
        requested_page = 1
        requested_page_size = 0 # Signal to fetch all
    else:
        requested_page = state.get("page", 1)
        requested_page_size = state.get("page_size", settings.SQL_RESULT_MAX_LENGTH)

    # search / sort_by / sort_dir / column_filters: the table widget's server-side params. Any of them being set forces
    # the fetch below: a cached, unsearched result must never answer a request that asked for one of these.
    requested_search = state.get("search")
    requested_sort_by = state.get("sort_by")
    requested_sort_dir = state.get("sort_dir", "asc")
    requested_column_filters = state.get("column_filters")

    # 2. DATA STRATEGY: Reuse or Fetch?
    raw_data = []
    pagination_meta = {}

    # Check if we have valid data in state that matches the request
    existing_result = state.get("result")
    existing_meta = state.get("pagination")

    # Reuse Condition: Data exists AND Matches requested page/size AND no table params were requested
    if (existing_result is not None and
        existing_meta is not None and
        existing_meta.get("current_page") == requested_page and
        existing_meta.get("page_size") == requested_page_size and
        not requested_search and not requested_sort_by and not requested_column_filters):

        log.info("Reuse Strategy: Using existing SQL result from state.")
        raw_data = existing_result
        pagination_meta = existing_meta
    else:
        # Fetch Condition: Data missing (Chart-only API call) OR Page mismatch (Pagination) OR table params requested
        log.info(f"Fetch Strategy: Executing query for Page {requested_page}.")
        try:
            # sortable: every output column, any type. searchable: only the string columns (free-text search or a
            # filter box on a number or a date is not offered). Both come from the stored chart config.
            sortable_columns = None
            searchable_columns = None
            existing_config_for_columns = state.get("chart_config")
            if existing_config_for_columns:
                sortable_columns = existing_config_for_columns.get("table_columns") or []
                column_formats = existing_config_for_columns.get("column_formats") or {}
                searchable_columns = [
                    col for col in sortable_columns
                    if column_formats.get(col, "string") == "string"
                ]
            raw_data, pagination_meta = await execute_paginated_query(
                sql_query,
                requested_page,
                requested_page_size,
                search=requested_search,
                sort_by=requested_sort_by,
                sort_dir=requested_sort_dir,
                searchable_columns=searchable_columns,
                sortable_columns=sortable_columns,
                column_filters=requested_column_filters,
            )
        except Exception as e:
            log.error(f"Failed to fetch paged data: {e}")
            return {"chart_data": None}

    # 3. CONFIG STRATEGY: Generate or Reuse?
    existing_config_dict = state.get("chart_config")

    # No rows and no stored config to fall back on: nothing to draw (a new config needs a data sample). With a stored
    # config (every /paginate call) zero rows is a legitimate result, e.g. a search that matched nothing: the
    # transformer returns an empty table for it.
    if not raw_data and not existing_config_dict:
         if requested_page == 1:
            return {"chart_data": None}
    chart_config_obj = None
    token_update = {}  # Initialize token tracking

    if not existing_config_dict:
        # Generate Config
        data_sample = raw_data[:3]
        

        parser = PydanticOutputParser(pydantic_object=ChartConfiguration)
        
        # Load prompt using Builder
        prompt_str = builder.build_chart_prompt(
            format_instructions=parser.get_format_instructions(),
            context_vars={
                "question": state['question'],
                "sql_query": state.get('sql_query', 'N/A'),
                "data_sample": str(data_sample) # Pass stringified sample
            }
        )
        
        prompt = ChatPromptTemplate.from_messages([
            SystemMessage(content=prompt_str)
        ])
        
        try:
            # Split the chain (prompt | llm) from the parse step so a parse
            # failure caused solely by an invalid aggregation_config value
            # (e.g. the model wrote "count" instead of a supported literal —
            # see app/prompts/chart_v2/aggregation_rules.md) can be salvaged
            # via sanitization instead of dropping the whole chart.
            raw_chain = prompt | llm

            token_callback = TokenCountingCallback()
            raw_response = await raw_chain.ainvoke({}, config={"callbacks": [token_callback]})
            raw_text = getattr(raw_response, "content", None) or str(raw_response)

            tokens = token_callback.get_tokens()
            log_token_usage("chart_generator", tokens)
            token_update = accumulate_tokens(state, tokens)

            try:
                chart_config_obj = parser.parse(raw_text)
            except Exception as parse_err:
                log.warning(
                    f"ChartConfiguration parse failed, attempting sanitized retry: {parse_err}"
                )
                chart_config_obj = _parse_chart_config_with_sanitization(raw_text)
                if chart_config_obj is None:
                    raise
        except Exception as e:
            log.error(f"Config generation failed: {e}")
            return {"chart_data": None}
    else:
        # Reuse
        try:
            chart_config_obj = ChartConfiguration(**existing_config_dict)
        except Exception as e:
            return {"chart_data": None}
        
    print("Chart Config:", chart_config_obj.model_dump())

    # 4. TRANSFORMATION
    try:
        # A single row that is there only because a search / sort / filter narrowed the table down must stay a table:
        # the vertical (single-record) layout has no search box to broaden the search again.
        force_standard_layout = bool(requested_search or requested_sort_by or requested_column_filters)
        # The Transform method now returns the dict with chart_data, table_data, etc.
        result_payload = ChartTransformer.transform(
            chart_config_obj, normalize_result(raw_data), force_standard_layout=force_standard_layout
        )
        
        # Add Title and basic metadata to the final payload
        result_payload["title"] = chart_config_obj.title
        result_payload["chart_type"] = chart_config_obj.chart_type
        result_payload["pagination"] = pagination_meta
        
        return {
            "chart_data": result_payload,
            "chart_config": chart_config_obj.model_dump(),
            **token_update
        }

    except Exception as e:
        log.error(f"Transformation failed: {e}")
        return {"chart_data": None}