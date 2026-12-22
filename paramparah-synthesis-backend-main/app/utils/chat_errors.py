# app/utils/chat_errors.py
"""
Error taxonomy for the chat stream (see app.services.chat_runner).

Every failure that reaches the client is reduced to one of a small, fixed set
of codes with a static, user-safe message. The real exception is only ever
logged server-side — never put str(exc) on the wire or in the database.

`classify` is duck-typed on purpose: the LLM stack raises provider-specific
exceptions (openai, anthropic, httpx) and importing each just to isinstance()
them would couple this module to every provider. Status codes and exception
class names are stable across all of them.
"""
import asyncio
from dataclasses import dataclass

import httpx


@dataclass(frozen=True)
class ChatError:
    code: str
    message: str
    retryable: bool


_ERRORS = {
    e.code: e
    for e in (
        ChatError("llm_rate_limited", "The AI service is busy right now. Please try again in a moment.", True),
        ChatError("llm_unavailable", "The AI service is temporarily unavailable. Please try again.", True),
        ChatError("llm_timeout", "The AI service took too long to respond. Please try again.", True),
        ChatError("context_service_unavailable", "Couldn't reach the data catalog right now. Please try again.", True),
        ChatError("content_filtered", "This request was blocked by the content filter. Try rephrasing your question.", False),
        ChatError("generation_timeout", "This is taking longer than expected, so it was stopped. Please try again.", True),
        ChatError("generation_interrupted", "This response was interrupted. Please try again.", True),
        # Not a failure: the user pressed Stop. Terminal like the others (an
        # `error` event + `end`, status "failed") so every client handles the
        # end of a turn the same way — the UI should render it as a neutral
        # "stopped" notice, not a red error.
        ChatError("stopped_by_user", "You stopped this response.", True),
        ChatError("internal_error", "Something went wrong while preparing your answer. Please try again.", True),
    )
}


def public_error(code: str | None) -> ChatError:
    return _ERRORS.get(code or "", _ERRORS["internal_error"])


def message_error_info(message) -> dict | None:
    """
    The user-safe {code, message, retryable} for a persisted message, or None
    unless it failed. The text is derived from error_code at read time, so no
    exception text is ever stored.
    """
    if getattr(message, "status", "complete") != "failed":
        return None
    err = public_error(getattr(message, "error_code", None))
    return {"code": err.code, "message": err.message, "retryable": err.retryable}


class GenerationTimeout(Exception):
    """The turn exceeded its overall time budget (settings.CHAT_GENERATION_TIMEOUT_S)."""


class ContextServiceError(Exception):
    """The semantic layer (context catalog) was unreachable after retries."""


def _mro_names(exc: BaseException) -> set[str]:
    return {cls.__name__ for cls in type(exc).__mro__}


def _status_code(exc: BaseException) -> int | None:
    code = getattr(exc, "status_code", None)
    if isinstance(code, int):
        return code
    response = getattr(exc, "response", None)
    code = getattr(response, "status_code", None)
    return code if isinstance(code, int) else None


def classify(exc: BaseException) -> str:
    """Maps an exception to one of the codes in _ERRORS."""
    if isinstance(exc, GenerationTimeout):
        return "generation_timeout"
    if isinstance(exc, ContextServiceError):
        return "context_service_unavailable"

    status = _status_code(exc)
    names = _mro_names(exc)

    if status == 429 or "RateLimitError" in names:
        return "llm_rate_limited"
    if status == 400 and (
        getattr(exc, "code", None) == "content_filter"
        or "content_filter" in str(exc).lower()
    ):
        return "content_filtered"
    if status == 408 or isinstance(exc, (asyncio.TimeoutError, TimeoutError, httpx.TimeoutException)) \
            or any("Timeout" in n for n in names):
        return "llm_timeout"
    if (status is not None and status >= 500) \
            or isinstance(exc, httpx.TransportError) \
            or any("Connection" in n for n in names):
        return "llm_unavailable"
    return "internal_error"
