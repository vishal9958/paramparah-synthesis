# app/graph/why_graph.py
"""
Standalone LangGraph for the why / diagnostic investigation pipeline.

Graph structure:
  why_reframe
    ├── [follow_up_needed] → why_clarify → END
    └── [clear]            → why_planner
                                └── why_executor
                                        └── why_synthesizer → END

Invoked by chat_service._stream_why_response() via astream_events(),
NOT via ainvoke() — this allows per-step SSE streaming during execution.
"""
import logging
from langgraph.graph import StateGraph, END

from app.graph.why_state import WhyGraphState
from app.graph.why_nodes import (
    why_reframe,
    why_clarify,
    why_planner,
    why_executor,
    why_synthesizer,
)

log = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Routing functions
# ---------------------------------------------------------------------------

def route_after_reframe(state: WhyGraphState) -> str:
    """
    Routes based on whether the reframe step needs clarification.

    follow_up_needed = True  → ask the user before investigating
    follow_up_needed = False → proceed to planning
    """
    log.info("---DECISION: Route After Reframe---")
    reframe = state.get("why_reframe") or {}

    if reframe.get("follow_up_needed"):
        log.info("Clarification needed — routing to why_clarify.")
        return "needs_clarification"

    log.info("Question clear — routing to why_planner.")
    return "proceed_to_plan"


# ---------------------------------------------------------------------------
# Graph construction
# ---------------------------------------------------------------------------

def get_why_graph() -> StateGraph:
    workflow = StateGraph(WhyGraphState)

    # ------------------------------------------------------------------ #
    # Nodes                                                                #
    # ------------------------------------------------------------------ #
    workflow.add_node("why_reframe",      why_reframe)
    workflow.add_node("why_clarify",      why_clarify)
    workflow.add_node("why_planner",      why_planner)
    workflow.add_node("why_executor",     why_executor)
    workflow.add_node("why_synthesizer",  why_synthesizer)

    # ------------------------------------------------------------------ #
    # Edges                                                                #
    # ------------------------------------------------------------------ #
    workflow.set_entry_point("why_reframe")

    # 1. After reframe: clarify or plan
    workflow.add_conditional_edges(
        "why_reframe",
        route_after_reframe,
        {
            "needs_clarification": "why_clarify",
            "proceed_to_plan":     "why_planner",
        },
    )

    # 2. Clarification is terminal for this turn
    workflow.add_edge("why_clarify", END)

    # 3. Linear pipeline after planning
    workflow.add_edge("why_planner",     "why_executor")
    workflow.add_edge("why_executor",    "why_synthesizer")
    workflow.add_edge("why_synthesizer", END)

    graph = workflow.compile()
    log.info("why_graph compiled successfully.")
    return graph


# ---------------------------------------------------------------------------
# Compiled instance used by chat_service
# ---------------------------------------------------------------------------
why_graph = get_why_graph()