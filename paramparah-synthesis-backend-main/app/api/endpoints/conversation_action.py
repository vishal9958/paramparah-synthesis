# app/api/endpoints/conversation_actions.py

from sqlalchemy.orm import Session
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Request

from app.api import deps
from app import schemas, crud, models


router = APIRouter()

@router.patch("/{conversation_id}", response_model=schemas.ConversationInfo)
def rename_conversation(
    conversation_id: str,
    title_update: schemas.ConversationTitleUpdate,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Rename a conversation.
    """
    updated_conversation = crud.update_conversation_title(
        db=db,
        conversation_id=conversation_id,
        user_id=current_user.id,
        new_title=title_update.title
    )
    
    if not updated_conversation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found or access denied."
        )
        
    return updated_conversation

@router.put("/{conversation_id}/pin", response_model=schemas.ConversationInfo)
def pin_conversation(
    conversation_id: str,
    pin_update: schemas.ConversationPinUpdate,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Pin or unpin a conversation (pinned ones are listed first).
    """
    conversation = crud.crud_conversation.set_conversation_pinned(
        db=db, conversation_id=conversation_id, user_id=current_user.id, pinned=pin_update.pinned
    )
    if not conversation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found or access denied."
        )
    return conversation

@router.post("/{conversation_id}/share", response_model=schemas.ShareResponse)
def create_conversation_share_link(
    conversation_id: str,
    request: Request, # To build the full URL
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Create or retrieve a shareable token for an entire conversation.
    """
    # Verify the user owns the conversation
    conversation = crud.get_conversation(db=db, conversation_id=conversation_id, user_id=current_user.id)
    if not conversation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found or access denied.")
    
    # Generate a token if one doesn't exist or is expired
    if not conversation.share_token or \
       (conversation.share_token_expires_at and \
        conversation.share_token_expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc)):
        
        conversation = crud.generate_share_token(db=db, conversation=conversation)

    
    return {"share_token": conversation.share_token}

@router.post("/message/{message_id}/share", response_model=schemas.ShareResponse)
def create_message_share_link(
    message_id: str,
    request: Request, # To build the full URL
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Create or retrieve a shareable token for a specific message.
    """
    # Verify the user owns the message
    message = crud.get_message(db=db, message_id=message_id, user_id=current_user.id)
    if not message:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found or access denied.")

    # Generate a token if one doesn't exist or is expired
    if not message.share_token or \
       (message.share_token_expires_at and \
        message.share_token_expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc)):

        message = crud.generate_message_share_token(db=db, message=message)

    return {"share_token": message.share_token}

