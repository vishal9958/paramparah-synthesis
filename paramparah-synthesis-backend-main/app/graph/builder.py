# app/graph/builder.py
import logging
from langgraph.graph import StateGraph, END

from app.graph import nodes
from app.graph.nl2sql_node import nl2sql_node
from app.graph.state import GraphState

log = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Routing functions
# ---------------------------------------------------------------------------

def route_after_rewriter(state: GraphState) -> str:
    """
    Routes after query_rewriter_intent.

    data_query      → fetch semantic context then run SQL pipeline
    diagnostic_why  → END (why_graph invoked by chat_service after graph exits)
    conversational_qa / ambiguous_query / anything else → END
    """
    intent = state.get("intent")
    log.info("---DECISION: route_after_rewriter — intent=%s---", intent)

    if intent == "data_query":
        log.info("data_query — routing to semantic_context_retriever.")
        return "fetch_context"

    if intent == "diagnostic_why":
        log.info("diagnostic_why — exiting main graph for why_graph.")
        return "conversational"

    # conversational_qa, ambiguous_query, anything unrecognised
    log.info("Non-data intent (%s) — routing to END.", intent)
    return "conversational"


def route_after_semantic_context(state: GraphState) -> str:
    """
    Routes after semantic_context_retriever.

    On API failure                          → END with error (error_message is set by the node)
    On success, response_source == "doc"    → END (chat_service dispatches to
                                              handle_document_query — no further
                                              graph work needed, the chunks/citations
                                              are already in state).
    On success, no tables selected          → END with no match. SQL generation needs
                                              the schema built from the selected tables;
                                              with none it would only hallucinate a table
                                              or return QUERY_ERROR. chat_service's normal
                                              dispatch falls through to handle_conversational.
    On success, otherwise                   → nl2sql_node (one direct SQL query for the
                                              question).
    """
    log.info("---DECISION: route_after_semantic_context---")
    if state.get("error_message"):
        log.error("Semantic context fetch failed: %s — routing to END.", state["error_message"])
        return "end_with_error"

    if state.get("response_source") == "doc":
        log.info("Unstructured (doc) context loaded — routing to END for document answer handler.")
        return "end_success"

    if not state.get("semantic_selected_tables"):
        log.info("No tables selected — nothing for SQL generation to work with — routing to END, no match.")
        return "end_no_match"

    log.info("Structured context loaded (response_source=%s) — routing to nl2sql_node.",
              state.get("response_source"))
    return "nl2sql_node"


def route_after_nl2sql(state: GraphState) -> str:
    """
    Routes after nl2sql_node. Always END — chat_service reads sql_query/
    result to decide how to render (or gracefully degrade to the
    empty-result / error explanation).
    """
    log.info("---DECISION: route_after_nl2sql---")
    return "end_success"


# ---------------------------------------------------------------------------
# Graph construction
# ---------------------------------------------------------------------------

def get_graph() -> StateGraph:
    workflow = StateGraph(GraphState)

    # ------------------------------------------------------------------ #
    # Nodes                                                                #
    # ------------------------------------------------------------------ #
    workflow.add_node("query_rewriter_intent",      nodes.query_rewriter_intent)
    workflow.add_node("semantic_context_retriever", nodes.semantic_context_retriever)
    workflow.add_node("nl2sql_node",                nl2sql_node)

    # ------------------------------------------------------------------ #
    # Edges                                                                #
    # ------------------------------------------------------------------ #
    workflow.set_entry_point("query_rewriter_intent")

    # 1. Intent classification + query rewrite
    workflow.add_conditional_edges(
        "query_rewriter_intent",
        route_after_rewriter,
        {
            "fetch_context":          "semantic_context_retriever",
            "conversational":         END,   # conversational_qa, ambiguous, diagnostic_why
        },
    )

    # 2. Semantic layer API call
    workflow.add_conditional_edges(
        "semantic_context_retriever",
        route_after_semantic_context,
        {
            "nl2sql_node":    "nl2sql_node",
            "end_success":    END,
            "end_no_match":   END,
            "end_with_error": END,
        },
    )

    # 3. Direct single SQL query → END
    workflow.add_conditional_edges(
        "nl2sql_node",
        route_after_nl2sql,
        {
            "end_success": END,
        },
    )

    graph = workflow.compile()
    log.info("Main graph compiled — semantic layer pipeline active.")
    return graph


# ---------------------------------------------------------------------------
# Compiled instances used by the application
# ---------------------------------------------------------------------------
main_graph = get_graph()

# Kept for backward compatibility with chat_service references.
# Both point to the same graph — the streaming variant is now handled
# by chat_service's dispatcher pattern, not a separate graph variant.
main_graph_for_streaming = main_graph