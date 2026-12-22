# app/services/period/model.py
"""
The period of an answer as it is stored (one JSON column, `time_period`, on messages and dashboard tiles),
and what can be done to it: build it from an extraction, re-resolve the rolling periods, freeze, change, reset, and
show it to the client without the SQL.

Stored object:
  {"v": 1, "status": "bound" | "unbound", "source": "extracted" | "user", "reason": str | None,
   "periods": [{"id": "p1", "role": "primary", "phrase": "...", "spec": {...}, "mode": "rolling" | "fixed",
                "resolved": {"start": "2026-04-01", "end": "2026-10-18", "as_of": "2026-10-18"},
                "original": {"spec": {...}, "mode": ..., "resolved": {...}}      # only after an edit
               }],
   "sql_template": "SELECT ... {{p1.start}} ...", "written_for": {"p1": "1 Apr - 18 Oct 2026"},
   "edited": false, "bind": {"how": "tokens" | "converted", "warnings": []}}

A fixed period never changes its dates; a rolling one is re-resolved with today's date whenever it is run again. "Fixed"
is also what freezing a relative period does: the spec stays (so it can be set rolling again), the dates stop moving.
A new dict is always returned: SQLAlchemy does not see an in-place change of a JSON column.
"""
import copy
from datetime import date
from typing import Any

from .calconfig import CalendarConfig, fiscal_start_year, fiscal_year_label
from .describe import describe, range_text
from .grammar import ExtractedPeriod, Shift, dump_spec, parse_spec
from .resolve import PeriodError, Resolved, check_limits, is_rolling, resolve_spec
from .template import Bounds

VERSION = 1


def _iso(value: date | None) -> str | None:
    return value.isoformat() if value else None


def _date(value: str | None) -> date | None:
    return date.fromisoformat(value) if value else None


def _stored_resolved(res: Resolved, today: date) -> dict:
    return {"start": _iso(res.start), "end": _iso(res.end), "as_of": today.isoformat()}


def _read_resolved(data: dict) -> Resolved:
    return Resolved(_date(data.get("start")), _date(data.get("end")))


# ── building ─────────────────────────────────────────────────────────────────────────────────────────────────────

def from_extraction(
    kept: list[tuple[str, ExtractedPeriod]], cfg: CalendarConfig, today: date,
) -> dict | None:
    """The stored object for the periods an extraction produced, resolved for `today`; None if none can be resolved.
    Its status is "unbound" until the SQL has been bound (runtime.bind_sql)."""
    entries: list[dict] = []
    resolved: dict[str, Resolved] = {}
    rolling: dict[str, bool] = {}
    for pid, period in kept:
        try:
            res = resolve_spec(period.spec, cfg, today, resolved)
            check_limits(res, cfg, today)
        except PeriodError:
            if isinstance(period.spec, Shift):
                continue
            return None
        resolved[pid] = res
        rolling[pid] = is_rolling(period.spec, rolling)
        entries.append({
            "id": pid, "role": period.role, "phrase": period.phrase, "spec": dump_spec(period.spec),
            "mode": "rolling" if rolling[pid] else "fixed", "resolved": _stored_resolved(res, today),
        })
    if not entries:
        return None
    return {
        "v": VERSION, "status": "unbound", "source": "extracted", "reason": "not bound yet", "periods": entries,
        "sql_template": None, "written_for": {}, "edited": False, "bind": None,
    }


# ── reading ──────────────────────────────────────────────────────────────────────────────────────────────────────

def current_resolved(tp: dict, cfg: CalendarConfig, today: date) -> dict[str, Resolved]:
    """The dates each period has NOW: a fixed one keeps what is stored, a rolling one is re-resolved for `today`."""
    result: dict[str, Resolved] = {}
    for entry in tp["periods"]:
        if entry["mode"] == "rolling":
            result[entry["id"]] = resolve_spec(parse_spec(entry["spec"]), cfg, today, result)
        else:
            result[entry["id"]] = _read_resolved(entry["resolved"])
    return result


def bounds_of(tp: dict, cfg: CalendarConfig, today: date, resolved: dict[str, Resolved] | None = None) -> dict[str, Bounds]:
    resolved = resolved if resolved is not None else current_resolved(tp, cfg, today)
    bounds: dict[str, Bounds] = {}
    for entry in tp["periods"]:
        res = resolved[entry["id"]]
        label = describe(parse_spec(entry["spec"]), res, cfg).label
        bounds[entry["id"]] = Bounds(res.start, res.end, label)
    return bounds


def reresolve(tp: dict, cfg: CalendarConfig, today: date) -> tuple[dict, bool]:
    """The object with the rolling periods moved to `today`, and whether any date changed."""
    new = copy.deepcopy(tp)
    changed = False
    resolved = current_resolved(tp, cfg, today)
    for entry in new["periods"]:
        res = resolved[entry["id"]]
        stored = _stored_resolved(res, today)
        if entry["mode"] == "rolling":
            if (entry["resolved"].get("start"), entry["resolved"].get("end")) != (stored["start"], stored["end"]):
                changed = True
            entry["resolved"] = stored
    return new, changed


def is_stale(tp: dict | None, cfg: CalendarConfig, today: date) -> bool:
    """A rolling period whose dates would be different if it were run today (a day, month or year has turned)."""
    if not tp or tp.get("status") != "bound":
        return False
    return reresolve(tp, cfg, today)[1]


def with_binding(tp: dict, *, template: str | None, how: str | None, reason: str | None, warnings: list[str],
                 cfg: CalendarConfig, today: date) -> dict:
    """The object after binding: "bound" with the template, or "unbound" with the reason. `written_for` records the
    ranges the answer's written summary describes (so an edit can say the summary is for the original period)."""
    new = copy.deepcopy(tp)
    resolved = current_resolved(new, cfg, today)
    new["written_for"] = {pid: range_text(res) for pid, res in resolved.items()}
    if template is None:
        new.update(status="unbound", reason=reason or "the SQL does not use the period", sql_template=None,
                   bind={"how": None, "warnings": warnings})
    else:
        new.update(status="bound", reason=None, sql_template=template, bind={"how": how, "warnings": warnings})
    return new


# ── the client's view ────────────────────────────────────────────────────────────────────────────────────────────

def not_editable_reason(tp: dict, chart_config: dict | None) -> str | None:
    """Why the period cannot be edited, or None when it can: only a bound answer with one period whose visual does not
    depend on period labels (groups of period columns, a series of periods)."""
    if tp.get("status") != "bound":
        return "This answer's query does not use the period, so it cannot be changed here."
    if len(tp["periods"]) != 1:
        return "Answers with more than one period cannot be edited yet."
    spec = chart_config or {}
    if spec.get("groups") or spec.get("series_order"):
        return "This answer compares periods side by side, so its period cannot be edited."
    return None


def public_view(tp: dict | None, cfg: CalendarConfig, today: date, chart_config: dict | None = None) -> dict | None:
    """What the client sees (no SQL): names, dates, and whether it can be edited or rolled. The dates are the ones the
    data was last run for (stored), not today's resolution of a rolling period: the numbers on screen are for those."""
    if not tp:
        return None
    resolved = {entry["id"]: _read_resolved(entry["resolved"]) for entry in tp["periods"]}
    periods = []
    for entry in tp["periods"]:
        spec = parse_spec(entry["spec"])
        res = resolved[entry["id"]]
        words = describe(spec, res, cfg)
        periods.append({
            "id": entry["id"], "role": entry["role"], "phrase": entry.get("phrase"),
            "name": words.name, "label": words.label, "range_text": words.range_text,
            "start": _iso(res.start), "end": _iso(res.end), "mode": entry["mode"],
            # a relative period can move with the calendar, a named or custom one cannot
            "can_roll": is_rolling(spec, {p["id"]: is_rolling(parse_spec(p["spec"])) for p in tp["periods"]}),
        })
    reason = not_editable_reason(tp, chart_config)
    first = tp["periods"][0]["id"]
    return {
        "v": VERSION, "status": tp.get("status", "unbound"), "editable": reason is None, "reason": reason,
        "edited": bool(tp.get("edited")), "periods": periods,
        "text_range": periods[0]["range_text"],
        "summary_range": (tp.get("written_for") or {}).get(first),
    }


# ── changing ─────────────────────────────────────────────────────────────────────────────────────────────────────

def _entry(tp: dict, period_id: str) -> dict:
    for entry in tp["periods"]:
        if entry["id"] == period_id:
            return entry
    raise PeriodError("invalid_period", f"There is no period {period_id}.")


def change_period(tp: dict, period_id: str, spec, mode: str | None, cfg: CalendarConfig, today: date) -> dict:
    """The object with period `period_id` set to `spec`. `mode` is "rolling", "fixed" or None (rolling for a relative
    spec, fixed otherwise). Raises PeriodError for a spec that cannot be resolved, a limit, or "rolling" for a spec that
    cannot roll."""
    res = resolve_spec(spec, cfg, today)
    check_limits(res, cfg, today)
    can_roll = is_rolling(spec)
    if mode not in (None, "rolling", "fixed"):
        raise PeriodError("invalid_period", "The mode must be rolling or fixed.")
    if mode == "rolling" and not can_roll:
        raise PeriodError("cannot_roll", "This period names fixed dates, so it cannot keep rolling.")
    final_mode = mode or ("rolling" if can_roll else "fixed")

    new = copy.deepcopy(tp)
    entry = _entry(new, period_id)
    entry.setdefault("original", {"spec": entry["spec"], "mode": entry["mode"], "resolved": entry["resolved"]})
    entry.update(spec=dump_spec(spec), mode=final_mode, resolved=_stored_resolved(res, today))
    new.update(source="user", edited=True)
    return new


def set_mode(tp: dict, period_id: str, mode: str, cfg: CalendarConfig, today: date) -> dict:
    """Freeze a rolling period at its present dates, or let a frozen relative one roll again."""
    entry = _entry(tp, period_id)
    spec = parse_spec(entry["spec"])
    if mode == "rolling" and not is_rolling(spec):
        raise PeriodError("cannot_roll", "This period names fixed dates, so it cannot keep rolling.")
    if mode not in ("rolling", "fixed"):
        raise PeriodError("invalid_period", "The mode must be rolling or fixed.")
    new = copy.deepcopy(tp)
    target = _entry(new, period_id)
    if mode == "rolling":
        target["resolved"] = _stored_resolved(resolve_spec(spec, cfg, today), today)
    target["mode"] = mode
    return new


def reset_period(tp: dict, period_id: str, cfg: CalendarConfig, today: date) -> dict:
    """Back to what the question asked for."""
    new = copy.deepcopy(tp)
    entry = _entry(new, period_id)
    original = entry.pop("original", None)
    if original is None:
        return new
    entry.update(spec=original["spec"], mode=original["mode"], resolved=original["resolved"])
    if entry["mode"] == "rolling":
        entry["resolved"] = _stored_resolved(resolve_spec(parse_spec(entry["spec"]), cfg, today), today)
    if not any("original" in p for p in new["periods"]):
        new.update(source="extracted", edited=False)
    return new


# ── the visual's own period label ────────────────────────────────────────────────────────────────────────────────

def retarget_visual_period(
    chart_config: dict | None, res: Resolved, cfg: CalendarConfig, had_label: bool | None = None,
) -> dict | None:
    """The visual spec with its single `period` label ("FY-27") matching the new dates: the fiscal year or calendar year
    they lie in, or none when they span more than one. `had_label` says whether the visual was written with a period
    label at all (it is dropped while the dates span several years, so the spec on its own cannot say); None = ask the
    spec. A visual that never had one is returned unchanged."""
    had = bool((chart_config or {}).get("period")) if had_label is None else had_label
    if not chart_config or not had or not (res.start and res.end):
        return chart_config
    new: dict[str, Any] = dict(chart_config)
    same_fiscal = fiscal_start_year(cfg, res.start) == fiscal_start_year(cfg, res.end)
    if cfg.fiscal_differs and same_fiscal:
        new["period"] = fiscal_year_label(cfg, fiscal_start_year(cfg, res.start))
    elif res.start.year == res.end.year and not cfg.fiscal_differs:
        new["period"] = str(res.start.year)
    else:
        new.pop("period", None)
    return new
