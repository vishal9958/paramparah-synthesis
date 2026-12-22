# app/services/period/resolve.py
"""
A period spec + the organisation's calendar + today -> the dates. Pure: no clock, no I/O, no LLM.

Conventions (see calconfig for the reference days):
  * "this month", "last quarter", "FY-26": the WHOLE unit (so "this month" runs to the end of the month);
  * "to date": from the start of the unit to today (less the data lag), or the same point of an earlier unit;
  * "the last N units": the N COMPLETED units before today, so "the last 7 days" never includes a half day; with
    include_current the running unit counts and the window ends at the day the data reaches;
  * a year left out means the latest one that has started.
"""
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Mapping

from .calconfig import (
    CalendarConfig, Unit, add_months, completed_through, data_through, default_basis, fiscal_start_year_from_label,
    is_month_end, month_last_day, shift_date, shift_unit, unit_bounds,
)
from .grammar import Month, Quarter, Range, Relative, Shift, Span, Trailing, Year


class PeriodError(ValueError):
    """A period that cannot be resolved or is not allowed. `code` is stable; the message is for people."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class Resolved:
    # Inclusive. None = open ("since 1 April" has no end).
    start: date | None
    end: date | None

    @property
    def next(self) -> date | None:
        """The day after the end: the exclusive upper bound."""
        return self.end + timedelta(days=1) if self.end else None

    @property
    def days(self) -> int | None:
        return (self.end - self.start).days + 1 if self.start and self.end else None


def resolve_spec(spec, cfg: CalendarConfig, today: date, resolved: Mapping[str, Resolved] | None = None) -> Resolved:
    """`resolved` holds the earlier periods by id, for a shift."""
    if isinstance(spec, Relative):
        return _relative(spec, cfg, today)
    if isinstance(spec, Trailing):
        return _trailing(spec, cfg, today)
    if isinstance(spec, Range):
        return _range(spec, today)
    if isinstance(spec, (Month, Quarter, Year)):
        return _named(spec, cfg, today)
    if isinstance(spec, Span):
        return _span(spec, cfg, today)
    if isinstance(spec, Shift):
        return _shift(spec, resolved or {})
    raise PeriodError("unsupported", f"cannot resolve {type(spec).__name__}")


def _basis(spec, cfg: CalendarConfig, unit: Unit):
    return spec.basis or default_basis(cfg, unit)


def _relative(spec: Relative, cfg: CalendarConfig, today: date) -> Resolved:
    basis = _basis(spec, cfg, spec.unit)
    start, end = shift_unit(cfg, spec.unit, basis, today, spec.offset)
    if not spec.to_date:
        return Resolved(start, end)
    through = data_through(cfg, today)
    if spec.offset == 0:
        return Resolved(start, min(end, max(through, start)))
    # The same point of an earlier unit: today's position, moved back by the same number of units.
    return Resolved(start, max(start, min(end, shift_date(through, spec.offset, spec.unit))))


def _trailing(spec: Trailing, cfg: CalendarConfig, today: date) -> Resolved:
    basis = _basis(spec, cfg, spec.unit)
    if spec.include_current:
        unit_start, unit_end = unit_bounds(cfg, spec.unit, basis, today)
        end = max(min(unit_end, data_through(cfg, today)), unit_start)
        anchor_start = unit_start
    else:
        through = completed_through(cfg, today)
        if spec.unit == "day":
            return Resolved(through - timedelta(days=spec.n - 1), through)
        anchor_start, end = unit_bounds(cfg, spec.unit, basis, through)
        if end > through:  # that unit is still running: the window ends with the one before it
            anchor_start, end = shift_unit(cfg, spec.unit, basis, through, -1)
    if spec.unit == "day":
        return Resolved(end - timedelta(days=spec.n - 1), end)
    start, _ = shift_unit(cfg, spec.unit, basis, anchor_start, -(spec.n - 1))
    return Resolved(start, end)


def _range(spec: Range, today: date) -> Resolved:
    def read(value: str | None) -> date | None:
        if value is None:
            return None
        return today if value == "today" else date.fromisoformat(value)

    start, end = read(spec.start), read(spec.end)
    if start and end and start > end:
        raise PeriodError("invalid_period", "The period ends before it starts.")
    return Resolved(start, end)


def _bounds_of_named(spec, cfg: CalendarConfig, on_or_before: date) -> tuple[date, date]:
    """A month / quarter / year; with no year, the latest one that has started by `on_or_before`."""
    if isinstance(spec, Month):
        year = spec.year
        if year is None:
            year = on_or_before.year if date(on_or_before.year, spec.month, 1) <= on_or_before else on_or_before.year - 1
        return date(year, spec.month, 1), month_last_day(year, spec.month)

    unit: Unit = "quarter" if isinstance(spec, Quarter) else "year"
    basis = _basis(spec, cfg, unit)
    first_month = cfg.fiscal_year_start_month if basis == "fiscal" else 1

    def year_start(start_year: int) -> date:
        return date(start_year, first_month, 1)

    def start_year_for(label_year: int) -> int:
        return fiscal_start_year_from_label(cfg, label_year) if basis == "fiscal" else label_year

    if isinstance(spec, Year):
        if spec.year is not None:
            start = year_start(start_year_for(spec.year))
        else:
            start, _ = unit_bounds(cfg, "year", basis, on_or_before)
        return start, add_months(start, 12) - timedelta(days=1)

    # A quarter
    def quarter_start(start_year: int) -> date:
        return add_months(year_start(start_year), 3 * (spec.quarter - 1))

    if spec.year is not None:
        start = quarter_start(start_year_for(spec.year))
    else:
        current, _ = unit_bounds(cfg, "year", basis, on_or_before)
        start = quarter_start(current.year)
        if start > on_or_before:
            start = quarter_start(current.year - 1)
    return start, add_months(start, 3) - timedelta(days=1)


def _named(spec, cfg: CalendarConfig, today: date) -> Resolved:
    start, end = _bounds_of_named(spec, cfg, today)
    return Resolved(start, end)


def _span(spec: Span, cfg: CalendarConfig, today: date) -> Resolved:
    to_start, to_end = _bounds_of_named(spec.to, cfg, today)
    # "Nov to Feb": the latest November that began no later than that February.
    from_start, _ = _bounds_of_named(spec.from_, cfg, to_start)
    if from_start > to_end:
        raise PeriodError("invalid_period", "The period ends before it starts.")
    return Resolved(from_start, to_end)


def _shift(spec: Shift, resolved: Mapping[str, Resolved]) -> Resolved:
    base = resolved.get(spec.of)
    if base is None:
        raise PeriodError("invalid_period", f"There is no earlier period {spec.of} to shift.")
    start = shift_date(base.start, spec.by, spec.unit) if base.start else None
    end = None
    if base.end:
        end = shift_date(base.end, spec.by, spec.unit)
        # A period that ends on the last day of a month keeps ending on one (Feb 28 -> Feb 29, Mar 31 -> Mar 31).
        if spec.unit in ("month", "quarter", "year") and is_month_end(base.end):
            end = month_last_day(end.year, end.month)
    return Resolved(start, end)


# ── rolling or fixed ─────────────────────────────────────────────────────────────────────────────────────────────

def is_rolling(spec, rolling_by_id: Mapping[str, bool] | None = None) -> bool:
    """A relative period moves with the calendar; a named or explicit one does not. A shift follows what it shifts."""
    if isinstance(spec, (Relative, Trailing)):
        return True
    if isinstance(spec, Range):
        return "today" in (spec.start, spec.end)
    if isinstance(spec, Shift):
        return bool((rolling_by_id or {}).get(spec.of, False))
    return False


# ── limits ───────────────────────────────────────────────────────────────────────────────────────────────────────

def check_limits(res: Resolved, cfg: CalendarConfig, today: date) -> None:
    """What the user may ask for: not absurdly long, not far in the future. Raises PeriodError."""
    if res.days is not None and res.days > cfg.max_span_days:
        raise PeriodError("invalid_period", f"That period is longer than {cfg.max_span_days} days.")
    if res.end is not None and res.end > today + timedelta(days=cfg.max_future_days):
        raise PeriodError("invalid_period", "That period ends too far in the future.")
    if res.start is not None and res.start > today + timedelta(days=cfg.max_future_days):
        raise PeriodError("invalid_period", "That period starts too far in the future.")
