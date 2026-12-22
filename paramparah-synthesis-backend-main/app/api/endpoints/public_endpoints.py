from fastapi import APIRouter, Depends, HTTPException, status
from requests import Session

from app import crud, schemas
from app.api import deps
from app import crud

public_router = APIRouter()

@public_router.get("/shared-conversation/{conversation_id}", response_model=schemas.ShareConversationResponse)
def get_shared_conversation(
    conversation_id: str,
    share_token: str,
    db: Session = Depends(deps.get_db),
):
    """
    Public endpoint to retrieve the messages of a shared conversation.
    """
    conversation = crud.get_conversation_by_share_token(db=db, token=share_token, conversation_id=conversation_id)
    
    if not conversation:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shared conversation is invalid, has expired, or has been deleted.")

    # Only finished answers: a shared link must never expose in-flight or failed (partial) content.
    messages = crud.get_all_conversation_messages(db=db, conversation_id=conversation.id, only_complete=True)
    return {"messages": messages, "title": conversation.title, "created_at": conversation.created_at}

@public_router.get("/shared-message/{message_id}", response_model=schemas.ShareMessageResponse)
def get_shared_message(
    message_id: str,
    share_token: str,
    db: Session = Depends(deps.get_db),
):
    """
    Public endpoint to retrieve a shared message.
    """
    shared_message = crud.get_message_by_share_token(db=db, token=share_token, message_id=message_id)

    if not shared_message:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shared message is invalid, has expired, or has been deleted.")

    return {"message": shared_message}