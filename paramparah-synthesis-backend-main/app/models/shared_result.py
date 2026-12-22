# app/models/shared_result.py
import uuid
from sqlalchemy.sql import func
from sqlalchemy.dialects.mysql import CHAR
from sqlalchemy import Column, ForeignKey, String, JSON, DateTime

from app.db.base import Base

class SharedResult(Base):
    __tablename__ = "shared_results"
    
    id = Column(CHAR(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    # The unique, secure token for the URL
    access_token = Column(String(255), unique=True, index=True, nullable=False)
    
    # The original message this result is from
    message_id = Column(CHAR(36), ForeignKey("messages.id"), nullable=False)
    
    # We can store the question and result data for quick access
    question = Column(String(1024))
    result_data = Column(JSON)
    chart_data = Column(JSON, nullable=True)
    
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    expires_at = Column(DateTime(timezone=True), nullable=False)