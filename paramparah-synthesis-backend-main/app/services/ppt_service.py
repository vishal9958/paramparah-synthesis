# app/services/ppt_service.py
"""
Orchestration layer for the EDI → PowerPoint pipeline.

Wraps the ported app/services/ppt/* modules (parser, deck_ir, slide_assembler,
llm_editor) plus app.utils.blob_storage into the two operations the API
exposes:

  generate_deck_from_conversation — conversation JSON (built from a stored
    conversation) → Deck IR + rendered PPTX (+ optional blob upload)
  edit_deck                       — Deck IR + natural-language prompt →
    edited Deck IR + re-rendered PPTX (+ optional blob upload)

build_conversation_json_from_db fetches a conversation's messages from the
existing conversations/messages tables and reshapes them into the
{"messages": [...]} envelope app.services.ppt.parser expects — the same
shape the frontend already gets from GET /conversations/{id}/messages.
"""
import base64
import io
import logging
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app import crud, models
from app.services.ppt.parser import parse_conversation_data
from app.services.ppt.deck_ir import build_ir
from app.services.ppt.slide_assembler import build_presentation_from_ir
from app.services.ppt.llm_editor import apply_prompt
from app.utils import blob_storage

log = logging.getLogger(__name__)


class ConversationNotFoundError(Exception):
    """Raised when the conversation doesn't exist or doesn't belong to the user."""


def build_conversation_json_from_db(
    db: Session, conversation_id: str, user_id: str
) -> Dict[str, Any]:
    """
    Fetches a conversation's messages and reshapes them into the
    {"messages": [{role, content, chart_data, feedback_status, created_at}]}
    envelope app.services.ppt.parser.parse_conversation_data expects.

    Raises ConversationNotFoundError if the conversation doesn't exist or
    isn't owned by user_id.
    """
    conversation = crud.crud_conversation.get_conversation(
        db=db, conversation_id=str(conversation_id), user_id=str(user_id)
    )
    if not conversation:
        raise ConversationNotFoundError(conversation_id)

    # Only finished answers: a deck must not include partial or failed turns.
    db_messages = crud.crud_conversation.get_all_conversation_messages(
        db=db, conversation_id=str(conversation_id), only_complete=True
    )

    ai_message_ids = [str(m.id) for m in db_messages if m.role == "ai"]
    feedback_map = crud.crud_feedback.get_feedback_for_messages(
        db=db, message_ids=ai_message_ids
    )

    messages = []
    for m in db_messages:
        messages.append({
            "role": m.role,
            "content": m.content or "",
            "chart_data": m.chart_data,
            "feedback_status": feedback_map.get(str(m.id)),
            "created_at": m.created_at.isoformat() if m.created_at else "",
        })

    return {"messages": messages}


def _render_bytes(ir: dict) -> bytes:
    buf = io.BytesIO()
    build_presentation_from_ir(ir, buf)
    return buf.getvalue()


def _maybe_upload(data: bytes, title: str, upload: bool) -> Optional[dict]:
    if not upload or not blob_storage.is_configured():
        return None
    try:
        return blob_storage.upload_bytes(data, title)
    except Exception as e:  # surface as metadata, don't fail the whole request
        log.error("ppt_service: blob upload failed — %s", e)
        return {"error": str(e)}


def generate_deck_from_conversation(
    conversation: Dict[str, Any],
    title: str,
    subtitle: str,
    appendix: bool = True,
    upload: bool = True,
    include_pptx: bool = True,
) -> Dict[str, Any]:
    """
    conversation JSON → Deck IR + rendered PPTX (+ optional blob upload).

    Raises ValueError if `conversation` doesn't have a valid "messages" array.
    """
    parsed = parse_conversation_data(conversation)

    ir = build_ir(parsed["turns"], {
        "title": title, "subtitle": subtitle, "appendix": appendix,
    })
    data = _render_bytes(ir)

    resp: Dict[str, Any] = {"ir": ir, "slide_count": len(ir.get("slides", []))}
    blob = _maybe_upload(data, title, upload)
    if blob:
        resp["blob"] = blob
        if blob.get("sas_url"):
            resp["download_url"] = blob["sas_url"]
    if include_pptx:
        resp["pptx_base64"] = base64.b64encode(data).decode("ascii")
    return resp


def edit_deck(
    ir: Dict[str, Any],
    prompt: str,
    model: Optional[str] = None,
    upload: bool = True,
    include_pptx: bool = True,
) -> Dict[str, Any]:
    """
    Deck IR + natural-language prompt → edited Deck IR + re-rendered PPTX
    (+ optional blob upload). Raises on LLM failure — caller maps to HTTP.
    """
    result = apply_prompt(ir, prompt, model=model)

    edited_ir = result["ir"]
    data = _render_bytes(edited_ir)
    title = edited_ir.get("title", "presentation")

    resp: Dict[str, Any] = {
        "ir": edited_ir,
        "applied": result["applied"],
        "warnings": result["warnings"],
        "model": result["model"],
    }
    blob = _maybe_upload(data, title, upload)
    if blob:
        resp["blob"] = blob
        if blob.get("sas_url"):
            resp["download_url"] = blob["sas_url"]
    if include_pptx:
        resp["pptx_base64"] = base64.b64encode(data).decode("ascii")
    return resp
