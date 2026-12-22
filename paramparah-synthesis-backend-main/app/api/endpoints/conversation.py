# app/api/endpoints/conversations.py

import logging

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.api import deps
from app import schemas, crud, models
from app.core.config import settings
from app.utils.chat_errors import message_error_info

log = logging.getLogger(__name__)

router = APIRouter()

@router.get("", response_model=schemas.ConversationListResponse)
def get_user_conversations(
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
    pagination: dict = Depends(deps.common_pagination_params),
    search: str | None = Query(default=None, min_length=2),
):
    """
    Retrieve a paginated list of conversations for the current user: pinned first, then the most recently active.
    `search` keeps the conversations whose title contains it; `total_count` follows the filter.
    """
    total_count = crud.crud_conversation.get_conversations_count_by_user(db=db, user_id=current_user.id, search=search)
    conversations = crud.crud_conversation.get_conversations_by_user(
        db=db, user_id=current_user.id, skip=pagination['skip'], limit=pagination['limit'], search=search
    )
    return {"total_count": total_count, "conversations": conversations}

@router.get("/{conversation_id}/messages", response_model=schemas.MessageListResponse)
def get_conversation_messages_by_id(
    conversation_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Retrieve all messages for a specific conversation, including feedback status.
    """
    # 1. Verify the user owns this conversation (unchanged)
    conversation = crud.crud_conversation.get_conversation(db=db, conversation_id=conversation_id, user_id=current_user.id)
    if not conversation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found or access denied.")
    
    # 2. Get all messages for the conversation. First lazily fail any AI row
    # whose producer evidently died (no scheduler exists), so a reload never
    # shows a message "generating" forever.
    try:
        crud.crud_conversation.reap_stale_generating(
            db, conversation_id=conversation_id, stale_after_s=settings.CHAT_STALE_AFTER_S
        )
    except SQLAlchemyError as e:
        log.warning("reap_stale_generating failed (non-fatal): %s", e)
        db.rollback()
    messages = crud.crud_conversation.get_all_conversation_messages(db=db, conversation_id=conversation_id)
    
    # --- THIS IS THE NEW LOGIC ---
    # 3. Efficiently fetch feedback for all AI messages in this conversation
    ai_message_ids = [str(msg.id) for msg in messages if msg.role == 'ai']
    feedback_map = crud.crud_feedback.get_feedback_for_messages(db=db, message_ids=ai_message_ids)
    
    # 4. Create the response objects, adding the feedback status
    response_messages = []
    for msg in messages:
        message_info = schemas.MessageInfo.from_orm(msg)
        error = message_error_info(msg)
        message_info.error = schemas.MessageError(**error) if error else None
        if msg.role == 'ai':
            # Get the feedback status from our map, defaulting to None if not found
            message_info.feedback_status = feedback_map.get(str(msg.id))
        response_messages.append(message_info)
        
    
    return {"messages": response_messages }

@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user_conversation(
    conversation_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Delete a conversation and all its messages.
    """
    was_deleted = crud.crud_conversation.delete_conversation(db=db, conversation_id=conversation_id, user_id=current_user.id)
    if not was_deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Conversation not found or access denied.")
    
    return Response(status_code=status.HTTP_204_NO_CONTENT)