# app/api/endpoints/chat.py
import json
import logging
from datetime import datetime
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.api import deps
from app import schemas, models
from app.core.config import settings
from app.crud import crud_conversation
from app.graph.nodes import chart_generator
from app.services import chat_runner, period_service
from app.services.period_service import PeriodServiceError
from app.services.chat_service import ChatService
from app.services.legacy.refresh import refresh_chart_data
from app.services.visual.render import render_export, render_table_page, render_visual
from app.services.visual.spec import load_spec
from app.utils.chat_errors import message_error_info
from app.utils.datetime_utils import calendar_now, get_current_financial_year
from app.utils.export_utils import generate_csv_stream


log = logging.getLogger(__name__)

router = APIRouter()

@router.post("/stream")
async def run_stream_chat(
    request: schemas.ChatRequest,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
) -> StreamingResponse:
    """
    Starts a chat turn and streams it as SSE.

    Everything that can fail with a meaningful HTTP status happens BEFORE the
    stream opens (empty question 400, unknown conversation 404, too many
    concurrent generations 429, shutting down / database down 503): once a
    StreamingResponse has started, the status line is already sent and any
    later failure can only be reported in-band, as an `error` event.

    Generation then runs in a detached task (app.services.chat_runner) that
    survives the client disconnecting; this response is only its consumer.
    See that module for the full event contract.
    """
    # 1. Basic Request Validation
    if not request.question or not request.question.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Question cannot be empty"
        )

    # 2. Claim a generation slot (released by the producer, or below on failure)
    user_id = str(current_user.id)
    try:
        chat_runner.reserve_slot(user_id)
    except chat_runner.ServiceShuttingDown:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The service is restarting. Please retry in a few seconds.",
            headers={"Retry-After": "5"},
        )
    except chat_runner.TooManyActiveGenerations:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many answers are being generated for your account right now. Please wait for one to finish.",
            headers={"Retry-After": "5"},
        )

    # 3. Prepare the turn (sync DB work, off the event loop) and start it
    try:
        ctx = await run_in_threadpool(ChatService(db=db, user=current_user).prepare_turn, request)
        job = chat_runner.start_generation(ctx)
    except BaseException:
        chat_runner.release_slot(user_id)
        raise

    return StreamingResponse(
        chat_runner.sse_stream(job),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "X-Conversation-ID": ctx.conversation_id,
            "X-Message-ID": ctx.ai_message_id,
            "X-Human-Message-ID": ctx.human_message_id,
        },
    )


@router.get("/messages/{message_id}", response_model=schemas.MessageStatusResponse)
def get_message_status(
    message_id: str,
    response: Response,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Current state of one message - the recovery endpoint for the chat stream.

    After a dropped connection (or a reload mid-generation) the UI polls this
    with the `message_id` from the stream's `meta` event until `status` is
    `complete` or `failed`. `content` grows while `generating`; the payload
    (`chart_data`, `response_source`, `why_*`, ...) arrives with `complete` (a
    failed row keeps whatever existed when it failed).
    """
    message = crud_conversation.get_message(db=db, message_id=message_id, user_id=current_user.id)
    if not message:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found or access denied.")

    if message.status == "generating":
        # Lazy reaper: a row whose producer died (restart/kill) stops making
        # progress; fail it here so the poller isn't left waiting forever.
        try:
            crud_conversation.reap_stale_generating(
                db, message_id=message_id, stale_after_s=settings.CHAT_STALE_AFTER_S
            )
            db.refresh(message)
        except SQLAlchemyError as e:
            log.warning("reap_stale_generating failed (non-fatal): %s", e)
            db.rollback()

    response.headers["Cache-Control"] = "no-store"
    return _message_status_response(message)


def _message_status_response(message: models.Message) -> schemas.MessageStatusResponse:
    info = schemas.MessageStatusResponse.model_validate(message)
    error = message_error_info(message)
    info.error = schemas.MessageError(**error) if error else None
    return info


@router.post("/messages/{message_id}/stop", response_model=schemas.MessageStatusResponse)
def stop_message(
    message_id: str,
    response: Response,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Stop generating an AI message (the UI's Stop button).

    Closing the browser's fetch is NOT enough: after a disconnect the server
    deliberately keeps generating so a dropped connection never loses the
    answer. This is the explicit "I don't want it" signal.

    The row is closed as `failed` with `error_code="stopped_by_user"` and keeps
    the text generated so far; generation is then cancelled - instantly if it
    runs in this process, otherwise within about a second (the producer's
    progress flush notices the closed row). Idempotent: a message that already
    completed, failed or was stopped is returned unchanged, so a stop that
    races the final token simply yields the finished answer.

    Returns the same shape as GET /messages/{id}.
    """
    message = crud_conversation.get_message(db=db, message_id=message_id, user_id=current_user.id)
    if not message:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found or access denied.")
    if message.role != "ai":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only an AI message can be stopped.")

    # Close the row FIRST (this is what a producer on another worker notices),
    # then cancel locally if the producer lives here.
    if crud_conversation.request_stop_message(db, message_id=message_id):
        chat_runner.stop_generation(message_id)
    db.refresh(message)

    response.headers["Cache-Control"] = "no-store"
    return _message_status_response(message)


@router.get("/paginate/{message_id}")
async def paginate_chat(
    message_id: str,
    page: int = 1,
    limit: int = 50,
    search: str | None = None,
    sort_by: str | None = None,
    sort_dir: str = "asc",
    column_filters: str | None = None,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Get a specific chart saved by the current user.
    Uses the centralized chart_generator node to handle pagination,
    search, sort, per-column filtering, transformation, and table schema
    generation - against the FULL result set (re-executes message.sql_query
    with a real OFFSET/FETCH and an optional WHERE / ORDER BY rewrite), not
    just the rows already loaded client-side.

    `search` is a global search across every string-typed column.
    `column_filters` is a per-column filter for the individual "Filter
    <Column>..." boxes, passed as a JSON object string, e.g.
    '{"Region": "West", "Campaign": "Diwali"}' - each value is matched the
    same way as `search` (case-insensitive substring), scoped to that one
    column. Both are restricted server-side to string-typed columns; a
    column that is not one is silently ignored, never an error. `sort_by`
    is not restricted to string columns: sorting numbers and dates is normal.
    """
    if sort_dir not in ("asc", "desc"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="sort_dir must be 'asc' or 'desc'.",
        )

    parsed_column_filters: dict[str, str] | None = None
    if column_filters:
        try:
            parsed_column_filters = json.loads(column_filters)
            if not isinstance(parsed_column_filters, dict) or not all(
                isinstance(k, str) and isinstance(v, str) for k, v in parsed_column_filters.items()
            ):
                raise ValueError("column_filters must be a JSON object of {column: value} strings.")
        except (json.JSONDecodeError, ValueError) as e:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Invalid column_filters: {e}",
            )

    message = crud_conversation.get_message(
        db=db,
        message_id=message_id,
        user_id=current_user.id
    )

    if not message:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found or access denied."
        )

    if not message.sql_query:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This message has no SQL query to work with.",
        )

    spec = load_spec(message.chart_config)
    if spec is not None:
        # A visual-spec answer: one page of the table, straight from the spec (no chart pipeline, no LLM).
        try:
            return await render_table_page(
                spec, message.sql_query, page=page, page_size=limit, search=search,
                sort_by=sort_by, sort_dir=sort_dir, column_filters=parsed_column_filters,
            )
        except Exception as e:
            log.error("paginate (visual) failed for message %s: %s", message_id, e)
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"An error occurred while processing the table: {str(e)}",
            )

    initial_state = {
        "sql_query": message.sql_query,
        "chart_config": message.chart_config,
        "question": '',
        "page": page,
        "page_size": limit,
        "search": search,
        "sort_by": sort_by,
        "sort_dir": sort_dir,
        "column_filters": parsed_column_filters,
        "result": None,
        "pagination": None
    }

    try:
        node_output = await chart_generator(initial_state)

        generated_chart_data = node_output.get("chart_data")
        
        if not generated_chart_data:
            # Handle cases where SQL execution might fail or return empty
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to generate data for this chart."
            )

        return generated_chart_data

    except HTTPException as he:
        raise he
    except Exception as e:
        print(f"Error retrieving the answer's chart data: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An error occurred while processing the chart: {str(e)}"
        )
        
@router.get("/{message_id}/export")
async def export_chart_data(
    message_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Exports the FULL dataset of an answer as a CSV.
    """
    # 1. Fetch Chart
    message = crud_conversation.get_message(
        db=db,
        message_id=message_id,
        user_id=current_user.id
    )

    if not message:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Message not found or access denied."
        )

    if not message.sql_query:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This message has no SQL query to work with.",
        )

    spec = load_spec(message.chart_config)
    if spec is not None:
        try:
            table = await render_export(spec, message.sql_query)
            if not table["rows"]:
                raise HTTPException(status_code=400, detail="No data available to export")
            filename = f"{spec.title.replace(' ', '_')}_Export.csv"
            return StreamingResponse(
                generate_csv_stream(table["rows"], table["schema"]),
                media_type="text/csv",
                headers={"Content-Disposition": f"attachment; filename={filename}"},
            )
        except HTTPException:
            raise
        except Exception as e:
            log.error("export (visual) failed for message %s: %s", message_id, e)
            raise HTTPException(status_code=500, detail="Export failed")

    # 2. Setup State for "Export Mode"
    initial_state = {
        "sql_query": message.sql_query,
        "chart_config": message.chart_config,  # Reuse existing config
        "question": '',
        "export_mode": True,
        "result": None
    }

    try:
        node_output = await chart_generator(initial_state)

        chart_response = node_output.get("chart_data", {})
        data = chart_response.get("table_data", [])
        table_schema = chart_response.get("table_schema", [])

        if not data:
            raise HTTPException(status_code=400, detail="No data available to export")

        filename = f"{(message.chart_config or {}).get('title', 'Table').replace(' ', '_')}_Export.csv"
        
        return StreamingResponse(
            generate_csv_stream(data, table_schema),
            media_type="text/csv",
            headers={"Content-Disposition": f"attachment; filename={filename}"}
        )

    except Exception as e:
        print(f"Export failed: {e}")
        raise HTTPException(status_code=500, detail="Export failed")


@router.post("/{message_id}/refresh")
async def refresh_message_visual(
    message_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Re-runs the answer's query and returns (and stores) its fresh table and facts, with no LLM call.

    A visual-spec answer is recomputed from its stored spec. An answer stored in the older shape refreshes in
    place and keeps its old look. The written text and the spec are never changed. Only the owner can refresh:
    this writes the answer.
    """
    message = crud_conversation.get_message(db=db, message_id=message_id, user_id=current_user.id)
    if not message:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found or access denied.")
    if not message.sql_query or not message.chart_config:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This answer has no data to refresh.")

    now = calendar_now()
    # An answer with a rolling period runs for today (its dates move); any other answer runs what is stored.
    prepared = await period_service.prepare_for(message)
    try:
        spec = load_spec(message.chart_config)
        if spec is not None:
            chart_data = await render_visual(
                spec, prepared.sql, now=now, current_period=get_current_financial_year(), period=prepared.view,
            )
            period_service.carry_presentation(chart_data, message.chart_data)
        else:
            chart_data = await refresh_chart_data(
                sql_query=message.sql_query, chart_config=message.chart_config, stored_chart_data=message.chart_data,
            )
            if not chart_data:
                raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to refresh this answer.")
    except HTTPException:
        raise
    except Exception as e:
        log.error("refresh failed for message %s: %s", message_id, e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An error occurred while refreshing the answer: {str(e)}",
        )

    # Marks the numbers as re-run after the answer was written ("Data refreshed 14:32"). Readers of every stored
    # shape ignore keys they do not know.
    chart_data["refreshed_at"] = now.isoformat()
    crud_conversation.update_message_chart_data(
        db, message_id=message.id, chart_data=chart_data, sql_query=prepared.sql, time_period=prepared.time_period,
    )
    return {"message_id": message.id, "chart_data": chart_data, "refreshed_at": now.isoformat()}


@router.put("/{message_id}/period")
async def edit_message_period(
    message_id: str,
    body: schemas.PeriodEdit,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Changes the period an answer was run for and re-runs its query (no LLM call). The new answer is stored only if the
    query succeeds: a failure (502 `query_failed`) leaves the answer as it was. The written summary is not rewritten;
    `chart_data.time_period.summary_range` says what range it was written for. Same response as /refresh.
    """
    message = crud_conversation.get_message(db=db, message_id=message_id, user_id=current_user.id)
    if not message:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Message not found or access denied.")
    try:
        edited = await period_service.apply_edit(message, body.model_dump())
    except PeriodServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=error.detail)
    period_service.store(
        db, message, chart_data=edited.chart_data, sql=edited.sql, time_period=edited.time_period, chart_config=edited.chart_config,
    )
    return {"message_id": message.id, "chart_data": message.chart_data, "refreshed_at": edited.now.isoformat()}