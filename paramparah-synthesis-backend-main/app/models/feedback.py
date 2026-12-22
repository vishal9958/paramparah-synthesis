# app/models/feedback.py
import uuid
from sqlalchemy import Column, DateTime, ForeignKey, String, Enum, func
from sqlalchemy.orm import relationship # Import relationship
from sqlalchemy.dialects.mysql import CHAR
from app.db.base import Base
import enum

class FeedbackRating(str, enum.Enum):
    LIKE = "like"
    DISLIKE = "dislike"

class Feedback(Base):
    __tablename__ = "feedback"

    id = Column(CHAR(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    
    message_id = Column(CHAR(36), ForeignKey("messages.id"), unique=True, nullable=False)
    user_id = Column(CHAR(36), ForeignKey("users.id"), nullable=False)
    rating = Column(Enum(FeedbackRating), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    
    rating_message = Column(String(255), nullable=True)
    

    message = relationship("Message", back_populates="feedback")
    user = relationship("User", back_populates="feedback")
    