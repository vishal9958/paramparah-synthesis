# app/schemas/ppt.py
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, UUID4


class PPTGenerateRequest(BaseModel):
    conversation_id: UUID4 = Field(..., description="Conversation to build the deck from.")
    title: str = Field(..., description="Deck title.")
    subtitle: str = Field(..., description="Deck subtitle.")
    appendix: bool = True
    upload: bool = Field(True, description="Upload the rendered PPTX to blob storage and return a download link.")
    include_pptx: bool = Field(True, description="Include the rendered PPTX as base64 in the response.")


class PPTGenerateResponse(BaseModel):
    ir: Dict[str, Any]
    slide_count: int
    download_url: Optional[str] = None
    blob: Optional[Dict[str, Any]] = None
    pptx_base64: Optional[str] = None


class PPTEditRequest(BaseModel):
    ir: Dict[str, Any] = Field(..., description="Deck IR previously returned by /generate or /edit.")
    prompt: str = Field(..., description="Natural-language description of the edit(s) to make.")
    model: Optional[str] = Field(None, description="Override the deployment used for this edit call.")
    upload: bool = True
    include_pptx: bool = True


class PPTEditResponse(BaseModel):
    ir: Dict[str, Any]
    applied: List[str]
    warnings: List[str]
    model: str
    download_url: Optional[str] = None
    blob: Optional[Dict[str, Any]] = None
    pptx_base64: Optional[str] = None


class PPTScopeResponse(BaseModel):
    in_scope: List[str]
    note: str
