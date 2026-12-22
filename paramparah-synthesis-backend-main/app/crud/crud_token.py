# app/crud/crud_token.py
import secrets
from sqlalchemy.orm import Session
from datetime import datetime, timedelta, timezone

from app.core.config import settings
from app.models.token import RefreshToken

def create_refresh_token(db: Session, user_id: str) -> RefreshToken:
    # Delete any existing refresh tokens for the user to enforce single session
    db.query(RefreshToken).filter(RefreshToken.user_id == user_id).delete()
    db.commit()
    
    token_value = secrets.token_urlsafe(64)
    expires_at = datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    
    db_token = RefreshToken(
        user_id=user_id,
        token=token_value,
        expires_at=expires_at
    )
    db.add(db_token)
    db.commit()
    db.refresh(db_token)
    return db_token

def get_refresh_token(db: Session, token: str) -> RefreshToken | None:
    return db.query(RefreshToken).filter(RefreshToken.token == token).first()

def delete_user_tokens(db: Session, user_id: str) -> None:
    """Ends every session the user could renew: blocking a user, or changing a guest's password, uses this."""
    db.query(RefreshToken).filter(RefreshToken.user_id == str(user_id)).delete()
    db.commit()

def expire_refresh_token(db: Session, token_id: str):
    db_token = db.query(RefreshToken).filter(RefreshToken.id == token_id).first()
    if db_token:
        db.delete(db_token)
        db.commit()