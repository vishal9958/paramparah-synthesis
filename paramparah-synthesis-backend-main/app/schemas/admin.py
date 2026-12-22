# app/schemas/admin.py
from pydantic import BaseModel, UUID4, EmailStr, Field, field_validator
from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from app.models.user import UserRole

class UserSelection(BaseModel):
    id: UUID4
    email: EmailStr
    name: str | None
    role: UserRole
    is_active: bool

    class Config:
        from_attributes = True

class AdminConversationView(BaseModel):
    id: UUID4
    title: str
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

class AdminUserListResponse(BaseModel):
    users: List[UserSelection]

class AdminConversationListResponse(BaseModel):
    total_count: int
    conversations: List[AdminConversationView]
    
class NegativeFeedbackView(BaseModel):
    feedback_id: UUID4
    rating_message: str
    user_email: EmailStr
    user_name: str | None
    submitted_at: datetime
    conversation_id: UUID4
    conversation_title: str
    conversation_created_at: datetime
    user_question: str
    ai_response: str
    ai_sql_query: Optional[str] = None
    ai_chart_data: Optional[Dict[str,Any]] = None

class NegativeFeedbackListResponse(BaseModel):
    total_count: int
    items: List[NegativeFeedbackView]


# ── Users page: every account, and the guests who sign in with an email and password ───────────────────────────────

class AdminAccount(BaseModel):
    """One user as the Users page shows them. Never carries a password or its hash."""
    id: str
    email: str
    name: str | None = None
    role: str
    # How they sign in: "microsoft" (no password stored here) or "password" (a guest, or an older password account).
    sign_in: Literal["microsoft", "password"]
    # A guest = a password account with the plain "user" role: the ones this page adds and can reset.
    is_guest: bool
    is_active: bool
    is_self: bool
    created_at: datetime | None = None


class AdminAccountListResponse(BaseModel):
    total: int
    accounts: List[AdminAccount]


class GuestCreate(BaseModel):
    email: EmailStr
    # Empty = the server generates one. A bcrypt hash only sees the first 72 bytes, hence the cap.
    password: str | None = Field(default=None, min_length=8, max_length=72)

    @field_validator("email", mode="before")
    @classmethod
    def _trim_email(cls, value):
        return value.strip() if isinstance(value, str) else value

    @field_validator("password", mode="before")
    @classmethod
    def _blank_is_none(cls, value):
        return None if isinstance(value, str) and not value.strip() else value


class GuestPasswordReset(BaseModel):
    password: str | None = Field(default=None, min_length=8, max_length=72)

    @field_validator("password", mode="before")
    @classmethod
    def _blank_is_none(cls, value):
        return None if isinstance(value, str) and not value.strip() else value


class AccountStatusUpdate(BaseModel):
    is_active: bool


class GuestCredentials(BaseModel):
    """The one response that carries a password in the clear: the superadmin copies it and shares it."""
    account: AdminAccount
    password: str