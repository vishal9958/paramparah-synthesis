# app/graph/nl2sql_node.py
"""
Direct single-query node — every "db" turn goes through exactly one
nl2sql_service.run_nl2sql() call: one question, one SQL query. (The data
planner that used to split a question into several steps, and the question
decomposition that drove it, are gone.)
"""
import logging

from app.graph.state import GraphState
from app.services.nl2sql_service import run_nl2sql

log = logging.getLogger(__name__)


async def nl2sql_node(state: GraphState) -> GraphState:
    """
    Generates and executes one SQL query for the turn's question, using the
    full context already fetched by semantic_context_retriever.

    Reads:  rewritten_question/question, semantic_selected_tables,
            semantic_schema, semantic_matched_terms, semantic_business_rules,
            semantic_tribal_knowledge, semantic_matched_examples,
            chat_history_for_sql, current_date_time/financial year/quarter,
            _status_callback, token counters

    Writes: sql_query, result, sql_results_csv, sql_query_context,
            pagination, error_message (None on success), token counters.
    """
    log.info("---NODE: nl2sql_node---")

    question = state.get("rewritten_question") or state["question"]

    result = await run_nl2sql(
        question=question,
        table_names=state.get("semantic_selected_tables") or [],
        current_date_time=state.get("current_date_time", ""),
        current_financial_year=state.get("current_financial_year", ""),
        current_financial_quarter=state.get("current_financial_quarter", ""),
        chat_history=state.get("chat_history_for_sql", []),
        semantic_schema=state.get("semantic_schema"),
        semantic_matched_terms=state.get("semantic_matched_terms"),
        semantic_business_rules=state.get("semantic_business_rules"),
        semantic_tribal_knowledge=state.get("semantic_tribal_knowledge"),
        semantic_matched_examples=state.get("semantic_matched_examples"),
        time_period=state.get("time_period"),
        status_callback=state.get("_status_callback"),
    )

    token_update = {
        "input_tokens":  state.get("input_tokens", 0)  + result.tokens.get("input_tokens", 0),
        "output_tokens": state.get("output_tokens", 0) + result.tokens.get("output_tokens", 0),
        "total_tokens":  state.get("total_tokens", 0)  + result.tokens.get("total_tokens", 0),
    }

    if not result.success:
        log.warning("nl2sql_node: query failed — %s", result.error)
        return {
            "sql_query": result.sql,
            "result": None,
            "sql_results_csv": "",
            "sql_query_context": result.sql_context,
            "pagination": None,
            "error_message": result.error,
            "time_period": result.time_period,
            **token_update,
        }

    return {
        "sql_query": result.sql,
        "result": result.rows,
        "sql_results_csv": result.csv,
        "sql_query_context": result.sql_context,
        "pagination": result.pagination,
        "error_message": None,
        # The period after binding: with its template (editable) or marked not editable; None when the question named none.
        "time_period": result.time_period,
        **token_update,
    }
