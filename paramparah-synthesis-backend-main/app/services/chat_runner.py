# app/services/chat_runner.py
"""
Runs a chat turn DETACHED from the HTTP connection.

Why: the pipeline used to run inside the response generator, so a dropped
client connection cancelled it mid-flight (nothing was ever saved - the user
came back to an empty answer) and any exception tore the stream down with no
error information. Now:

    endpoint --prepare_turn--> TurnContext --start_generation--> GenerationJob
                                                   |
        producer task (_run_job)  <-- independent asyncio task: NOT cancelled
          runs ChatService.run_turn,                when the client goes away
          pushes SSE chunks into job.queue,
          flusher persists progress to MySQL every ~1s,
          finally finalizes (status='complete') or fails (status='failed'),
          emits `error`? then `end` exactly once
                                                   |
        sse_stream(job)  <-- the response body: a pure consumer of job.queue,
                              with `: ping` heartbeats during silence

A client disconnect cancels ONLY sse_stream. The producer keeps going, saves
the finished answer, and the UI recovers it by polling
GET /api/v1/chat/messages/{id}. All state that matters lives in MySQL, so
this works across workers/instances (there is no in-process state a second
worker would need). Per-process pieces (task registry, caps) are protective
only.

Persistence goes through short-lived per-operation sessions
(SessionLocal() in a worker thread): the request's session is already closed
when streaming starts, and a producer-lifetime session would pin a pool
connection for the whole generation.
"""
import asyncio
import logging
import threading
from typing import AsyncIterator

from app import crud
from app.core.config import settings
from app.db.session import SessionLocal
from app.services.chat_service import ChatService, TurnContext, TurnResult
from app.utils.chat_errors import GenerationTimeout, classify, public_error
from app.utils.sse import SSE_PING, format_sse

log = logging.getLogger(__name__)

_DONE = object()
_FINALIZE_ATTEMPTS = 3


class TooManyActiveGenerations(Exception):
    """Per-user or global cap on detached generations reached."""


class ServiceShuttingDown(Exception):
    """The process is shutting down and not accepting new turns."""


# --------------------------------------------------------------------------
# Per-process registry. Protective only: strong refs (asyncio keeps only weak
# refs to tasks) and caps so detached generations can't pile up.
# --------------------------------------------------------------------------
_TASKS: set[asyncio.Task] = set()
# message_id -> job, for THIS process only: lets a Stop request that lands on
# the same worker cancel instantly. A Stop that lands on another worker still
# works - it goes through the DB row (see _flush_loop / request_stop_message).
_JOBS: dict[str, "GenerationJob"] = {}
_ACTIVE_BY_USER: dict[str, int] = {}
_ACTIVE_TOTAL = 0
_shutting_down = False


def reserve_slot(user_id: str) -> None:
    """
    Claims a generation slot or raises. Call BEFORE creating any rows;
    start_generation takes ownership of the slot, so the caller must
    release_slot() itself only if it never gets as far as start_generation.
    """
    global _ACTIVE_TOTAL
    if _shutting_down:
        raise ServiceShuttingDown()
    if (
        _ACTIVE_TOTAL >= settings.CHAT_MAX_ACTIVE_GLOBAL
        or _ACTIVE_BY_USER.get(user_id, 0) >= settings.CHAT_MAX_ACTIVE_PER_USER
    ):
        raise TooManyActiveGenerations()
    _ACTIVE_TOTAL += 1
    _ACTIVE_BY_USER[user_id] = _ACTIVE_BY_USER.get(user_id, 0) + 1


def release_slot(user_id: str) -> None:
    global _ACTIVE_TOTAL
    _ACTIVE_TOTAL = max(0, _ACTIVE_TOTAL - 1)
    remaining = _ACTIVE_BY_USER.get(user_id, 0) - 1
    if remaining > 0:
        _ACTIVE_BY_USER[user_id] = remaining
    else:
        _ACTIVE_BY_USER.pop(user_id, None)


async def shutdown(grace_s: float | None = None) -> None:
    """
    App shutdown: stop accepting turns, give in-flight producers a grace
    period to finish, then cancel the rest (their CancelledError branch marks
    the rows failed/generation_interrupted).
    """
    global _shutting_down
    _shutting_down = True
    grace = settings.CHAT_SHUTDOWN_GRACE_S if grace_s is None else grace_s
    tasks = list(_TASKS)
    if not tasks:
        return
    log.info("chat_runner.shutdown: waiting up to %.0fs for %d generation(s)", grace, len(tasks))
    _, pending = await asyncio.wait(tasks, timeout=grace)
    for task in pending:
        task.cancel()
    if pending:
        await asyncio.gather(*pending, return_exceptions=True)


# --------------------------------------------------------------------------
# Database helpers - per-operation sessions, off the event loop
# --------------------------------------------------------------------------

def _db_call(fn, **kwargs):
    with SessionLocal() as db:
        try:
            return fn(db, **kwargs)
        except Exception:
            db.rollback()
            raise


async def _adb(fn, **kwargs):
    return await asyncio.to_thread(_db_call, fn, **kwargs)


# --------------------------------------------------------------------------
# Job
# --------------------------------------------------------------------------

class GenerationJob:
    def __init__(self, ctx: TurnContext):
        self.ctx = ctx
        self.queue: asyncio.Queue = asyncio.Queue()
        self.consumer_alive = True
        self.result = TurnResult()
        self.finished = False
        self.task: asyncio.Task | None = None
        # Set when the user pressed Stop (or the row was closed under us), so
        # the cancellation is recorded as a stop, not as a shutdown interrupt.
        self.stop_requested = False
        # Jobs are created on the event loop (start_generation). Remembered so
        # a thread - the sync stop endpoint runs in the threadpool - can hand
        # work back to it: asyncio.Task.cancel() is NOT thread-safe.
        self.loop = asyncio.get_running_loop()
        # Progress flushes run in worker threads, and cancelling the flusher task
        # does not stop a thread that is already mid-UPDATE. close_flushes() waits
        # for that thread and then bars any later one, so no late progress write
        # can land after the terminal write (it could otherwise revive a row the
        # producer just marked interrupted - update_message_progress reopens those).
        self._flush_lock = threading.Lock()
        self._flushes_closed = False

    def flush_progress(self, **kwargs):
        """Runs in a worker thread. None = skipped because flushing is closed."""
        with self._flush_lock:
            if self._flushes_closed:
                return None
            return _db_call(crud.crud_conversation.update_message_progress, **kwargs)

    def close_flushes(self) -> None:
        """Blocks only for the duration of an in-flight flush UPDATE (milliseconds)."""
        with self._flush_lock:
            self._flushes_closed = True

    def emit(self, chunk: str) -> None:
        """Never blocks the producer; a no-op once the client is gone."""
        if self.consumer_alive:
            self.queue.put_nowait(chunk)

    def emit_end_once(self) -> None:
        if not self.finished:
            self.finished = True
            self.emit(format_sse("end", {"v": {}}))


def start_generation(ctx: TurnContext, service: ChatService | None = None) -> GenerationJob:
    """
    Spawns the detached producer and returns the job whose queue the response
    stream consumes. Takes ownership of the slot reserved via reserve_slot.
    The first bytes (`meta`, first `status`) are queued before the task even
    starts, so the client sees activity immediately.
    """
    job = GenerationJob(ctx)
    job.emit(format_sse("meta", {"v": {
        "conversation_id": ctx.conversation_id,
        "message_id": ctx.ai_message_id,
        "human_message_id": ctx.human_message_id,
        "is_new_conversation": ctx.is_new_conversation,
    }}))
    job.emit(format_sse("status", {"v": "Analysing your question..."}))

    # asyncio.create_task, not anyio's task group: the response's cancel scope
    # must not be able to cancel the producer.
    task = asyncio.create_task(_run_job(job, service or ChatService(db=None, user=ctx.user)))
    job.task = task
    _JOBS[ctx.ai_message_id] = job
    _TASKS.add(task)
    task.add_done_callback(_on_task_done)
    return job


def _cancel_for_stop(job: GenerationJob) -> None:
    job.stop_requested = True
    if job.task is not None and not job.task.done():
        job.task.cancel()


def stop_generation(message_id: str) -> bool:
    """
    Cancels the running job for `message_id` if it lives in THIS process.
    Call it after request_stop_message has closed the row. Safe to call from
    any thread (the cancel is handed to the job's event loop). Returns whether
    a local job was found - False is normal (finished already, or another
    worker owns it; that one notices via the DB row within a flush interval).
    """
    job = _JOBS.get(message_id)
    if job is None or job.task is None or job.task.done():
        return False
    try:
        job.loop.call_soon_threadsafe(_cancel_for_stop, job)
    except RuntimeError:  # loop already closed (shutting down) - nothing to cancel
        return False
    return True


def _on_task_done(task: asyncio.Task) -> None:
    _TASKS.discard(task)
    if not task.cancelled() and task.exception() is not None:
        log.error("chat producer task died unexpectedly: %r", task.exception())


# --------------------------------------------------------------------------
# Consumer (the response body)
# --------------------------------------------------------------------------

async def sse_stream(job: GenerationJob) -> AsyncIterator[str]:
    """
    Yields the job's SSE chunks, plus a `: ping` comment after every
    CHAT_HEARTBEAT_S of silence. Closing/cancelling this (client disconnect)
    only flips job.consumer_alive - the producer carries on.

    One persistent get_task + asyncio.wait (not wait_for(queue.get())): a
    timed-out wait_for cancels the get, which can swallow an item that
    arrived at the same instant.
    """
    get_task: asyncio.Future | None = None
    try:
        while True:
            if get_task is None:
                get_task = asyncio.ensure_future(job.queue.get())
            done, _ = await asyncio.wait({get_task}, timeout=settings.CHAT_HEARTBEAT_S)
            if not done:
                # Safety net: producer gone without its sentinel.
                if job.task is not None and job.task.done() and job.queue.empty():
                    break
                yield SSE_PING
                continue
            item = get_task.result()
            get_task = None
            if item is _DONE:
                break
            yield item
    finally:
        job.consumer_alive = False
        if get_task is not None and not get_task.done():
            get_task.cancel()


# --------------------------------------------------------------------------
# Producer
# --------------------------------------------------------------------------

async def _flush_loop(job: GenerationJob) -> None:
    """
    Persists progress so a poller (or a reload) sees the text so far, and so
    an alive producer keeps updated_at fresh - the lazy reaper treats
    'generating' rows with no progress for CHAT_STALE_AFTER_S as dead.
    Never dies: persistence trouble here must not affect the stream.

    It is also how a Stop is noticed on ANY worker: the progress update only
    applies while the row is open, so once the stop endpoint has closed it
    (request_stop_message) the update touches 0 rows and this cancels the
    producer. Latency: ~CHAT_FLUSH_INTERVAL_S while text streams, up to
    CHAT_TOUCH_INTERVAL_S during a silent stage - a Stop landing on the same
    worker cancels instantly via stop_generation instead.
    """
    loop = asyncio.get_running_loop()
    message_id = job.ctx.ai_message_id
    last_flushed = ""
    last_write = loop.time()
    while True:
        await asyncio.sleep(settings.CHAT_FLUSH_INTERVAL_S)
        content = job.result.content
        try:
            touched = None
            if content != last_flushed:
                touched = await asyncio.to_thread(job.flush_progress, message_id=message_id, content=content)
                last_flushed = content
                last_write = loop.time()
            elif loop.time() - last_write >= settings.CHAT_TOUCH_INTERVAL_S:
                touched = await asyncio.to_thread(job.flush_progress, message_id=message_id)
                last_write = loop.time()
            if touched == 0:
                # Row no longer open: stopped by the user (or the conversation
                # was deleted). Nothing left to write to - stop generating.
                log.info("message %s was closed under its producer - cancelling generation", message_id)
                _cancel_for_stop(job)
                return
        except Exception as e:
            log.warning("progress flush failed for message %s: %s", message_id, e)


async def _generate_title(ctx: TurnContext) -> None:
    """Real title for a new conversation, concurrent with the graph. Failure
    leaves the provisional title in place (same as the old fallback)."""
    title = await asyncio.to_thread(crud.crud_conversation.generate_conversation_title, ctx.question)
    if title and title != "New Conversation":
        await _adb(crud.crud_conversation.update_conversation_title,
                   conversation_id=ctx.conversation_id, title=title)


async def _await_title(task: asyncio.Task | None) -> None:
    if task is None:
        return
    try:
        await asyncio.wait_for(task, timeout=20)
    except BaseException as e:  # noqa: BLE001 - incl. timeout; never block the turn on a title
        if isinstance(e, asyncio.CancelledError):
            raise
        log.warning("conversation title not set: %r", e)


def _error_event(job: GenerationJob, code: str) -> str:
    err = public_error(code)
    return format_sse("error", {"v": {
        "code": err.code,
        "message": err.message,
        "retryable": err.retryable,
        "message_id": job.ctx.ai_message_id,
        "conversation_id": job.ctx.conversation_id,
        "partial": bool(job.result.content.strip()),
    }})


def _state_with_tokens(job: GenerationJob) -> dict:
    """final_state plus the estimated streamed-text tokens - what
    finalize_ai_message computes on success, kept consistent for failures."""
    state = dict(job.result.final_state or {})
    output = (state.get("output_tokens") or 0) + job.result.streaming_output_tokens
    state["output_tokens"] = output
    state["total_tokens"] = (state.get("input_tokens") or 0) + output
    return state


async def _finalize(job: GenerationJob) -> bool:
    ctx = job.ctx
    for attempt in range(1, _FINALIZE_ATTEMPTS + 1):
        try:
            ok = await _adb(
                crud.crud_conversation.finalize_ai_message,
                message_id=ctx.ai_message_id,
                conversation_id=ctx.conversation_id,
                content=job.result.content,
                state=job.result.final_state,
                streaming_output_tokens=job.result.streaming_output_tokens,
            )
            if not ok:
                log.error("finalize touched no row for message %s (already finished or deleted)", ctx.ai_message_id)
            return ok
        except Exception as e:
            log.error("finalize attempt %d/%d failed for message %s: %s",
                      attempt, _FINALIZE_ATTEMPTS, ctx.ai_message_id, e, exc_info=True)
            if attempt < _FINALIZE_ATTEMPTS:
                await asyncio.sleep(0.5 * attempt)
    return False


async def _persist_failure(job: GenerationJob, code: str) -> None:
    """Fails the row, keeping the partial text and whatever payload exists.
    If the payload itself can't be written (e.g. unserialisable), retries
    with the text only - the partial answer matters more than the extras."""
    ctx = job.ctx
    try:
        await _adb(crud.crud_conversation.mark_message_failed,
                   message_id=ctx.ai_message_id, error_code=code,
                   content=job.result.content, state=_state_with_tokens(job))
        return
    except Exception as e:
        log.error("mark_message_failed (with payload) failed for %s: %s", ctx.ai_message_id, e, exc_info=True)
    try:
        await _adb(crud.crud_conversation.mark_message_failed,
                   message_id=ctx.ai_message_id, error_code=code, content=job.result.content)
    except Exception as e:
        log.error("mark_message_failed (text only) failed for %s: %s - row will be reaped",
                  ctx.ai_message_id, e, exc_info=True)


def _persist_stopped_sync(job: GenerationJob) -> None:
    """Stop path (cancellation): the stop endpoint already closed the row as
    failed/stopped_by_user from the last ~1s flush; add what the producer had
    since - the latest partial text and the tokens spent. Sync for the same
    reason as _persist_interrupted_sync. A no-op if the row is gone."""
    try:
        with SessionLocal() as db:
            crud.crud_conversation.save_stopped_message(
                db, message_id=job.ctx.ai_message_id,
                content=job.result.content, state=_state_with_tokens(job),
            )
    except Exception as e:
        log.error("could not save partial text of stopped message %s: %s", job.ctx.ai_message_id, e)


async def _failure_code_after_failed_finalize(job: GenerationJob) -> str:
    """finalize touched no row. Usually that means the user pressed Stop in the
    instant between the last token and the save - say so, instead of
    reporting an internal error for a turn the user ended on purpose."""
    try:
        state = await _adb(crud.crud_conversation.get_message_state, message_id=job.ctx.ai_message_id)
    except Exception:
        state = None
    return crud.crud_conversation.STOPPED_BY_USER if state == ("failed", crud.crud_conversation.STOPPED_BY_USER) else "internal_error"


def _persist_interrupted_sync(job: GenerationJob) -> None:
    """Cancellation path: synchronous on purpose - the loop may be shutting
    down, and another await here could itself be cancelled."""
    try:
        with SessionLocal() as db:
            crud.crud_conversation.mark_message_failed(
                db, message_id=job.ctx.ai_message_id,
                error_code="generation_interrupted", content=job.result.content,
            )
    except Exception as e:
        log.error("could not mark message %s interrupted: %s", job.ctx.ai_message_id, e)


async def _drive(job: GenerationJob, service: ChatService) -> None:
    async for chunk in service.run_turn(job.ctx, job.result):
        job.emit(chunk)


async def _run_job(job: GenerationJob, service: ChatService) -> None:
    ctx = job.ctx
    loop = asyncio.get_running_loop()
    flusher = asyncio.create_task(_flush_loop(job))
    title_task = asyncio.create_task(_generate_title(ctx)) if ctx.is_new_conversation else None
    failure_code: str | None = None

    try:
        started = loop.time()
        try:
            await asyncio.wait_for(_drive(job, service), timeout=settings.CHAT_GENERATION_TIMEOUT_S)
        except asyncio.TimeoutError as e:
            # Our own deadline vs a TimeoutError raised from inside the pipeline.
            if loop.time() - started >= settings.CHAT_GENERATION_TIMEOUT_S - 1:
                raise GenerationTimeout("turn exceeded its time budget") from e
            raise

        # ---- success: stop the flusher first, so it can't race the finalize ----
        flusher.cancel()
        job.close_flushes()
        await _await_title(title_task)
        job.emit(format_sse("conversation_id", {"v": ctx.conversation_id}))
        if await _finalize(job):
            job.emit(format_sse("message_id", {"v": ctx.ai_message_id}))
        else:
            failure_code = await _failure_code_after_failed_finalize(job)

    except asyncio.CancelledError:
        flusher.cancel()
        job.close_flushes()
        if job.stop_requested:
            # The user pressed Stop. Keep their partial text, report it as a
            # (neutral) stopped turn to any still-attached client.
            log.info("generation for message %s stopped by user", ctx.ai_message_id)
            _persist_stopped_sync(job)
            job.emit(_error_event(job, crud.crud_conversation.STOPPED_BY_USER))
        else:
            # Process shutdown / other cancel. Tell any still-attached client,
            # fail the row, and let the cancellation propagate.
            log.warning("generation for message %s cancelled", ctx.ai_message_id)
            _persist_interrupted_sync(job)
            job.emit(_error_event(job, "generation_interrupted"))
        raise

    except Exception as exc:
        failure_code = classify(exc)
        log.error("generation failed for message %s (conversation %s) -> %s: %r",
                  ctx.ai_message_id, ctx.conversation_id, failure_code, exc, exc_info=True)

    finally:
        try:
            flusher.cancel()
            job.close_flushes()
            if failure_code is not None:
                await _await_title(title_task)
                if failure_code == crud.crud_conversation.STOPPED_BY_USER:
                    # row is already closed by the stop; just add the latest text
                    await asyncio.to_thread(_persist_stopped_sync, job)
                else:
                    await _persist_failure(job, failure_code)
                job.emit(_error_event(job, failure_code))
        finally:
            # Always runs, even if the awaits above are themselves cancelled:
            # the client must get its terminal `end`, the consumer its
            # sentinel, and the slot must be released.
            if title_task is not None and not title_task.done():
                title_task.cancel()
            _JOBS.pop(ctx.ai_message_id, None)
            job.emit_end_once()
            job.queue.put_nowait(_DONE)
            release_slot(ctx.user.id)
