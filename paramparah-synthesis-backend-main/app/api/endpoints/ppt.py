# app/api/endpoints/ppt.py
import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app import schemas, models
from app.api import deps
from app.services import ppt_service
from app.services.ppt import deck_edits

log = logging.getLogger(__name__)

router = APIRouter()


@router.get("/scope", response_model=schemas.PPTScopeResponse)
def get_ppt_scope(
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    The set of edit operations POST /edit can apply. Anything outside this
    scope is returned as a warning rather than applied.
    """
    return {
        "in_scope": list(deck_edits.IN_SCOPE_OPS),
        "note": "Anything outside these is reported as an out-of-scope warning.",
    }


@router.post("/generate", response_model=schemas.PPTGenerateResponse)
def generate_ppt(
    req: schemas.PPTGenerateRequest,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Builds a PowerPoint deck from an existing conversation's messages.
    Returns the Deck IR (keep it for follow-up /edit calls), the slide
    count, and — depending on the request flags — a blob download link
    and/or the rendered PPTX as base64.
    """
    try:
        conversation_json = ppt_service.build_conversation_json_from_db(
            db=db,
            conversation_id=str(req.conversation_id),
            user_id=str(current_user.id),
        )
    except ppt_service.ConversationNotFoundError:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found or access denied.",
        )

    try:
        result = ppt_service.generate_deck_from_conversation(
            conversation=conversation_json,
            title=req.title,
            subtitle=req.subtitle,
            appendix=req.appendix,
            upload=req.upload,
            include_pptx=req.include_pptx,
        )
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not build deck from this conversation: {e}",
        )
    except Exception as e:
        log.error("generate_ppt: deck generation failed — %s", e, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Deck generation failed.",
        )

    return result


@router.post("/edit", response_model=schemas.PPTEditResponse)
def edit_ppt(
    req: schemas.PPTEditRequest,
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Applies a natural-language edit request to a previously generated Deck
    IR and re-renders the PPTX. Only the scoped operations from GET /scope
    are ever applied — anything else comes back as a warning, not a change.
    """
    try:
        result = ppt_service.edit_deck(
            ir=req.ir,
            prompt=req.prompt,
            model=req.model,
            upload=req.upload,
            include_pptx=req.include_pptx,
        )
    except Exception as e:
        log.error("edit_ppt: LLM edit failed — %s", e, exc_info=True)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"LLM edit failed: {e}",
        )

    return result
