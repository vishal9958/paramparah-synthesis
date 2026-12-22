# app/api/endpoints/admin.py
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy.orm import Session
from datetime import date # Changed from datetime
from typing import Literal, Optional

from app import schemas, crud, models
from app.api import deps
from app.services import user_access_service
from app.services.user_access_service import UserAccessError

router = APIRouter()

# 1. Get List of Users (Context Aware)
@router.get("/users", response_model=schemas.admin.AdminUserListResponse)
def get_admin_users(
    start_date: Optional[date] = Query(None, description="Filter users active from this date (YYYY-MM-DD)"),
    end_date: Optional[date] = Query(None, description="Filter users active until this date (YYYY-MM-DD)"),
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_admin),
):
    """
    Get a list of users. 
    If date filters are applied, only returns users who created conversations in that range.
    """
    users = crud.crud_admin.get_filtered_users(
        db=db, 
        start_date=start_date, 
        end_date=end_date
    )
    return {"users": users}


# 2. Get Conversations for a User (Paginated & Filtered)
@router.get("/users/{user_id}/conversations", response_model=schemas.admin.AdminConversationListResponse)
def get_user_conversations_admin(
    user_id: str,
    start_date: Optional[date] = Query(None, description="Start date (IST)"),
    end_date: Optional[date] = Query(None, description="End date (IST)"),
    pagination: dict = Depends(deps.common_pagination_params), # Reusing your common pagination dependency
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_admin),
):
    """
    Get a specific user's conversations.
    - Filters by IST Date Range (converted to UTC backend).
    - Returns paginated results.
    """
    print("Pagination Params:", pagination)
    # Verify target user exists
    target_user = crud.get_user(db, user_id=user_id)
    if not target_user:
        raise HTTPException(status_code=404, detail="Target user not found")

    conversations, total_count = crud.crud_admin.get_conversations_by_user_admin(
        db=db, 
        user_id=user_id, 
        start_date=start_date, 
        end_date=end_date,
        skip=pagination['skip'],
        limit=pagination['limit']
    )
    
    return {
        "total_count": total_count,
        "conversations": conversations
    }


# 3. Get Messages for a specific Conversation
@router.get("/conversations/{conversation_id}/messages", response_model=schemas.MessageListResponse)
def get_conversation_messages_admin(
    conversation_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_admin), # Only Admin
):
    """
    Get all messages for a specific conversation (Admin view).
    Bypasses the check that requires the current user to be the owner.
    """
    # Check if conversation exists
    # We can use a simple query here or add a specific get_by_id in crud_admin
    conversation = db.query(models.Conversation).filter(models.Conversation.id == conversation_id).first()
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    messages = crud.crud_admin.get_admin_conversation_messages(db=db, conversation_id=conversation_id)
    
    
    # If you want to show feedback status in admin logs too:
    # (Copied logic from conversations.py to ensure consistency)
    ai_message_ids = [str(msg.id) for msg in messages if msg.role == 'ai']
    feedback_map = crud.crud_feedback.get_feedback_for_messages(db=db, message_ids=ai_message_ids)
    
    response_messages = []
    for msg in messages:
        message_info = schemas.MessageInfo.from_orm(msg)
        if msg.role == 'ai':
            message_info.feedback_status = feedback_map.get(str(msg.id))
        response_messages.append(message_info)

    return {"messages": response_messages}

@router.get("/feedback/negative", response_model=schemas.admin.NegativeFeedbackListResponse)
def get_negative_feedback_logs(
    start_date: Optional[date] = Query(None, description="Filter from date (IST)"),
    end_date: Optional[date] = Query(None, description="Filter until date (IST)"),
    pagination: dict = Depends(deps.common_pagination_params),
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_admin),
):
    """
    Get a log of all 'Disliked' responses to analyze AI failures.
    Supports date range filtering.
    """
    items, total_count = crud.crud_admin.get_negative_feedback_log(
        db=db, 
        skip=pagination['skip'], 
        limit=pagination['limit'],
        start_date=start_date, # Pass param
        end_date=end_date      # Pass param
    )
    
    return {
        "total_count": total_count,
        "items": items
    }


# ═══════════════════════════════════════════
#  USERS PAGE: who can sign in
# ═══════════════════════════════════════════

def _http(error: UserAccessError) -> HTTPException:
    return HTTPException(status_code=error.status_code, detail=error.message)


@router.get("/accounts", response_model=schemas.AdminAccountListResponse)
def list_accounts(
    search: Optional[str] = Query(None, max_length=100, description="Part of the email or name"),
    sign_in: Literal["all", "microsoft", "password"] = Query("all", description="How they sign in"),
    limit: int = Query(200, ge=1, le=200),
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_admin),
):
    """Every user, newest first: the Microsoft ones and the guests who sign in with an email and password."""
    total, accounts = user_access_service.list_accounts(
        db, viewer_id=current_user.id, search=search, sign_in=sign_in, limit=limit
    )
    return {"total": total, "accounts": accounts}


@router.post("/guests", response_model=schemas.GuestCredentials, status_code=status.HTTP_201_CREATED)
def create_guest(
    body: schemas.GuestCreate,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_admin),
):
    """
    Allows a person to sign in with an email and password. The password is the one given or a generated one, and this is
    the only response that carries it: the superadmin shares it with the guest.
    """
    try:
        account, password = user_access_service.create_guest(
            db, viewer_id=current_user.id, email=body.email, password=body.password
        )
    except UserAccessError as error:
        raise _http(error)
    return {"account": account, "password": password}


@router.post("/guests/{guest_id}/password", response_model=schemas.GuestCredentials)
def reset_guest_password(
    guest_id: str,
    body: schemas.GuestPasswordReset,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_admin),
):
    """A new password for a guest. The old one stops working and the guest is signed out."""
    try:
        account, password = user_access_service.reset_guest_password(
            db, viewer_id=current_user.id, guest_id=guest_id, password=body.password
        )
    except UserAccessError as error:
        raise _http(error)
    return {"account": account, "password": password}


@router.patch("/accounts/{user_id}", response_model=schemas.AdminAccount)
def update_account_access(
    user_id: str,
    body: schemas.AccountStatusUpdate,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_active_admin),
):
    """Blocks or unblocks any user except yourself. A blocked user is signed out and cannot sign in again."""
    try:
        return user_access_service.set_active(
            db, actor_id=current_user.id, user_id=user_id, is_active=body.is_active
        )
    except UserAccessError as error:
        raise _http(error)