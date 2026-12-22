# app/api/endpoints/feedback.py
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app import schemas, crud, models
from app.api import deps
from app.services import azure_ai_search_service

router = APIRouter()


@router.post("", status_code=status.HTTP_200_OK)
def submit_feedback(
    feedback_in: schemas.FeedbackCreate,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Submit feedback (like/dislike) for an AI message with toggle functionality.
    """
    status, final_feedback, message = crud.crud_feedback.handle_feedback(
        db=db, feedback_in=feedback_in, user_id=current_user.id
    )

    if status == "not_found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found or you do not have permission to provide feedback on it.",
        )

    # --- AI Search Orchestration ---
    # We need the original question for the search index
    human_message_content = None
    if message:
        human_message = crud.crud_conversation.get_previous_message(
            db, conversation_id=message.conversation_id, before=message.created_at
        )
        if human_message:
            human_message_content = human_message.content

    if status == "deleted" or (status == "updated" and final_feedback.rating == schemas.FeedbackRating.DISLIKE):
        # If feedback was removed OR changed to a dislike, ensure it's not in the search index.
        azure_ai_search_service.delete_feedback_document(message_id=str(feedback_in.message_id))

    elif (status == "created" or status == "updated") and final_feedback.rating == schemas.FeedbackRating.LIKE:
        # If feedback was created or updated to a "like", add/update it in the search index.
        if human_message_content and message and message.sql_query:
            azure_ai_search_service.add_feedback_document(
                message_id=str(message.id),
                question=human_message_content,
                # The template when the answer has one: an example must show the structure, not one day's dates.
                sql_query=((message.time_period or {}).get("sql_template") or message.sql_query)
            )

    return {"status": status, "rating": final_feedback.rating.value if final_feedback else None}