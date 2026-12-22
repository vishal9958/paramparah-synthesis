# app/schemas/feedback.py
from pydantic import BaseModel, UUID4
from app.models.feedback import FeedbackRating # Import our Enum

class FeedbackCreate(BaseModel):
    message_id: UUID4
    rating: FeedbackRating # "like" or "dislike"
    rating_message: str | None = None