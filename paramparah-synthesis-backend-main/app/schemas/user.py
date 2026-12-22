# app/schemas/user.py

from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


# Shared properties
class UserBase(BaseModel):
    email: EmailStr
    role: str

# Properties to receive via API on creation
class UserCreate(UserBase):
    password: str
    key: str  # Key required for user creation

class UserPreferences(BaseModel):
    """The user's UI preferences. Every key is optional: a missing one means "the default", which the frontend owns.
    Keys this version does not know (written by a newer one) are ignored on the way out."""
    model_config = ConfigDict(extra="ignore")

    # Which side an answer card opens on (an explicit "as a table" in the question still wins).
    answer_view: Literal["visual", "table"] | None = None
    theme: Literal["light", "dark", "system"] | None = None
    # Indian (lakh / crore) or international (K / M / B) abbreviations of large numbers.
    number_format: Literal["indian", "international"] | None = None


class UserPreferencesUpdate(UserPreferences):
    """PATCH body: send only the keys to change; null clears a key; an unknown key is a 422."""
    model_config = ConfigDict(extra="forbid")


# Properties to return to client
class User(UserBase):
    id: str
    oid: str | None = None  # Optional oid field
    name: str | None = None  # Optional name field
    is_active: bool
    preferences: UserPreferences | None = None
    # Signs in with an email and password (so it has one to change); false for a Microsoft account.
    has_password: bool = False

    class Config:
        from_attributes = True # Replaces orm_mode = True in Pydantic v2

class PasswordChange(BaseModel):
    """A signed-in user changing their own password (only accounts that have one)."""
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=72)


# Properties stored in DB
class UserInDB(User):
    hashed_password: str

class AzureTokenData(BaseModel):
    access_token: str
    
