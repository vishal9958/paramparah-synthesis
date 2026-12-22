# app/graph/state.py

from typing import TypedDict, List, Any
from langchain_core.messages import BaseMessage

class GraphState(TypedDict):
    """
    Represents the state of our graph.

    Attributes:
        question: The initial question from the user.
        conversation_id: The ID of the current conversation.
        chat_history_for_sql / chat_history_for_planning / chat_history_for_narrative:
            purpose-built conversation history views built once per turn by
            app.services.chat_history_service.ChatHistoryService — see that
            module's docstring for which node reads which one and why.
        intent: The classified intent of the user's question.
        table_names: A list of table names identified as relevant.
        sql_query: The generated SQL query.
        result_data: The raw data result from executing the SQL query.
        chart_data: Data formatted for a chart, if requested.
        final_response: The final, user-facing response.
        num_retries: The number of times the graph has retried a step.
        error: A string to hold any error messages.
    """
    question: str
    conversation_id: str
    # Built once per turn by app.services.chat_history_service.ChatHistoryService
    # — each field is a purpose-built view, not a generic variant. See that
    # module's docstring for the full node-by-node rationale.
    chat_history_for_sql: List[BaseMessage]       # nl2sql_node -> nl2sql_service: full fidelity (SQL + rows + chart type)
    chat_history_for_planning: List[BaseMessage]  # why_planner: scope + table continuity, no row data
    chat_history_for_narrative: List[BaseMessage] # query_rewriter_intent, handle_conversational, document_query_handler: narrative + small data anchor, no SQL
    current_date_time: str
    current_financial_year: str
    current_financial_quarter: str
    # The period the question names (app.services.period): extracted beside the semantic-layer call, bound to the SQL by
    # nl2sql_service. The stored object (see app.services.period.model); None = the question names no period.
    time_period: dict | None
    # What the extraction call kept and dropped (audit), stored with the message context.
    time_period_audit: dict | None
    few_shot_examples: list[dict]
    intent: str
    ambiguity_reason: str
    table_names: List[str]
    visualize_data: bool
    sql_query: str
    result: Any
    pagination: dict          # Page-1 pagination meta; lets chart_generator reuse rows
    sql_results_csv: str
    sql_query_context: str
    citation_context: str | None
    chart_data: Any | None
    final_response: str
    query_correction_attempts: int
    table_correction_attempts: int
    sql_correction_attempts: int  # Tracks SQL error correction attempts (separate from full regeneration)
    validation_attempts: int
    error_message: str
    


    user: Any                   # Full user object (needed for AccessControl service)


    # Token consumption tracking
    input_tokens: int           # Total input tokens consumed across all LLM calls
    output_tokens: int          # Total output tokens consumed across all LLM calls
    total_tokens: int           # Total tokens (input + output)

    # Real-time status streaming callback (injected by chat_service).
    # Async fn (str) -> None; lets nodes/services push ad-hoc status messages
    # to the UI mid-execution. Not persisted — stripped before DB save.
    _status_callback: Any

    # Semantic layer integration
    rewritten_question: str | None          # Fully self-contained rewrite produced by query_rewriter_intent
    semantic_context: dict | None           # Raw API response (for debugging/logging)
    semantic_selected_tables: List[str]     # Tables selected by the semantic layer API
    semantic_schema: dict                   # selected_table_schema from the semantic layer API
    semantic_business_rules: List[dict]     # Business rules returned by the semantic layer API
    semantic_matched_terms: List[dict]      # Matched KPI/ontology terms from the semantic layer API
    semantic_matched_examples: List[dict]   # Few-shot SQL examples from the semantic layer API
    semantic_tribal_knowledge: List[dict]   # Domain/tribal knowledge from the semantic layer API
    semantic_relationships: List[dict]      # Table relationship hints from the semantic layer API

    # Structured / unstructured source routing (set from the incoming ChatRequest)
    source_type: str                        # "structured" | "unstructured" | "auto"
    document_name: str | None               # Optional user-selected document to scope retrieval to

    # Populated by semantic_context_retriever once the source is resolved
    response_source: str | None             # "db" (structured) | "doc" (unstructured) — persisted on the message ("both" only exists on old rows)
    context: dict | None                    # Raw semantic-layer response payload, persisted as-is on the message
    unstructured_documents: List[dict]      # documents[] from the unstructured/auto context response
    unstructured_chunks: List[dict]         # chunks[] (citation_id, content, filename, page, score, ...)
    routing_reasoning: str | None           # auto endpoint: why it picked structured vs unstructured
    routing_confidence: float | None        # auto endpoint: confidence score for the routing decision

    # How the data answer is presented - see app.services.response_format.
    # response_decision: set by semantic_context_retriever from the classifier ({"format", "overrides"});
    # None = classifier off/failed -> today's fixed shape.
    # response_format: the FINAL format id after the guards, set by handle_data_query before it streams and
    # persisted on Message.response_format.
    response_decision: dict | None
    response_format: str | None
