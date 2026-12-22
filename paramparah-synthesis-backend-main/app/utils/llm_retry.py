# app/utils/llm_retry.py
"""
App-level retry for transient LLM / upstream failures.

The LLM SDK clients already retry (max_retries on each client in
app.utils.llm_factory), but only around the HTTP request itself. These
helpers add a second layer at the call-site level, with a status callback so
the user sees "retrying..." instead of silence.

Rules that keep this safe:
  - Only TRANSIENT errors are retried (rate limit, 5xx, timeouts, connection
    failures — see app.utils.chat_errors.classify). Never 4xx, content-filter,
    context-length, or unknown exceptions (retrying a bug just repeats it).
  - CancelledError is a BaseException, not an Exception, so it is never
    retried or swallowed.
  - When a call site exhausts its retries, the exception is tagged
    `_retries_exhausted` so an outer layer (e.g. the whole-graph retry) does
    not retry the same failure again and multiply the attempts.
  - A streaming call may only be retried BEFORE its first chunk reaches the
    caller (astream_text): once text has been sent, a retry would duplicate it.
"""
import asyncio
import logging
import random
from typing import AsyncIterator, Awaitable, Callable

from tenacity import (
    AsyncRetrying,
    Retrying,
    retry_if_exception,
    stop_after_attempt,
    wait_exponential_jitter,
)

from app.utils.chat_errors import classify

log = logging.getLogger(__name__)

_TRANSIENT_CODES = frozenset({"llm_rate_limited", "llm_unavailable", "llm_timeout"})

# on_retry(attempt_number_that_just_failed, exception) -> awaitable | None
RetryCallback = Callable[[int, BaseException], Awaitable[None] | None]


def is_transient(exc: BaseException) -> bool:
    if not isinstance(exc, Exception):
        return False
    if getattr(exc, "_retries_exhausted", False):
        return False
    return classify(exc) in _TRANSIENT_CODES


def _mark_exhausted(exc: BaseException) -> None:
    if is_transient(exc):
        try:
            exc._retries_exhausted = True  # type: ignore[attr-defined]
        except Exception:
            pass  # exotic exception type that refuses attributes — harmless


def _wait():
    return wait_exponential_jitter(initial=1, max=8)


async def aretry(
    fn: Callable[[], Awaitable],
    *,
    max_attempts: int = 2,
    on_retry: RetryCallback | None = None,
):
    """Awaits fn() up to max_attempts times, retrying transient errors only."""

    async def before_sleep(state):
        exc = state.outcome.exception()
        log.warning("Transient failure (attempt %d/%d), retrying: %r", state.attempt_number, max_attempts, exc)
        if on_retry is not None:
            result = on_retry(state.attempt_number, exc)
            if asyncio.iscoroutine(result):
                await result

    try:
        return await AsyncRetrying(
            stop=stop_after_attempt(max_attempts),
            wait=_wait(),
            retry=retry_if_exception(is_transient),
            before_sleep=before_sleep,
            reraise=True,
        )(fn)
    except Exception as exc:
        _mark_exhausted(exc)
        raise


def retry_sync(fn: Callable[[], object], *, max_attempts: int = 2):
    """Sync twin of aretry, for sync nodes (LangGraph runs them in a worker thread)."""

    def before_sleep(state):
        log.warning(
            "Transient failure (attempt %d/%d), retrying: %r",
            state.attempt_number, max_attempts, state.outcome.exception(),
        )

    try:
        return Retrying(
            stop=stop_after_attempt(max_attempts),
            wait=_wait(),
            retry=retry_if_exception(is_transient),
            before_sleep=before_sleep,
            reraise=True,
        )(fn)
    except Exception as exc:
        _mark_exhausted(exc)
        raise


async def astream_text(
    chain,
    inputs: dict,
    *,
    max_attempts: int = 2,
    on_retry: RetryCallback | None = None,
) -> AsyncIterator[str]:
    """
    Streams non-empty text chunks from `chain.astream(inputs)`.

    Retries a transient failure only while NOTHING has been yielded yet —
    empty chunks don't count as output. After the first real chunk, errors
    propagate unchanged: the caller keeps the partial text and surfaces the
    failure (a retry here would send the user duplicated text).
    """
    attempt = 0
    while True:
        attempt += 1
        stream = chain.astream(inputs)
        emitted = False
        try:
            async for chunk in stream:
                if chunk:
                    emitted = True
                    yield chunk
            return
        except Exception as exc:
            if emitted or attempt >= max_attempts or not is_transient(exc):
                if not emitted:
                    _mark_exhausted(exc)
                raise
            log.warning("Transient failure before first chunk (attempt %d/%d), retrying: %r",
                        attempt, max_attempts, exc)
            if on_retry is not None:
                result = on_retry(attempt, exc)
                if asyncio.iscoroutine(result):
                    await result
            await asyncio.sleep(min(8.0, 2.0 ** attempt) * random.uniform(0.5, 1.0))
        finally:
            aclose = getattr(stream, "aclose", None)
            if aclose is not None:
                try:
                    await aclose()
                except Exception:
                    pass
