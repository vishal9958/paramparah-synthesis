from typing import Generator
from jose import jwt, JWTError
from fastapi import Query, Request, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import models
from app.crud import crud_user
from app.models.user import UserRole
from app.schemas.user import User
from app.core.config import settings
from app.db.session import SessionLocal
from app.schemas.token import TokenPayload
from app.db.source_db import get_source_db


oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/users/login")

def get_db() -> Generator:
    """
    Dependency to get a database session.
    """
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

def health_check_mysql_db():
    try:
        with SessionLocal() as db:
            db.execute(text("SELECT 1"))
            return {"mysql": "connected"}
    except Exception as e:
        return {"mysql": f"error: {str(e)}"}

def health_check_source_db():
    """
    Health check for Source DB.
    Source DB uses a singleton engine, so we just check connectivity.
    """
    try:
        # get_source_db returns the singleton SQLDatabase object
        db = get_source_db()
        db.run("SELECT 1")
        return {"source": "connected"}
    except Exception as e:
        return {"source": f"error: {str(e)}"}

def get_refresh_token_from_cookie(request: Request) -> str | None:
    return request.cookies.get("refresh_token")

def get_current_user(
    db: Session = Depends(get_db), 
    token: str = Depends(oauth2_scheme)
) -> User:
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
        token_data = TokenPayload(sub=payload.get("sub"))
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Could not validate credentials",
        )
    user = crud_user.get_user(db, user_id=token_data.sub) # We need to create crud_user.get_user
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    if not user.is_active:
        # 401, not 400: the client answers a 401 by trying to renew the session, which a blocked user cannot do, and so
        # signs them out instead of leaving them on a page whose every request fails.
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inactive user")

    return user

def get_current_active_admin(
    current_user: models.User = Depends(get_current_user),
) -> models.User:
    """
    Dependency that ensures the user has the ADMIN role.
    """
    if current_user.role != UserRole.SUPERADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The user doesn't have enough privileges",
        )
    return current_user

async def common_pagination_params(skip: int = 0, limit: int = Query(default=100, lte=200)):
    """
    Reusable dependency for handling skip and limit pagination parameters.
    - lte=200 sets a max limit of 200 to prevent abuse.
    """
    return {"skip": skip, "limit": limit}