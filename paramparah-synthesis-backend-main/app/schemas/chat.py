# app/schemas/chat.py

from typing import Literal, Optional, Dict, Any, List, Union
from pydantic import BaseModel, Field, UUID4, field_validator


class Context(BaseModel):
    movie_name: str | None = ''
    cinema_name: str | None = ''

class CreateConversationResponse(BaseModel):
    id: UUID4
    title: str

class ChatRequest(BaseModel):
    question: str = Field(..., description="The user's question for the chatbot.", max_length=1000)
    conversation_id: Optional[UUID4] = Field(None, description="The ID of the existing conversation.")
    source_type: Literal["structured", "unstructured", "auto"] = Field(
        "auto", description="Which semantic-layer context endpoint to use for this question."
    )
    document_name: Optional[str] = Field(
        None, description="Optional document to scope unstructured/auto retrieval to."
    )

class ChatResponse(BaseModel):
    final_response: str
    conversation_id: UUID4
    message_id: UUID4 # The ID of the AI's response message
    chart_data: Optional[Dict[str, Any]] = None

class ConversationInfo(BaseModel):
    id: UUID4
    title: str
    created_at: Any
    updated_at: Any
    # When the user pinned it (None = not pinned); pinned conversations are listed first.
    pinned_at: Any = None

    class Config:
        from_attributes = True

class ConversationListResponse(BaseModel):
    total_count: int
    conversations: list[ConversationInfo]

class MessageError(BaseModel):
    """User-safe description of why an AI message failed (app.utils.chat_errors) - never exception text."""
    code: str
    message: str
    retryable: bool


class MessageInfo(BaseModel):
    id: UUID4
    role: str
    content: str
    chart_data: Optional[Dict[str, Any]] = None
    feedback_status: Optional[Literal["like", "dislike"]] = None
    created_at: Any
    # Lifecycle of an AI reply (see app.services.chat_runner): "generating" | "complete" | "failed".
    # Always "complete" for human messages and for messages that predate the column.
    status: str = "complete"
    error_code: Optional[str] = None
    # Filled in by the endpoint from error_code when status == "failed".
    error: Optional[MessageError] = None
    updated_at: Any = None
    # Structured (db) vs unstructured (doc) source tracking.
    # The full `context` payload is NOT included here — it can be large
    # (KPI/rules/examples/tables, or document chunks with full excerpt text)
    # and bulk message lists would balloon in size. Fetch it on demand via
    # GET /api/v1/context/messages/{message_id} instead.
    response_source: Optional[Literal["db", "doc", "both"]] = None
    sql_query: Optional[str] = None
    # How a data answer was presented (answer / ranking / trend / comparison / breakdown / listing / legacy).
    # None = an older message or a non-data answer: treat as "legacy".
    response_format: Optional[str] = None
    # Why pipeline fields
    why_plan: Optional[List[Dict[str, Any]]] = None
    why_findings: Optional[List[Dict[str, Any]]] = None
    why_synthesis: Optional[str] = None
    why_stage: Optional[str] = None
    why_summary_sql: Optional[str] = None
    why_summary_rows: Optional[List[Dict[str, Any]]] = None
    why_summary_chart: Optional[Dict[str, Any]] = None
    @field_validator("why_plan", "why_findings", "why_summary_rows", mode="before")
    @classmethod
    def coerce_to_list(cls, v):
        if isinstance(v, dict):
            return [v]
        return v

    class Config:
        from_attributes = True

class MessageStatusResponse(MessageInfo):
    """GET /api/v1/chat/messages/{id} - poll target for stream recovery. Same fields as a message in the list,
    so a recovered answer renders exactly like a reloaded one."""
    conversation_id: UUID4


class MessageListResponse(BaseModel):
    messages: list[MessageInfo]

class ShareConversationResponse(BaseModel):
    messages: list[MessageInfo]
    title: str
    created_at: Any

class ShareMessageResponse(BaseModel):
    message: MessageInfo