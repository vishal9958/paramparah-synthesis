# app/crud/crud_conversation_actions.py

import secrets
from sqlalchemy.orm import Session
from datetime import datetime, timedelta, timezone

from app.models import conversation
from app.models.conversation import Conversation, Message

def generate_share_token(db: Session, *, conversation: Conversation) -> Conversation:
    """
    Generates a new share token for a conversation, valid for 2 days.
    """
    conversation.share_token = secrets.token_urlsafe(32)
    conversation.share_token_expires_at = datetime.now(timezone.utc) + timedelta(days=2)
    db.commit()
    db.refresh(conversation)
    return conversation

def get_conversation_by_share_token(db: Session, *, token: str, conversation_id: str) -> Conversation | None:
    """
    Retrieves a conversation by its share token, checking for expiration.
    """
    conversation = db.query(Conversation).filter(Conversation.share_token == token, Conversation.id == str(conversation_id)).first()

    if conversation:
        # Check for expiration
        if conversation.share_token_expires_at and \
           conversation.share_token_expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
            
            # Token has expired, so we clear it.
            conversation.share_token = None
            conversation.share_token_expires_at = None
            db.commit()
            return None # Return None as if it was never found
            
    return conversation

def update_conversation_title(db: Session, *, conversation_id: str, user_id: str, new_title: str) -> Conversation | None:
    """
    Updates the title of a specific conversation, ensuring it belongs to the user.
    """
    # First, find the conversation ensuring it belongs to the current user for security.
    conversation = db.query(Conversation).filter(
        Conversation.id == conversation_id,
        Conversation.user_id == user_id
    ).first()
    
    if not conversation:
        # Return None if not found or user doesn't have access
        return None
        
    # Update the title, commit, and refresh
    conversation.title = new_title
    db.commit()
    db.refresh(conversation)
    
    return conversation

def generate_message_share_token(db: Session, *, message: Message) -> Message:
    """
    Generates a new share token for a message, valid for 2 days.
    """
    message.share_token = secrets.token_urlsafe(32)
    message.share_token_expires_at = datetime.now(timezone.utc) + timedelta(days=2)
    db.commit()
    db.refresh(message)
    return message

def get_message_by_share_token(db: Session, *, token: str, message_id: str) -> Message | None:
    """
    Retrieves a message by its share token, checking for expiration.
    """
    message = db.query(Message).filter(Message.share_token == token, Message.id == str(message_id)).first()

    if message:
        # Check for expiration
        if message.share_token_expires_at and \
           message.share_token_expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):

            # Token has expired, so we clear it.
            message.share_token = None
            message.share_token_expires_at = None
            db.commit()
            return None # Return None as if it was never found

    return message
