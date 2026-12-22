# app/graph/why_state.py
"""
State definition for the why / diagnostic investigation graph.

Kept separate from GraphState (the main graph) for two reasons:
  1. Clean separation — the why graph has different fields and a different
     lifecycle from the data_query graph.
  2. Avoids polluting GraphState with fields that 95% of messages never use.

Fields shared with GraphState (user context, datetime, RLS etc.) are
duplicated here intentionally — the why graph is a standalone graph that
receives its own initial state from chat_service, not a subgraph of the
main graph.
"""
from typing import Any, TypedDict
from langchain_core.messages import BaseMessage


class WhyStep(TypedDict):
    """One step in the investigation plan."""
    id: str                   # "s1", "s2", ...
    question: str             # self-contained NL question for nl2sql_service
    rationale: str            # user-facing reasoning line shown in UI
    status: str               # pending | running | done | failed
    # NOTE: tables are no longer selected by the planner — the semantic layer
    # picks them per step inside why_executor.


class WhyFinding(TypedDict):
    """Result of one executed investigation step."""
    id: str                   # matches WhyStep.id
    sql: str | None           # the SQL that was executed
    rows: list[dict]          # raw result rows (kept for "show details" UI)
    summary: str              # one-line factual insight shown in UI
    error: str | None         # error message if the step failed
    tokens: dict              # token usage for this step


class WhyReframe(TypedDict):
    """Structured understanding of the user's why question."""
    subject: str              # what is being explained (e.g. "ticket sales drop")
    scope: dict               # filters extracted (e.g. {"cinema": "PVR Saket"})
    comparison: dict | None   # comparison frame if present
                              # e.g. {"current": "this month", "baseline": "last month"}
                              # None for questions with no time comparison
    follow_up_needed: bool    # True if context is missing
    follow_up_question: str | None  # the clarification question to show the user
    follow_up_options: list[str] | None  # selectable options for the clarification


class WhyGraphState(TypedDict):
    """
    Full state for one why investigation turn.

    Populated by chat_service before why_graph.ainvoke() is called.
    Each node reads from and writes back into this dict.
    """

    # ------------------------------------------------------------------ #
    # User context (injected by chat_service from the main graph result)  #
    # ------------------------------------------------------------------ #
    question: str                          # original user question (verbatim)
    conversation_id: str
    # Built once per turn by app.services.chat_history_service.ChatHistoryService.
    # why_reframe reads chat_history_for_narrative (narrative + small data
    # anchor, source-tagged); why_planner reads chat_history_for_planning
    # (scope + table continuity, no row data). See that module's docstring
    # for the full node-by-node rationale.
    chat_history_for_narrative: list[BaseMessage]
    chat_history_for_planning: list[BaseMessage]
    user: Any                              # full user object
    current_date_time: str
    current_financial_year: str
    current_financial_quarter: str

    # ------------------------------------------------------------------ #
    # Table context (from intent_table_selector in main graph)            #
    # Planner uses this as a starting point but can override per step.    #
    # ------------------------------------------------------------------ #
    initial_table_names: list[str]

    # ------------------------------------------------------------------ #
    # Why pipeline state (written by each node)                           #
    # ------------------------------------------------------------------ #
    ontology_terms: list
    # Raw ontology terms (KPIs + dimensions) fetched ONCE from the semantic
    # intelligence layer by why_reframe, reused by why_planner / why_synthesizer.

    why_rules: list
    # Why-investigation rules fetched ONCE by why_reframe, reused by why_planner.

    why_reframe: WhyReframe | None
    # Set by why_reframe node. Contains the structured understanding of
    # the question including follow_up_needed flag.

    # Internal — injected by chat_service for real-time step SSE streaming.
    # Not persisted. LangGraph passes state dicts through nodes so this
    # is the cleanest way to inject a callback without changing node signatures.
    _step_callback: Any | None
    _synthesis_token_callback: Any | None

    why_goal: str | None
    # The investigation goal sentence from why_planner.
    # Surfaced in astream_events for the why_plan_ready SSE event.

    why_plan: list[WhyStep] | None
    # Set by why_planner node. The full investigation plan.

    why_findings: list[WhyFinding] | None
    # Built incrementally by why_executor as each step completes.
    # Partial findings are valid — a step can fail without stopping the rest.

    why_synthesis: str | None
    # Set by why_synthesizer. The final answer shown to the user.

    # ------------------------------------------------------------------ #
    # Follow-up / resume support                                           #
    # Injected by chat_service when this turn is a follow-up to a prior  #
    # investigation (why_stage = 'reframe_pending' in the last message).  #
    # ------------------------------------------------------------------ #
    is_followup: bool
    prior_reframe: WhyReframe | None
    # The reframe output from the previous turn, carried forward so the
    # planner has full context without re-asking the user.

    # ------------------------------------------------------------------ #
    # Token tracking (accumulated across all why pipeline LLM calls)      #
    # ------------------------------------------------------------------ #
    input_tokens: int
    output_tokens: int
    total_tokens: int

    # ------------------------------------------------------------------ #
    # Final message content for persistence                                #
    # Set by why_synthesizer before the graph exits.                      #
    # chat_service reads these to save the Message row.                   #
    # ------------------------------------------------------------------ #
    final_response: str | None
    # The full text saved to Message.content (synthesis + any preamble).

    why_stage: str
    # The lifecycle stage at exit:
    #   reframe_pending  → graph exited after clarification question
    #   complete         → full investigation finished
    #   failed           → investigation could not complete