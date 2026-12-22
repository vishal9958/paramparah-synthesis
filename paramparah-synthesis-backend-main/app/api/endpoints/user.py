# app/api/endpoints/user.py

from fastapi import APIRouter, Depends, HTTPException, status, Response
from sqlalchemy.orm import Session
from datetime import datetime, timezone
from fastapi.security import OAuth2PasswordRequestForm

from app.api import deps
from app import schemas, crud
from app.core import security
from app.core.config import settings
from app.models.user import User
from app.services import user_access_service
from app.services.azure_token_validator import AzureTokenValidator
from app.services.user_access_service import UserAccessError




router = APIRouter()

@router.post("", response_model=schemas.user.User, status_code=status.HTTP_201_CREATED)
def create_user(
    *,
    db: Session = Depends(deps.get_db),
    user_in: schemas.user.UserCreate,
):
    """
    Create a new user in the system.
    """
    if user_in.key != settings.USER_CREATION_KEY:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid user creation key.",
        )

    user = crud.get_user_by_email(db=db, email=user_in.email)
    if user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The user with this email already exists in the system.",
        )

    user = crud.create_user(db=db, user=user_in)
    return user


@router.post("/login", response_model=schemas.Token)
def login(
    response: Response,
    db: Session = Depends(deps.get_db),
    form_data: OAuth2PasswordRequestForm = Depends()
):
    """
    OAuth2 compatible token login, get an access token for future requests.
    """
    user = crud.authenticate(db, email=form_data.username, password=form_data.password)
    if not user:
        raise HTTPException(status_code=400, detail="Incorrect email or password")
    elif not user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")

    # Create access and refresh tokens
    access_token = security.create_access_token(subject=user.id)
    refresh_token_db = crud.create_refresh_token(db, user_id=user.id)

    # Set the refresh token in an HttpOnly cookie
    response.set_cookie(
        key="refresh_token",
        value=refresh_token_db.token,
        httponly=True,
        secure=True, # Set to False if not using HTTPS in dev
        samesite="none",
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60
    )
    
    return {
        "access_token": access_token,
        "refresh_token": refresh_token_db.token, # Send in body for mobile/non-browser clients
        "token_type": "bearer",
    }


@router.post("/refresh", response_model=schemas.Token)
def refresh_token(
    response: Response,
    db: Session = Depends(deps.get_db),
    refresh_token_in: str = Depends(deps.get_refresh_token_from_cookie) # A new dependency
):
    """
    Get a new access token from a refresh token.
    """
    if not refresh_token_in:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing refresh token")

    refresh_token_db = crud.get_refresh_token(db, token=refresh_token_in)

    if not refresh_token_db:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token")

    if refresh_token_db.expires_at.replace(tzinfo=timezone.utc) < datetime.now(timezone.utc):
        crud.expire_refresh_token(db, token_id=refresh_token_db.id)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired")

    # A blocked (or removed) user cannot renew a session: their access ends with the access token they hold.
    user = crud.get_user(db, user_id=refresh_token_db.user_id)
    if not user or not user.is_active:
        crud.expire_refresh_token(db, token_id=refresh_token_db.id)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="This account is not active")

    # Expire the used token (part of rotation)
    crud.expire_refresh_token(db, token_id=refresh_token_db.id)

    # Issue a new pair of tokens
    new_access_token = security.create_access_token(subject=refresh_token_db.user_id)
    new_refresh_token_db = crud.create_refresh_token(db, user_id=refresh_token_db.user_id)

    # Set the new refresh token in the cookie
    response.set_cookie(
        key="refresh_token",
        value=new_refresh_token_db.token,
        httponly=True,
        secure=True, # Set to False if not using HTTPS in dev
        samesite="none",
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60
    )

    return {
        "access_token": new_access_token,
        "refresh_token": new_refresh_token_db.token,
        "token_type": "bearer",
    }

@router.get("/me", response_model=schemas.User)
def read_user_me(
    current_user: User = Depends(deps.get_current_user)
):
    """
    Get current user.
    """
    return current_user

@router.patch("/me/preferences", response_model=schemas.User)
def update_user_preferences(
    preferences_in: schemas.UserPreferencesUpdate,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """
    Change the current user's UI preferences. Send only the keys to change; null clears a key (back to the default).
    Returns the user, so the client replaces what it holds.
    """
    return crud.update_preferences(db, current_user, preferences_in.model_dump(exclude_unset=True))

@router.post("/me/password", status_code=status.HTTP_204_NO_CONTENT)
def change_my_password(
    body: schemas.PasswordChange,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """
    Change the signed-in user's own password. Only for accounts that have one (guests); a Microsoft account has none.
    A wrong current password is a 400, not a 401/403: the client treats those two as "session expired".
    """
    try:
        user_access_service.change_own_password(
            db, current_user, current_password=body.current_password, new_password=body.new_password
        )
    except UserAccessError as error:
        raise HTTPException(status_code=error.status_code, detail=error.message)
    return Response(status_code=status.HTTP_204_NO_CONTENT)

@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    response: Response,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.get_current_user),
):
    """
    Logout user by revoking refresh token.
    """
    token_id = crud.get_refresh_token_id_by_user_id(db, user_id=current_user.id)
    print("TOKEN ID: ", token_id)
    if token_id:
        crud.expire_refresh_token(db, token_id=token_id)
    response.delete_cookie(
        key="refresh_token",
        httponly=True,
        secure=True, # Set to False if not using HTTPS in dev
        samesite="none",
    )

@router.post("/azure-login", response_model=schemas.Token)
def azure_login(
    response: Response,
    azure_token: schemas.user.AzureTokenData,
    db: Session = Depends(deps.get_db),
):
    """
    Login user with Azure AD.
    """
    azure_token_validator = AzureTokenValidator()
    azure_token_data = azure_token_validator.validate_azure_token(azure_token.access_token)

    email = azure_token_data.email
    
    if not email:
        raise HTTPException(status_code=400, detail="Azure token missing email claim")
    user = crud.get_user_by_email(db, email=email)
    if not user:        
        user_data = crud.create_azure_user(
            db=db,
            oid=azure_token_data.oid,
            email=email,
            name=azure_token_data.name,
            roles=azure_token_data.roles
        )

        user = user_data
    else:
        # update user role if it has changed in Azure AD
        user = crud.update_user_role(db, user_id=user.id, new_roles=azure_token_data.roles)

    if not user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")
    
    
    # Create access and refresh tokens
    access_token = security.create_access_token(subject=user.id)
    refresh_token_db = crud.create_refresh_token(db, user_id=user.id)

    # Set the refresh token in an HttpOnly cookie
    response.set_cookie(
        key="refresh_token",
        value=refresh_token_db.token,
        httponly=True,
        secure=True, # Set to False if not using HTTPS in dev
        samesite="none",
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60
    )

    return {
        "access_token": access_token,
        "refresh_token": refresh_token_db.token, # Send in body for mobile/non-browser clients
        "token_type": "bearer",
    }