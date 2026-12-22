# app/schemas/context.py
from pydantic import BaseModel
from typing import Any, Dict, List, Literal, Optional

class SearchableDimensionInfo(BaseModel):
    key: str
    label: str

class SearchableDimensionsResponse(BaseModel):
    dimensions: List[SearchableDimensionInfo]

class DimensionValuesResponse(BaseModel):
    dimension: str
    values: List[str]

class DocumentSearchResultInfo(BaseModel):
    document_id: str
    filename: str
    source_id: Optional[str] = None
    doc_type: Optional[str] = None
    page_count: Optional[int] = None

class DocumentSearchResponse(BaseModel):
    results: List[DocumentSearchResultInfo]

class MessageContextResponse(BaseModel):
    message_id: str
    response_source: Optional[Literal["db", "doc", "both"]] = None
    sql_query: Optional[str] = None
    # Raw semantic-layer payload for this message. For response_source="db"
    # or "both", `selected_tables` (and its nested column/schema details) is
    # stripped out (under structured_context for "both") before being
    # returned here — it's the heaviest part of the payload and
    # isn't needed for the citation/"sources used" display.
    context: Optional[Dict[str, Any]] = None
