# app/crud/crud_admin.py
from sqlalchemy.orm import Session
from sqlalchemy import desc
from datetime import datetime
from typing import Optional

from app.models.user import User
from app.models.feedback import Feedback, FeedbackRating
from app.models.conversation import Conversation, Message
from app.crud import crud_conversation

# app/crud/crud_admin.py
from sqlalchemy.orm import Session
from sqlalchemy import desc
from datetime import date, datetime, time
import zoneinfo

from app.models.user import User
from app.models.conversation import Conversation
from app.models.conversation import Message

# Define Timezones
IST = zoneinfo.ZoneInfo("Asia/Kolkata")
UTC = zoneinfo.ZoneInfo("UTC")

def _convert_date_range_to_utc(start_date: date | None, end_date: date | None):
    """
    Helper to convert IST Date inputs into UTC Datetime ranges for DB querying.
    """
    utc_start = None
    utc_end = None

    if start_date:
        # Create a datetime at 00:00:00 IST
        dt_start = datetime.combine(start_date, time.min).replace(tzinfo=IST)
        # Convert to UTC
        utc_start = dt_start.astimezone(UTC)

    if end_date:
        # Create a datetime at 23:59:59.999999 IST
        dt_end = datetime.combine(end_date, time.max).replace(tzinfo=IST)
        # Convert to UTC
        utc_end = dt_end.astimezone(UTC)
        
    return utc_start, utc_end

def get_filtered_users(
    db: Session, 
    *, 
    start_date: date | None = None, 
    end_date: date | None = None
) -> list[User]:
    """
    Get users. If dates are provided, only return users who had conversations 
    within that IST date range.
    """
    query = db.query(User)

    if start_date or end_date:
        # Join with conversations to filter based on activity
        query = query.join(Conversation)
        
        utc_start, utc_end = _convert_date_range_to_utc(start_date, end_date)
        
        if utc_start:
            query = query.filter(Conversation.updated_at >= utc_start)
        if utc_end:
            query = query.filter(Conversation.updated_at <= utc_end)
            
        # Distinct is needed because a user might have multiple conversations
        query = query.distinct()

    return query.order_by(User.email).all()


def get_conversations_by_user_admin(
    db: Session, 
    *, 
    user_id: str, 
    start_date: date | None = None, 
    end_date: date | None = None,
    skip: int = 0,
    limit: int = 20
) -> tuple[list[Conversation], int]:
    """
    Get paginated conversations for a user with IST date filtering.
    Returns (conversations, total_count).
    """
    query = db.query(Conversation).filter(Conversation.user_id == user_id)

    # Apply Date Filters (IST -> UTC)
    utc_start, utc_end = _convert_date_range_to_utc(start_date, end_date)

    if utc_start:
        query = query.filter(Conversation.updated_at >= utc_start)
    if utc_end:
        query = query.filter(Conversation.updated_at <= utc_end)

    # Get Total Count (before pagination)
    total_count = query.count()

    # Apply Pagination and Sorting
    conversations = query.order_by(desc(Conversation.created_at)).offset(skip).limit(limit).all()

    return conversations, total_count

def get_admin_conversation_messages(db: Session, conversation_id: str) -> list[Message]:
    """
    Get messages for a conversation without ownership check (Admin Override).
    """
    # Ordered on ids, never on whole rows (see crud_conversation.messages_in_order).
    return crud_conversation.get_all_conversation_messages(db=db, conversation_id=conversation_id)

def get_negative_feedback_log(
    db: Session, 
    skip: int = 0, 
    limit: int = 20,
    start_date: date | None = None, # Add param
    end_date: date | None = None    # Add param
) -> tuple[list[dict], int]:
    """
    Retrieves a paginated list of negative feedback interactions, filtered by date.
    Returns (list_of_data_dicts, total_count).
    """
    # 1. Base Query: Join Feedback, User, and the AI Message
    query = (
        db.query(Feedback, User, Message)
        .join(User, Feedback.user_id == User.id)
        .join(Message, Feedback.message_id == Message.id)
        .filter(Feedback.rating == FeedbackRating.DISLIKE)
    )

    # 2. Apply Date Filters (IST -> UTC)
    # We reuse the helper function we defined earlier in this file!
    utc_start, utc_end = _convert_date_range_to_utc(start_date, end_date)

    if utc_start:
        query = query.filter(Feedback.created_at >= utc_start)
    if utc_end:
        query = query.filter(Feedback.created_at <= utc_end)

    # 3. Get Total Count (after filtering)
    total_count = query.count()

    # 4. Apply Pagination & Sort by Newest Feedback
    results = query.order_by(desc(Feedback.created_at)).offset(skip).limit(limit).all()

    # 5. Process results to find the corresponding Human Question
    formatted_data = []
    
    for feedback, user, ai_message in results:
        human_msg = crud_conversation.get_previous_message(
            db, conversation_id=ai_message.conversation_id, before=ai_message.created_at, role='human'
        )
        
        question_text = human_msg.content if human_msg else "Unknown Question (Context Lost)"

        formatted_data.append({
            "feedback_id": feedback.id,
            "user_email": user.email,
            "user_name": user.name,
            "submitted_at": feedback.created_at,
            "rating_message": feedback.rating_message,
            "conversation_id": ai_message.conversation_id,
            "conversation_title": ai_message.conversation.title,
            "conversation_created_at": ai_message.conversation.created_at,
            "user_question": question_text,
            "ai_response": ai_message.content,
            "ai_sql_query": ai_message.sql_query,
            "ai_chart_data": ai_message.chart_data
        })

    return formatted_data, total_count