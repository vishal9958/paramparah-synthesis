# app/schemas/token.py

from pydantic import UUID4
from pydantic import BaseModel

class Token(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"

class TokenPayload(BaseModel):
    sub: UUID4 | None = None