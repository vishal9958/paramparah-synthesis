# app/services/period/provider.py
"""
Where the organisation's calendar comes from.

The calendar is a workspace setting in the semantic layer. This module keeps one copy in memory:

  get_calendar()           sync read of what is cached (the fallback until the first fetch succeeds)
  refresh_calendar()       async: fetch from the semantic layer when the copy is older than CALENDAR_CACHE_TTL_S.
                           Never raises: on a failure it keeps the last good copy, and with none it uses the fallback.
  calendar_source()        "semantic_layer" | "fallback" (shown to the admin, logged once)

Callers that run a turn or an endpoint `await refresh_calendar()` first and then use the sync `get_calendar()` anywhere
below (datetime_utils does), so the date helpers stay synchronous.

The fallback is built from the CALENDAR_* settings. Its defaults are neutral (UTC, January, Monday): the real rules are
meant to be configured in the semantic layer, and the answer card always shows the explicit dates, so a calendar that is
not configured yet is visible and not silent.
"""
import asyncio
import logging
import time

from pydantic import ValidationError

from app.core.config import settings

from .calconfig import CalendarConfig

log = logging.getLogger(__name__)

_cached: CalendarConfig | None = None
_source = "fallback"
_fetched_at = 0.0
_lock = asyncio.Lock()
_warned_fallback = False


def fallback_calendar() -> CalendarConfig:
    """The calendar from the CALENDAR_* settings; invalid settings give the neutral default, with a warning."""
    try:
        return CalendarConfig(
            timezone=settings.CALENDAR_TIMEZONE,
            fiscal_year_start_month=settings.CALENDAR_FISCAL_YEAR_START_MONTH,
            fiscal_year_naming=settings.CALENDAR_FISCAL_YEAR_NAMING,
            fiscal_year_label=settings.CALENDAR_FISCAL_YEAR_LABEL,
            quarter_label=settings.CALENDAR_QUARTER_LABEL,
            week_start=settings.CALENDAR_WEEK_START,
            data_lag_days=settings.CALENDAR_DATA_LAG_DAYS,
            year_basis=settings.CALENDAR_YEAR_BASIS,
        )
    except (ValidationError, ValueError) as exc:
        log.warning("period: the CALENDAR_* settings are invalid (%s); using the neutral calendar", exc)
        return CalendarConfig()


def get_calendar() -> CalendarConfig:
    return _cached if _cached is not None else fallback_calendar()


def calendar_source() -> str:
    return _source if _cached is not None else "fallback"


def _install(calendar: CalendarConfig | None, source: str) -> None:
    global _cached, _source, _fetched_at
    _cached, _source, _fetched_at = calendar, source, time.monotonic()


async def refresh_calendar(force: bool = False) -> CalendarConfig:
    """Fetch the workspace calendar when the cached copy is stale. Never raises."""
    global _warned_fallback
    if not force and _fetched_at and time.monotonic() - _fetched_at < settings.CALENDAR_CACHE_TTL_S:
        return get_calendar()
    async with _lock:
        if not force and _fetched_at and time.monotonic() - _fetched_at < settings.CALENDAR_CACHE_TTL_S:
            return get_calendar()
        from app.services.semantic_layer_service import fetch_calendar  # lazy: keeps this module light to import
        try:
            data = await fetch_calendar()
            if data is not None:
                _install(CalendarConfig.model_validate(data), "semantic_layer")
            else:
                # Not configured (or the endpoint does not exist yet): the fallback, rechecked after the TTL.
                _install(None, "fallback")
                if not _warned_fallback:
                    _warned_fallback = True
                    log.warning(
                        "period: the workspace has no calendar in the semantic layer; using the CALENDAR_* settings "
                        "(neutral defaults unless set). Configure the calendar in the semantic layer."
                    )
        except (ValidationError, ValueError) as exc:
            log.warning("period: the semantic layer's calendar is invalid (%s); keeping the previous one", exc)
            _install(_cached, _source)
        except Exception as exc:  # network, HTTP error: keep what we had
            log.warning("period: could not fetch the calendar (%s: %s); keeping the previous one", type(exc).__name__, exc)
            _install(_cached, _source)
    return get_calendar()


def reset_for_tests() -> None:
    """Forget the cached calendar (tests only)."""
    global _cached, _source, _fetched_at, _warned_fallback
    _cached, _source, _fetched_at, _warned_fallback = None, "fallback", 0.0, False
