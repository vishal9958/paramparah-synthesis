# app/services/period/presets.py
"""
The choices the period picker offers, and the spec each one stands for. The ids are stable strings the client sends back
("last_7_days", "fy:2026", "month:2026-09"); all calendar arithmetic stays here, the UI only shows what it is given.

Relative presets roll with the calendar; named ones (a fiscal year, a month) are fixed.
"""
from datetime import date

from .calconfig import CalendarConfig, add_months, fiscal_label_year, fiscal_start_year, fiscal_year_label, quarter_name
from .describe import MONTH_NAMES, range_text
from .grammar import parse_spec
from .resolve import PeriodError, is_rolling, resolve_spec

# Fixed presets: id -> (label, spec as a dict). Calendar-dependent ones are built in `_dynamic`.
_QUICK = [
    ("today", "Today", {"type": "relative", "unit": "day", "offset": 0}),
    ("yesterday", "Yesterday", {"type": "relative", "unit": "day", "offset": -1}),
    ("last_7_days", "Last 7 days", {"type": "trailing", "n": 7, "unit": "day"}),
    ("last_30_days", "Last 30 days", {"type": "trailing", "n": 30, "unit": "day"}),
    ("last_90_days", "Last 90 days", {"type": "trailing", "n": 90, "unit": "day"}),
    ("last_7_days_incl_today", "Last 7 days, including today", {"type": "trailing", "n": 7, "unit": "day", "include_current": True}),
    ("last_30_days_incl_today", "Last 30 days, including today", {"type": "trailing", "n": 30, "unit": "day", "include_current": True}),
]
_WEEK = [
    ("this_week", "This week", {"type": "relative", "unit": "week", "offset": 0}),
    ("this_week_to_date", "This week to date", {"type": "relative", "unit": "week", "offset": 0, "to_date": True}),
    ("last_week", "Last week", {"type": "relative", "unit": "week", "offset": -1}),
]
_MONTH = [
    ("this_month", "This month", {"type": "relative", "unit": "month", "offset": 0}),
    ("this_month_to_date", "This month to date", {"type": "relative", "unit": "month", "offset": 0, "to_date": True}),
    ("last_month", "Last month", {"type": "relative", "unit": "month", "offset": -1}),
    ("last_3_months", "Last 3 months", {"type": "trailing", "n": 3, "unit": "month"}),
    ("last_6_months", "Last 6 months", {"type": "trailing", "n": 6, "unit": "month"}),
    ("last_12_months", "Last 12 months", {"type": "trailing", "n": 12, "unit": "month"}),
]


def _quarter_year_items(cfg: CalendarConfig, basis: str | None) -> list[tuple[str, str, dict]]:
    word_q = "financial quarter" if cfg.fiscal_differs and (basis or cfg.year_basis) == "fiscal" else "quarter"
    word_y = "financial year" if cfg.fiscal_differs and (basis or cfg.year_basis) == "fiscal" else "year"
    b = {"basis": basis} if basis else {}
    return [
        ("this_quarter", f"This {word_q}", {"type": "relative", "unit": "quarter", "offset": 0, **b}),
        ("this_quarter_to_date", f"This {word_q} to date", {"type": "relative", "unit": "quarter", "offset": 0, "to_date": True, **b}),
        ("last_quarter", f"Last {word_q}", {"type": "relative", "unit": "quarter", "offset": -1, **b}),
        ("this_year", f"This {word_y}", {"type": "relative", "unit": "year", "offset": 0, **b}),
        ("this_year_to_date", f"This {word_y} to date", {"type": "relative", "unit": "year", "offset": 0, "to_date": True, **b}),
        ("last_year", f"Last {word_y}", {"type": "relative", "unit": "year", "offset": -1, **b}),
        ("last_year_to_date", f"Last {word_y} to date", {"type": "relative", "unit": "year", "offset": -1, "to_date": True, **b}),
    ]


def _calendar_year_items() -> list[tuple[str, str, dict]]:
    b = {"basis": "calendar"}
    return [
        ("calendar_this_year", "This calendar year", {"type": "relative", "unit": "year", "offset": 0, **b}),
        ("calendar_this_year_to_date", "This calendar year to date", {"type": "relative", "unit": "year", "offset": 0, "to_date": True, **b}),
        ("calendar_last_year", "Last calendar year", {"type": "relative", "unit": "year", "offset": -1, **b}),
    ]


def preset_spec(preset_id: str, cfg: CalendarConfig, today: date):
    """The spec a preset id stands for. Raises PeriodError for an id that does not exist."""
    for items in (_QUICK, _WEEK, _MONTH, _quarter_year_items(cfg, None), _calendar_year_items()):
        for pid, _label, spec in items:
            if pid == preset_id:
                return parse_spec(spec)
    try:
        kind, _, value = preset_id.partition(":")
        if kind == "fy":
            return parse_spec({"type": "year", "basis": "fiscal", "year": int(value)})
        if kind == "fq":
            year, quarter = value.split("-")
            return parse_spec({"type": "quarter", "basis": "fiscal", "year": int(year), "quarter": int(quarter)})
        if kind == "month":
            year, month = value.split("-")
            return parse_spec({"type": "month", "year": int(year), "month": int(month)})
        if kind == "year":
            return parse_spec({"type": "year", "basis": "calendar", "year": int(value)})
    except (ValueError, TypeError) as exc:
        raise PeriodError("invalid_period", "That period is not one of the choices.") from exc
    raise PeriodError("invalid_period", "That period is not one of the choices.")


def custom_range_spec(start: str | None, end: str | None):
    """A range the user typed in: both ends are dates (never "today": a custom range is fixed)."""
    if not start or not end:
        raise PeriodError("invalid_period", "Pick a start and an end date.")
    try:
        return parse_spec({"type": "range", "start": start, "end": end})
    except ValueError as exc:
        raise PeriodError("invalid_period", "That is not a valid range of dates.") from exc


def build_options(cfg: CalendarConfig, today: date) -> list[dict]:
    """The groups the picker shows: [{id, label, items: [{id, label, range_text, rolling}]}]."""
    def item(pid: str, label: str, spec_dict: dict) -> dict:
        spec = parse_spec(spec_dict)
        res = resolve_spec(spec, cfg, today)
        return {"id": pid, "label": label, "range_text": range_text(res), "rolling": is_rolling(spec)}

    groups: list[dict] = []
    groups.append({"id": "quick", "label": "Days", "items": [item(*row) for row in _QUICK]})
    groups.append({"id": "week", "label": "Weeks", "items": [item(*row) for row in _WEEK]})
    groups.append({"id": "month", "label": "Months", "items": [item(*row) for row in _MONTH]})
    groups.append({"id": "year", "label": "Quarters and years", "items": [item(*row) for row in _quarter_year_items(cfg, None)]})
    if cfg.fiscal_differs:
        groups.append({"id": "calendar_year", "label": "Calendar year", "items": [item(*row) for row in _calendar_year_items()]})

    # The quarters of the current fiscal year, and the last few fiscal years.
    current_start_year = fiscal_start_year(cfg, today)
    label_year = fiscal_label_year(cfg, current_start_year)
    groups.append({
        "id": "fiscal_quarters", "label": f"Quarters of {fiscal_year_label(cfg, current_start_year)}",
        "items": [
            item(f"fq:{label_year}-{q}", f"{quarter_name(cfg, q)} {fiscal_year_label(cfg, current_start_year)}",
                 {"type": "quarter", "basis": "fiscal", "year": label_year, "quarter": q})
            for q in (1, 2, 3, 4)
        ],
    })
    years = []
    for back in range(0, 5):
        start_year = current_start_year - back
        ly = fiscal_label_year(cfg, start_year)
        years.append(item(f"fy:{ly}", fiscal_year_label(cfg, start_year), {"type": "year", "basis": "fiscal", "year": ly}))
    groups.append({"id": "fiscal_years", "label": "Financial years" if cfg.fiscal_differs else "Years", "items": years})

    months = []
    cursor = today.replace(day=1)
    for _ in range(12):
        months.append(item(
            f"month:{cursor.year}-{cursor.month:02d}", f"{MONTH_NAMES[cursor.month - 1]} {cursor.year}",
            {"type": "month", "year": cursor.year, "month": cursor.month},
        ))
        cursor = add_months(cursor, -1)
    groups.append({"id": "recent_months", "label": "Recent months", "items": months})
    return groups
