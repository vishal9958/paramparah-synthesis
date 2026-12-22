# app/schemas/conversation_actions.py

from pydantic import BaseModel

class ShareResponse(BaseModel):
    share_token: str

class ConversationTitleUpdate(BaseModel):
    title: str

class ConversationPinUpdate(BaseModel):
    pinned: bool