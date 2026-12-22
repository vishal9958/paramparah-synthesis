# app/crud/crud_feedback.py
from sqlalchemy.orm import Session, joinedload
from app.models.feedback import Feedback, FeedbackRating
from app.models.conversation import Message
from app.models.conversation import Conversation
from app.schemas.feedback import FeedbackCreate

# app/crud/crud_feedback.py
# ...

def handle_feedback(db: Session, *, feedback_in: FeedbackCreate, user_id: str) -> tuple[str, Feedback | None, Message | None]:
    """
    Handles feedback submission with toggle logic.
    Returns:
    - A status string: "created", "updated", "deleted"
    - The final Feedback object (or None if deleted).
    - The related Message object.
    """
    # 1. Verify that the message exists and belongs to the current user.
    message = (
        db.query(Message)
        .join(Message.conversation) 
        .options(joinedload(Message.conversation))
        .filter(Message.id == str(feedback_in.message_id))
        .filter(Conversation.user_id == user_id)
        .first()
    )

    if not message:
        return "not_found", None, None

    # 2. Check for existing feedback.
    existing_feedback = db.query(Feedback).filter(Feedback.message_id == str(feedback_in.message_id)).first()

    if not existing_feedback:
        # --- Case 1: No feedback exists. CREATE it. ---
        new_feedback = Feedback(
            message_id=str(feedback_in.message_id),
            user_id=user_id,
            rating=feedback_in.rating,
            rating_message=feedback_in.rating_message
        )
        db.add(new_feedback)
        db.commit()
        db.refresh(new_feedback)
        return "created", new_feedback, message

    # --- Cases where feedback already exists ---
    if existing_feedback.rating == feedback_in.rating:
        # --- Case 2: Same rating submitted again. DELETE it (toggle off). ---
        db.delete(existing_feedback)
        db.commit()
        return "deleted", None, message
    else:
        # --- Case 3: Different rating submitted. UPDATE it. ---
        existing_feedback.rating = feedback_in.rating
        db.commit()
        db.refresh(existing_feedback)
        return "updated", existing_feedback, message
    
def get_feedback_for_messages(db: Session, *, message_ids: list[str]) -> dict[str, str]:
    """
    Efficiently fetches feedback for a given list of message IDs.
    Returns a dictionary mapping message_id to its rating ('like' or 'dislike').
    """
    if not message_ids:
        return {}
        
    feedback_list = db.query(Feedback).filter(Feedback.message_id.in_(message_ids)).all()
    
    # Create a mapping for quick lookup: {message_id: "like", ...}
    return {str(feedback.message_id): feedback.rating.value for feedback in feedback_list}