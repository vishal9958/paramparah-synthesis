# app/crud/crud_conversation.py
from decimal import Decimal
from datetime import date, datetime, timezone
from sqlalchemy import and_, case, func, or_, text, update
from sqlalchemy.orm import Session
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers.string import StrOutputParser

from app.models.user import User
from app.utils.llm_factory import get_reasoning_llm
from app.models.conversation import Conversation, Message

TITLE_GENERATION_PROMPT = "Generate exactly one short title (maximum 5 words) for a conversation that starts with this user question: '{question}'. The title must be a single line without quotes, punctuation at the end, or multiple options"

# Message.created_at is second-precision, and a turn's human row and AI
# placeholder are inserted in the same transaction, so ordering by
# created_at alone ties. Human sorts before AI within the same second.
MESSAGE_ROLE_RANK = case((Message.role.in_(("human", "user")), 0), else_=1)

# A row a producer may still legitimately write to: still generating, or
# lazily reaped as interrupted while its producer was actually alive (e.g. a
# blocked event loop) - that producer is allowed to bring it back / finish it.
_OPEN_MESSAGE = or_(
    Message.status == "generating",
    and_(Message.status == "failed", Message.error_code == "generation_interrupted"),
)


def messages_in_order(db: Session, ordered_ids: list[str]) -> list[Message]:
    """
    Loads Message rows in the order of `ordered_ids`.

    Messages can carry very large JSON (why findings, chart data, context). Asking MySQL to ORDER BY while it SELECTs
    those columns can fail with error 1038 ("Out of sort memory") however few rows there are: Azure's default
    sort_buffer_size is only 256 KB. So every ordering over messages is done on ids alone (narrow rows that always fit)
    and the full rows are fetched afterwards, with no sort - never `.order_by(...)` on a query of whole Message rows.
    """
    if not ordered_ids:
        return []
    by_id = {m.id: m for m in db.query(Message).filter(Message.id.in_(ordered_ids)).all()}
    return [by_id[i] for i in ordered_ids if i in by_id]


def get_conversation(db: Session, *, conversation_id: str, user_id: str) -> Conversation | None:
    """
    Fetches a conversation by its ID, ensuring it belongs to the specified user.
    """
    return db.query(Conversation).filter(Conversation.id == conversation_id, Conversation.user_id == user_id).first()

def get_message(db: Session, *, message_id: str, user_id: str) -> Message | None:
    """
    Fetch a message by its ID, ensuring it belongs to the specified user.
    """
    return (
        db.query(Message)
        .join(Message.conversation)  # explicit join
        .filter(
            Message.id == message_id,
            Conversation.user_id == user_id
        )
        .first()
    )


def create_conversation(
    db: Session, *, user: User, question: str, title: str | None = None
) -> Conversation:
    """
    Creates a new, empty conversation for a user.

    `title=None` generates one with a blocking LLM call (original
    behaviour). The streaming path passes a provisional title instead and
    sets the real one later via update_conversation_title, so that LLM call
    runs off the request path.
    """
    conversation_title = title if title is not None else generate_conversation_title(question)
    db_conversation = Conversation(user_id=user.id, title=conversation_title)
    db.add(db_conversation)
    db.commit()
    db.refresh(db_conversation)
    return db_conversation

def update_conversation_title(db: Session, *, conversation_id: str, title: str) -> None:
    # updated_at is set explicitly (Python UTC, like _bump_conversation): left
    # alone, Conversation's onupdate=func.now() would stamp it with the DB
    # clock, which can disagree with the UTC values everything else writes.
    db.execute(
        update(Conversation)
        .where(Conversation.id == conversation_id)
        .values(title=title, updated_at=datetime.now(timezone.utc))
    )
    db.commit()

def get_conversation_messages(db: Session, *, conversation_id: str, limit: int = 3) -> list[Message]:
    """
    Retrieves the most recent messages from a conversation, oldest first.

    Excludes AI rows that never completed (generating / failed): they carry
    partial or no content and must not leak into the next turn's history.
    Over-fetches (limit * 4) because that filter - and the orphaned-human
    pruning in ConversationHistoryViews - can drop rows; the caller trims
    back down to limit * 2.
    """
    newest_first = [
        row[0]
        for row in (
            db.query(Message.id)
            .filter(
                Message.conversation_id == str(conversation_id),
                or_(Message.role.notin_(("ai", "assistant")), Message.status == "complete"),
            )
            .order_by(Message.created_at.desc(), MESSAGE_ROLE_RANK.desc())
            .limit(limit * 4)
            .all()
        )
    ]
    return messages_in_order(db, newest_first[::-1])

def _clean_for_json(obj):
    """Recursively converts Decimal/date/datetime for JSON column storage."""
    if isinstance(obj, dict):
        return {k: _clean_for_json(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_clean_for_json(i) for i in obj]
    if isinstance(obj, Decimal):
        return float(obj)
    if isinstance(obj, (date, datetime)):
        return obj.isoformat()
    return obj


def _state_to_message_columns(state: dict | None) -> dict:
    """Maps a graph final_state onto Message's payload columns - the one place that knows the mapping."""
    state = state or {}
    # Every JSON column goes through _clean_for_json: an unserialisable value
    # (a stray Decimal/date from SQL results) would otherwise fail the write,
    # and a failed write now means a failed turn.
    return dict(
        selected_tables=_clean_for_json(state.get("table_names")),
        sql_query=state.get("sql_query"),
        time_period=_clean_for_json(state.get("time_period")),
        chart_data=_clean_for_json(state.get("chart_data")),
        chart_config=_clean_for_json(state.get("chart_config")),
        # Token tracking
        input_tokens=state.get("input_tokens"),
        output_tokens=state.get("output_tokens"),
        total_tokens=state.get("total_tokens"),
        # Why pipeline
        why_plan=_clean_for_json(state.get("why_plan")),
        why_findings=_clean_for_json(state.get("why_findings")),
        why_synthesis=state.get("why_synthesis"),       # plain text, no cleaning needed
        why_stage=state.get("why_stage"),               # plain string
        why_summary_sql=state.get("why_summary_sql"),   # plain string
        why_summary_rows=_clean_for_json(state.get("why_summary_rows")),
        why_summary_chart=_clean_for_json(state.get("why_summary_chart")),
        # Structured (db) vs unstructured (doc) source tracking
        context=_clean_for_json(state.get("context")),
        response_source=state.get("response_source"),
        # Final presentation format of a data answer (None for any other kind of turn) - see
        # app.services.response_format.
        response_format=state.get("response_format"),
    )


def _bump_conversation(db: Session, conversation: Conversation) -> None:
    # Conversation.updated_at has onupdate=func.now(), but that only fires
    # when the Conversation row itself is part of an UPDATE - inserting a
    # child Message row never touches it. Bump it explicitly so
    # get_conversations_by_user's ORDER BY updated_at DESC actually reflects
    # recent activity, not just conversation-metadata edits.
    conversation.updated_at = datetime.now(timezone.utc)
    db.add(conversation)


def create_message(db: Session, *, conversation: Conversation, role: str,
                   content: str, state: dict = None) -> Message:
    """
    Creates and saves a new, complete message to a conversation.
    The 'state' dict contains all the AI generation metadata.
    """
    db_message = Message(
        conversation_id=conversation.id,
        role=role,
        content=content,
        **_state_to_message_columns(state),
    )
    db.add(db_message)
    _bump_conversation(db, conversation)

    db.commit()
    db.refresh(db_message)
    return db_message


# ---------------------------------------------------------------------------
# Streaming lifecycle (see app.services.chat_runner). Every state-changing
# update below is conditional on the row still being "open" and runs as a
# single UPDATE statement, so a concurrent reader (the poll endpoint) sees
# either (generating, partial text) or (complete, full text) - never a mix -
# and a late/duplicate writer can never overwrite a finished row.
# ---------------------------------------------------------------------------

def create_turn_messages(
    db: Session, *, conversation: Conversation, human_content: str, ai_message_id: str
) -> tuple[Message, Message]:
    """
    Inserts the turn's human message and the AI placeholder
    (status='generating', empty content, pre-assigned id) in ONE commit, so a
    turn is never left with a human row and no AI row to recover.
    """
    human = Message(conversation_id=conversation.id, role="human", content=human_content)
    ai = Message(
        id=ai_message_id,
        conversation_id=conversation.id,
        role="ai",
        content="",
        status="generating",
    )
    db.add_all([human, ai])
    _bump_conversation(db, conversation)
    db.commit()
    db.refresh(human)
    db.refresh(ai)
    return human, ai


def update_message_progress(db: Session, *, message_id: str, content: str | None = None) -> int:
    """
    Flushes progress for an open AI row: new content (if given) and a fresh
    updated_at. Also revives a row that was reaped as interrupted while its
    producer was in fact still alive. Returns rows affected (0 = the row is
    gone, finished, or stopped by the user - chat_runner treats 0 as "stop
    generating"). `rowcount` is MATCHED rows (SQLAlchemy's MySQL dialects set
    CLIENT.FOUND_ROWS), so an update that happens to rewrite identical values
    within the same second still returns 1.
    """
    values = {"updated_at": func.now(), "status": "generating", "error_code": None}
    if content is not None:
        values["content"] = content
    result = db.execute(update(Message).where(Message.id == message_id, _OPEN_MESSAGE).values(**values))
    db.commit()
    return result.rowcount


def finalize_ai_message(
    db: Session,
    *,
    message_id: str,
    conversation_id: str,
    content: str,
    state: dict | None,
    streaming_output_tokens: int = 0,
) -> bool:
    """
    Completes an AI row: full content, every payload column and the token
    roll-up (graph tokens + estimated streamed-text tokens) in one statement.
    """
    state = dict(state or {})
    output_tokens = (state.get("output_tokens") or 0) + streaming_output_tokens
    state["output_tokens"] = output_tokens
    state["total_tokens"] = (state.get("input_tokens") or 0) + output_tokens

    values = _state_to_message_columns(state)
    values.update(
        content=content.strip() or "No text response generated.",
        status="complete",
        error_code=None,
        updated_at=func.now(),
    )
    result = db.execute(update(Message).where(Message.id == message_id, _OPEN_MESSAGE).values(**values))
    if result.rowcount:
        db.execute(
            update(Conversation)
            .where(Conversation.id == conversation_id)
            .values(updated_at=datetime.now(timezone.utc))
        )
    db.commit()
    return bool(result.rowcount)


def mark_message_failed(
    db: Session,
    *,
    message_id: str,
    error_code: str,
    content: str | None = None,
    state: dict | None = None,
) -> bool:
    """
    Marks an open AI row failed. Keeps the partial text (never replaces
    flushed text with an empty string) and persists whatever payload/token
    data the turn had gathered, without nulling anything out.
    """
    values: dict = {"status": "failed", "error_code": error_code, "updated_at": func.now()}
    values.update(_partial_values(content, state))
    result = db.execute(update(Message).where(Message.id == message_id, _OPEN_MESSAGE).values(**values))
    db.commit()
    return bool(result.rowcount)


def _partial_values(content: str | None, state: dict | None) -> dict:
    """The columns a not-completed turn can still contribute: the partial
    text (never an empty string over flushed text) and any payload/token data
    gathered so far - without nulling anything out."""
    values: dict = {}
    if content is not None and content.strip():
        values["content"] = content
    if state:
        values.update({k: v for k, v in _state_to_message_columns(state).items() if v is not None})
    return values


STOPPED_BY_USER = "stopped_by_user"


def request_stop_message(db: Session, *, message_id: str) -> bool:
    """
    The user pressed Stop: closes an open AI row as failed/stopped_by_user.
    Returns True only if THIS call closed it (False: it had already
    completed, failed or been stopped - the stop endpoint is idempotent).

    This is also the cross-worker signal: the producer's progress flush is
    conditional on the row being open, so once this commits the next flush
    touches 0 rows and the producer cancels itself (see chat_runner), whichever
    worker it runs on.
    """
    result = db.execute(
        update(Message)
        .where(Message.id == message_id, _OPEN_MESSAGE)
        .values(status="failed", error_code=STOPPED_BY_USER, updated_at=func.now())
    )
    db.commit()
    return bool(result.rowcount)


def save_stopped_message(
    db: Session, *, message_id: str, content: str | None, state: dict | None = None
) -> bool:
    """
    After a stop, the producer writes what it had: the latest partial text
    (the row only has what the last ~1s flush saw) plus payload/tokens. Only
    touches a row that is exactly failed/stopped_by_user, and leaves its
    status/error_code alone.
    """
    values = _partial_values(content, state)
    if not values:
        return False
    result = db.execute(
        update(Message)
        .where(Message.id == message_id, Message.status == "failed", Message.error_code == STOPPED_BY_USER)
        .values(**values)
    )
    db.commit()
    return bool(result.rowcount)


def get_message_state(db: Session, *, message_id: str) -> tuple[str, str | None] | None:
    """(status, error_code) of a message, or None if it no longer exists."""
    row = db.query(Message.status, Message.error_code).filter(Message.id == message_id).first()
    return (row[0], row[1]) if row else None


def reap_stale_generating(
    db: Session,
    *,
    conversation_id: str | None = None,
    message_id: str | None = None,
    stale_after_s: int = 120,
) -> int:
    """
    Lazily fails 'generating' rows whose producer evidently died (process
    restart, hard kill) - no scheduler exists, so this runs from the read
    paths. Staleness is judged in SQL against the DB clock so it can't drift
    from the NOW()-stamped updated_at. Returns the number of rows reaped.
    """
    stale = text(
        "COALESCE(messages.updated_at, messages.created_at) < (NOW() - INTERVAL :stale_s SECOND)"
    ).bindparams(stale_s=int(stale_after_s))
    query = db.query(Message.id).filter(Message.status == "generating", stale)
    if conversation_id is not None:
        query = query.filter(Message.conversation_id == str(conversation_id))
    if message_id is not None:
        query = query.filter(Message.id == message_id)
    ids = [row[0] for row in query.all()]
    if not ids:
        return 0
    db.execute(
        update(Message)
        .where(Message.id.in_(ids), Message.status == "generating")
        .values(status="failed", error_code="generation_interrupted")
    )
    db.commit()
    return len(ids)

def update_message_chart_data(
    db: Session, *, message_id: str, chart_data: dict, sql_query: str | None = None, time_period: dict | None = None,
) -> Message | None:
    """
    Stores a refreshed `chart_data` on an answer (the latest rows and facts). The written text and the visual
    spec (`chart_config`) are untouched: a refresh changes the data, never what the answer says or means.
    An answer with a rolling period also stores the SQL it now ran and its moved period (`sql_query`, `time_period`).
    """
    message = db.query(Message).filter(Message.id == message_id).first()
    if message is None:
        return None
    message.chart_data = _clean_for_json(chart_data)
    if time_period is not None:
        message.time_period = _clean_for_json(time_period)
        if sql_query:
            message.sql_query = sql_query
    db.commit()
    db.refresh(message)
    return message


def generate_conversation_title(question: str) -> str:
    """
    Uses a quick LLM call to generate a title based on the first question.
    """
    try:
        prompt = ChatPromptTemplate.from_template(TITLE_GENERATION_PROMPT)
        llm = get_reasoning_llm(temperature=0)
        chain = prompt | llm | StrOutputParser()
        return chain.invoke({"question": question}).strip().strip('"')
    except Exception as e:
        # If title generation fails, fall back to a generic title
        print(f"Error generating conversation title: {e}")
        return "New Conversation"

# Pinned conversations first (MySQL has no NULLS LAST), most recently pinned first, then by activity.
_PINNED_FIRST = case((Conversation.pinned_at.is_(None), 1), else_=0)


def _conversation_filter(user_id: str, search: str | None):
    """The user's own conversations, optionally those whose title contains `search` (case-insensitive, literal)."""
    conditions = [Conversation.user_id == user_id]
    if search and search.strip():
        escaped = search.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        conditions.append(Conversation.title.ilike(f"%{escaped}%", escape="\\"))
    return and_(*conditions)


def get_conversations_by_user(
    db: Session, *, user_id: str, skip: int = 0, limit: int = 100, search: str | None = None,
) -> list[Conversation]:
    """
    Fetches a paginated list of conversations for a specific user: pinned first, then the most recently active.
    """
    return (
        db.query(Conversation)
        .filter(_conversation_filter(user_id, search))
        .order_by(_PINNED_FIRST, Conversation.pinned_at.desc(), Conversation.updated_at.desc())
        .offset(skip).limit(limit).all()
    )

def get_conversations_count_by_user(db: Session, *, user_id: str, search: str | None = None) -> int:
    """
    Gets the total number of conversations for a user (those matching `search`, when one is given).
    """
    return db.query(Conversation).filter(_conversation_filter(user_id, search)).count()

def set_conversation_pinned(db: Session, *, conversation_id: str, user_id: str, pinned: bool) -> Conversation | None:
    """
    Pins or unpins one of the user's conversations; None when it is not theirs. updated_at is kept as it was:
    pinning is not activity, and the other chats would otherwise be reordered by it.
    """
    conversation = db.query(Conversation).filter(
        Conversation.id == conversation_id, Conversation.user_id == user_id
    ).first()
    if conversation is None:
        return None
    db.execute(
        update(Conversation)
        .where(Conversation.id == conversation_id)
        .values(pinned_at=datetime.now(timezone.utc) if pinned else None, updated_at=Conversation.updated_at)
    )
    db.commit()
    db.refresh(conversation)
    return conversation

def get_all_conversation_messages(
    db: Session, *, conversation_id: str, only_complete: bool = False
) -> list[Message]:
    """
    Retrieves all messages from a conversation, ordered chronologically.

    only_complete=True drops AI rows that are still generating or failed -
    for public/shared views and exports, which must never expose in-flight or
    partial content.
    """
    query = db.query(Message.id).filter(Message.conversation_id == conversation_id)
    if only_complete:
        query = query.filter(Message.status == "complete")
    ids = [row[0] for row in query.order_by(Message.created_at.asc(), MESSAGE_ROLE_RANK.asc()).all()]
    return messages_in_order(db, ids)


def get_previous_message(
    db: Session, *, conversation_id: str, before, role: str | None = None
) -> Message | None:
    """The latest message of the conversation created before `before` (optionally only of one role)."""
    query = db.query(Message.id).filter(Message.conversation_id == conversation_id, Message.created_at < before)
    if role is not None:
        query = query.filter(Message.role == role)
    row = query.order_by(Message.created_at.desc(), MESSAGE_ROLE_RANK.desc()).first()
    return db.get(Message, row[0]) if row else None

def delete_conversation(db: Session, *, conversation_id: str, user_id: str) -> bool:
    """
    Deletes a conversation and its messages if it belongs to the user.
    Returns True on successful deletion, False otherwise.
    """
    db_conversation = db.query(Conversation).filter(Conversation.id == conversation_id, Conversation.user_id == user_id).first()
    if db_conversation:
        db.delete(db_conversation)
        db.commit()
        return True
    return False


def get_last_why_message(db: Session, conversation_id: str):
    # status == "complete": a stopped or failed investigation must never be
    # mistaken for a pending reframe question.
    row = (
        db.query(Message.id)
        .filter(
            Message.conversation_id == conversation_id,
            Message.role == "ai",
            Message.status == "complete",
            Message.why_stage.isnot(None),
        )
        .order_by(Message.created_at.desc(), MESSAGE_ROLE_RANK.desc())
        .first()
    )
    return db.get(Message, row[0]) if row else None
