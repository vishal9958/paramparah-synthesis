# app/services/period/describe.py
"""
Words for a period: a name ("This financial year to date"), a short label ("FY-27 YTD") and the range as text
("1 Apr - 18 Oct 2026"). Derived from the spec and the dates whenever they are shown, never stored, so a changed calendar
(a renamed fiscal-year label) is reflected at once. English, independent of the server's locale.
"""
from dataclasses import dataclass
from datetime import date

from .calconfig import (
    CalendarConfig, default_basis, fiscal_start_year, fiscal_year_label, fiscal_quarter_number, quarter_name,
)
from .grammar import Month, Quarter, Range, Relative, Shift, Span, Trailing, Year
from .resolve import Resolved

MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
MONTH_NAMES = [
    "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November",
    "December",
]
DASH = "-"


@dataclass(frozen=True)
class Described:
    name: str
    label: str
    range_text: str


def _day(d: date, with_year: bool) -> str:
    return f"{d.day} {MONTHS[d.month - 1]}" + (f" {d.year}" if with_year else "")


def range_text(res: Resolved) -> str:
    """"1 Apr - 18 Oct 2026"; with the year on both ends when they differ; "From ..." / "Until ..." when open."""
    if res.start and res.end:
        if res.start == res.end:
            return _day(res.start, True)
        if res.start.year == res.end.year:
            return f"{_day(res.start, False)} {DASH} {_day(res.end, True)}"
        return f"{_day(res.start, True)} {DASH} {_day(res.end, True)}"
    if res.start:
        return f"From {_day(res.start, True)}"
    if res.end:
        return f"Until {_day(res.end, True)}"
    return "All dates"


def _ordinal_unit(n: int, unit: str) -> str:
    return f"{n} {unit}{'' if n == 1 else 's'}"


def _unit_phrase(unit: str, basis: str, cfg: CalendarConfig) -> str:
    fiscal = basis == "fiscal" and cfg.fiscal_differs
    if unit == "year":
        return "financial year" if fiscal else "year"
    if unit == "quarter":
        return "financial quarter" if fiscal else "quarter"
    return unit


def _relative_name(spec: Relative, cfg: CalendarConfig) -> str:
    basis = spec.basis or default_basis(cfg, spec.unit)
    phrase = _unit_phrase(spec.unit, basis, cfg)
    if spec.unit == "day":
        if spec.offset == 0:
            return "Today"
        if spec.offset == -1:
            return "Yesterday"
        if spec.offset == 1:
            return "Tomorrow"
        return f"{abs(spec.offset)} days ago" if spec.offset < 0 else f"In {spec.offset} days"
    if spec.offset == 0:
        base = f"This {phrase}"
    elif spec.offset == -1:
        base = f"Last {phrase}"
    elif spec.offset == 1:
        base = f"Next {phrase}"
    else:
        base = f"{abs(spec.offset)} {phrase}s ago" if spec.offset < 0 else f"In {spec.offset} {phrase}s"
    return base + (" to date" if spec.to_date else "")


def _named_label(spec, res: Resolved, cfg: CalendarConfig) -> str:
    """The label of a month / quarter / year as it is usually written."""
    if isinstance(spec, Month):
        return f"{MONTH_NAMES[res.start.month - 1]} {res.start.year}"
    basis = spec.basis or default_basis(cfg, "quarter" if isinstance(spec, Quarter) else "year")
    # A fiscal year that is the calendar year is just "2026": the FY label is for organisations whose year differs.
    if basis == "fiscal" and cfg.fiscal_differs:
        year_label = fiscal_year_label(cfg, fiscal_start_year(cfg, res.start))
        if isinstance(spec, Year):
            return year_label
        return f"{quarter_name(cfg, spec.quarter)} {year_label}"
    if isinstance(spec, Year):
        return str(res.start.year)
    return f"{quarter_name(cfg, spec.quarter)} {res.start.year}"


def describe(spec, res: Resolved, cfg: CalendarConfig, *, base_name: str | None = None) -> Described:
    text = range_text(res)
    if isinstance(spec, Relative):
        name = _relative_name(spec, cfg)
        label = name
        basis = spec.basis or default_basis(cfg, spec.unit)
        if spec.unit == "year" and basis == "fiscal" and cfg.fiscal_differs and res.start:
            year_label = fiscal_year_label(cfg, fiscal_start_year(cfg, res.start))
            label = f"{year_label} to date" if spec.to_date else year_label
        elif spec.unit == "quarter" and basis == "fiscal" and res.start and not spec.to_date:
            label = f"{quarter_name(cfg, fiscal_quarter_number(cfg, res.start))} {fiscal_year_label(cfg, fiscal_start_year(cfg, res.start))}"
        return Described(name, label, text)
    if isinstance(spec, Trailing):
        name = f"Last {_ordinal_unit(spec.n, spec.unit)}" if spec.n > 1 else f"Last {spec.unit}"
        if spec.include_current:
            name += " (including today)" if spec.unit == "day" else f" (including the current {spec.unit})"
        return Described(name, name, text)
    if isinstance(spec, Range):
        if spec.start and spec.end:
            name = "Custom range"
        elif spec.start:
            name = f"Since {_day(res.start, True)}"
        else:
            name = f"Until {_day(res.end, True)}"
        return Described(name, text if spec.start and spec.end else name, text)
    if isinstance(spec, (Month, Quarter, Year)):
        label = _named_label(spec, res, cfg)
        return Described(label, label, text)
    if isinstance(spec, Span):
        return Described(f"{text}", text, text)
    if isinstance(spec, Shift):
        if spec.by == -1 and spec.unit == "year":
            name = "Same period last year"
        elif spec.by < 0:
            name = f"Same period {_ordinal_unit(abs(spec.by), spec.unit)} earlier"
        else:
            name = f"Same period {_ordinal_unit(spec.by, spec.unit)} later"
        return Described(name, text, text)
    return Described(text, text, text)
