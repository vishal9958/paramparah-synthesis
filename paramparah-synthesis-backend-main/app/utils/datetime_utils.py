"""
Today's date, financial year and quarter, in the ORGANISATION'S calendar (timezone, fiscal-year start, labels), which is a
workspace setting in the semantic layer (see app.services.period.provider). Nothing about a particular calendar is
written here: these helpers read whatever calendar is cached. A caller that starts a turn or serves a request awaits
`refresh_calendar()` first (a cheap no-op while the copy is fresh); these functions stay synchronous.
"""
from datetime import datetime, timedelta, timezone

from app.services.period.calconfig import fiscal_quarter_number, fiscal_start_year, fiscal_year_label, now_in, quarter_name
from app.services.period.provider import get_calendar

# Kept for the modules that still import it; new code uses calendar_now(), which follows the configured timezone.
IST = timezone(timedelta(hours=5, minutes=30))


def calendar_now() -> datetime:
    """The current moment, as an aware datetime in the calendar's timezone."""
    return now_in(get_calendar())


def get_current_financial_year() -> str:
    cfg = get_calendar()
    return fiscal_year_label(cfg, fiscal_start_year(cfg, calendar_now().date()))


def get_current_financial_quarter() -> str:
    cfg = get_calendar()
    return quarter_name(cfg, fiscal_quarter_number(cfg, calendar_now().date()))


def get_current_datetime_str(fmt="%Y-%m-%d %H:%M:%S") -> str:
    return calendar_now().strftime(fmt)
