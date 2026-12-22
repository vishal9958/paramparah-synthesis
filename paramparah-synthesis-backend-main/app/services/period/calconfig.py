# app/services/period/calconfig.py
"""
The organisation's calendar, and the date arithmetic that depends on it.

CalendarConfig holds the RULES (fiscal-year start, timezone, week start, ...). They are configured per workspace in the
semantic layer and read through app.services.period.provider; nothing here knows any particular organisation. All the
arithmetic is pure and takes `today` explicitly, so it can be tested for any date without a clock.

Conventions used everywhere in this package:
  * a period is an INCLUSIVE start and end date; `next` is the day after the end (the half-open upper bound);
  * "unit" is day | week | month | quarter | year; "basis" says whether a quarter / year is fiscal or calendar.
"""
import calendar as pycal
from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator

Unit = Literal["day", "week", "month", "quarter", "year"]
Basis = Literal["calendar", "fiscal"]

UNIT_MONTHS = {"month": 1, "quarter": 3, "year": 12}

_WEEKDAYS = {"monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6}
WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class CalendarConfig(BaseModel):
    model_config = ConfigDict(frozen=True, extra="ignore")

    # IANA name. "Today" is today in THIS zone, whatever the server's own zone is.
    timezone: str = "UTC"
    # 1 = the fiscal year is the calendar year.
    fiscal_year_start_month: int = Field(1, ge=1, le=12)
    # Which year a fiscal year is named for: "end_year" (FY-26 = Apr 2025 to Mar 2026) or "start_year".
    fiscal_year_naming: Literal["end_year", "start_year"] = "end_year"
    # Tokens: {yy} {yyyy} (the naming year), {yy_start} {yyyy_start}, {yy_end} {yyyy_end}.
    fiscal_year_label: str = "FY-{yy}"
    # Token: {n}.
    quarter_label: str = "Q{n}"
    # 0 = Monday ... 6 = Sunday. The names are accepted too.
    week_start: int = Field(0, ge=0, le=6)
    # How many days behind today the data is loaded ("to date" ends this many days before today).
    data_lag_days: int = Field(0, ge=0, le=31)
    # What a bare "year", "YTD", "this year" or "Q2" means.
    year_basis: Basis = "fiscal"
    # A hint for the extraction prompt, for numeric dates such as 03/04/2026.
    date_order: Literal["dmy", "mdy"] = "dmy"
    # Guards on what a user can ask for or pick.
    max_span_days: int = Field(3660, ge=1)
    max_future_days: int = Field(366, ge=0)

    @field_validator("timezone")
    @classmethod
    def _known_zone(cls, value: str) -> str:
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError, KeyError) as exc:
            raise ValueError(f"unknown timezone {value!r}") from exc
        return value

    @field_validator("week_start", mode="before")
    @classmethod
    def _week_start_name(cls, value):
        if isinstance(value, str) and value.strip().lower() in _WEEKDAYS:
            return _WEEKDAYS[value.strip().lower()]
        return value

    @field_validator("fiscal_year_label")
    @classmethod
    def _label_formats(cls, value: str) -> str:
        try:
            _format_label(value, 2026, 4, "end_year")
        except (KeyError, IndexError, ValueError) as exc:
            raise ValueError(f"unusable label {value!r}: use {{yy}}, {{yyyy}}, {{yy_start}}, {{yyyy_start}}, {{yy_end}}, {{yyyy_end}}") from exc
        return value

    @field_validator("quarter_label")
    @classmethod
    def _quarter_label_formats(cls, value: str) -> str:
        try:
            value.format(n=1)
        except (KeyError, IndexError, ValueError) as exc:
            raise ValueError(f"unusable label {value!r}: use {{n}}") from exc
        return value

    @property
    def fiscal_differs(self) -> bool:
        """True when the fiscal year is not the calendar year (so "this year" needs a basis)."""
        return self.fiscal_year_start_month != 1


def _format_label(template: str, start_year: int, start_month: int, naming: str) -> str:
    end_year = start_year + (0 if start_month == 1 else 1)
    naming_year = end_year if naming == "end_year" else start_year
    return template.format(
        yy=f"{naming_year % 100:02d}", yyyy=str(naming_year),
        yy_start=f"{start_year % 100:02d}", yyyy_start=str(start_year),
        yy_end=f"{end_year % 100:02d}", yyyy_end=str(end_year),
    )


# ── clock ────────────────────────────────────────────────────────────────────────────────────────────────────────

def zone(cfg: CalendarConfig) -> ZoneInfo:
    return ZoneInfo(cfg.timezone)


def now_in(cfg: CalendarConfig, now: datetime | None = None) -> datetime:
    """The current moment in the calendar's zone. A naive `now` is taken to be in that zone already."""
    tz = zone(cfg)
    if now is None:
        return datetime.now(tz)
    return now.astimezone(tz) if now.tzinfo else now.replace(tzinfo=tz)


def today_in(cfg: CalendarConfig, now: datetime | None = None) -> date:
    return now_in(cfg, now).date()


def data_through(cfg: CalendarConfig, today: date) -> date:
    """The last day the data is expected to cover: "to date" ends here."""
    return today - timedelta(days=cfg.data_lag_days)


def completed_through(cfg: CalendarConfig, today: date) -> date:
    """The last day that is over (and loaded): "the last 7 days" ends here, so it never includes a half day."""
    return today - timedelta(days=max(cfg.data_lag_days, 1))


# ── dates ────────────────────────────────────────────────────────────────────────────────────────────────────────

def month_last_day(year: int, month: int) -> date:
    return date(year, month, pycal.monthrange(year, month)[1])


def add_months(d: date, n: int) -> date:
    """`n` months later (or earlier); a day that does not exist in the target month becomes its last day."""
    index = d.year * 12 + (d.month - 1) + n
    year, month0 = divmod(index, 12)
    month = month0 + 1
    return date(year, month, min(d.day, pycal.monthrange(year, month)[1]))


def is_month_end(d: date) -> bool:
    return d == month_last_day(d.year, d.month)


def shift_date(d: date, n: int, unit: Unit) -> date:
    """The same position `n` units away: month-based units clamp to the end of a shorter month."""
    if unit == "day":
        return d + timedelta(days=n)
    if unit == "week":
        return d + timedelta(days=7 * n)
    return add_months(d, UNIT_MONTHS[unit] * n)


def default_basis(cfg: CalendarConfig, unit: Unit) -> Basis:
    """The basis a bare quarter / year gets; for the other units it does not matter."""
    return cfg.year_basis if unit in ("quarter", "year") else "calendar"


def _start_month(cfg: CalendarConfig, basis: Basis) -> int:
    return cfg.fiscal_year_start_month if basis == "fiscal" else 1


def unit_bounds(cfg: CalendarConfig, unit: Unit, basis: Basis, d: date) -> tuple[date, date]:
    """The first and last day of the unit that contains `d`."""
    if unit == "day":
        return d, d
    if unit == "week":
        start = d - timedelta(days=(d.weekday() - cfg.week_start) % 7)
        return start, start + timedelta(days=6)
    if unit == "month":
        return d.replace(day=1), month_last_day(d.year, d.month)
    first = _start_month(cfg, basis)
    if unit == "quarter":
        index = ((d.month - first) % 12) // 3
        quarter_first_month = ((first - 1 + 3 * index) % 12) + 1
        start = add_months(d.replace(day=1), -((d.month - quarter_first_month) % 12))
        return start, add_months(start, 3) - timedelta(days=1)
    start_year = d.year if d.month >= first else d.year - 1
    start = date(start_year, first, 1)
    return start, add_months(start, 12) - timedelta(days=1)


def shift_unit(cfg: CalendarConfig, unit: Unit, basis: Basis, d: date, n: int) -> tuple[date, date]:
    """The unit `n` units before (negative) or after the one that contains `d`."""
    start, _ = unit_bounds(cfg, unit, basis, d)
    if unit == "day":
        moved = start + timedelta(days=n)
        return moved, moved
    if unit == "week":
        moved = start + timedelta(days=7 * n)
        return moved, moved + timedelta(days=6)
    moved = add_months(start, UNIT_MONTHS[unit] * n)
    return moved, add_months(moved, UNIT_MONTHS[unit]) - timedelta(days=1)


# ── fiscal naming ────────────────────────────────────────────────────────────────────────────────────────────────

def fiscal_start_year(cfg: CalendarConfig, d: date) -> int:
    """The calendar year in which the fiscal year that contains `d` begins."""
    return d.year if d.month >= cfg.fiscal_year_start_month else d.year - 1


def fiscal_label_year(cfg: CalendarConfig, start_year: int) -> int:
    """The year a fiscal year is named for (FY-26 = 2026 for an April start named for the year it ends in)."""
    if not cfg.fiscal_differs:
        return start_year
    return start_year + 1 if cfg.fiscal_year_naming == "end_year" else start_year


def fiscal_start_year_from_label(cfg: CalendarConfig, label_year: int) -> int:
    if not cfg.fiscal_differs:
        return label_year
    return label_year - 1 if cfg.fiscal_year_naming == "end_year" else label_year


def fiscal_year_label(cfg: CalendarConfig, start_year: int) -> str:
    return _format_label(cfg.fiscal_year_label, start_year, cfg.fiscal_year_start_month, cfg.fiscal_year_naming)


def fiscal_quarter_number(cfg: CalendarConfig, d: date) -> int:
    return ((d.month - cfg.fiscal_year_start_month) % 12) // 3 + 1


def quarter_name(cfg: CalendarConfig, n: int) -> str:
    return cfg.quarter_label.format(n=n)
