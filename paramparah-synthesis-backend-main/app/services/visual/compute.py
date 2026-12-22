# app/services/visual/compute.py
"""
Facts: the exact numbers behind an answer's visual, computed from a visual spec (what the result means,
see spec.py) and the real rows. A pure function: no LLM, no I/O, standard library only.

  compute_facts(spec, rows, ctx) -> {"version": 2, "format": ..., ...} | None

Every decision that used to be guessed from a column's NAME comes from the spec instead: whether a measure
can be added up (aggregation), whether more is good news (polarity), which columns are the same measure in
different periods (groups), what the time axis is (kind / time_grain). There are no caps: everything in the
rows is returned; how much of it fits on screen is the UI's concern. The only outside knowledge used is
calendar arithmetic (month names, quarters, week numbers).

Returns None when no trustworthy visual can be built (the caller then shows the table only). Never raises.
"""
import calendar
import logging
import math
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal

from .spec import MEASURE_KINDS, TIME_KINDS, ColumnSpec, VisualSpec

log = logging.getLogger(__name__)

FACTS_VERSION = 2


@dataclass(frozen=True)
class Context:
    """What the host knows about "now" and about the result."""
    as_of: date                                  # today, in the host's timezone
    current_period: str | None = None            # the host's label of the current period ("2026-27"), if it has one
    total_rows: int | None = None                # the true row count when `rows` is only a page of it


# --------------------------------------------------------------------------
# value helpers
# --------------------------------------------------------------------------

_MONTH_NUMBER = {name.lower(): i for i, name in enumerate(calendar.month_name) if name}
_MONTH_NUMBER.update({name.lower(): i for i, name in enumerate(calendar.month_abbr) if name})


def _num(v) -> float | None:
    """A finite float for int/float/Decimal; None for anything else (bool, None, str, NaN, inf)."""
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float, Decimal)):
        f = float(v)
        return f if math.isfinite(f) else None
    return None


def _round(v: float | None, n: int = 2) -> float | None:
    return None if v is None else round(v, n)


def _pct(part: float, whole: float) -> float | None:
    return None if whole == 0 else round(part / whole * 100.0, 2)


def _as_int(v) -> int | None:
    n = _num(v)
    if n is not None and n.is_integer():
        return int(n)
    if isinstance(v, str) and v.strip().isdigit():
        return int(v.strip())
    return None


def _month_number(v) -> int | None:
    """1-12 from a month number or a month name."""
    n = _as_int(v)
    if n is not None:
        return n if 1 <= n <= 12 else None
    if isinstance(v, str):
        return _MONTH_NUMBER.get(v.strip().lower())
    return None


def _quarter_number(v) -> int | None:
    n = _as_int(v)
    if n is None and isinstance(v, str):
        s = v.strip()
        n = _as_int(s[1:]) if s[:1] in ("Q", "q") else None       # "Q3"
    return n if n is not None and 1 <= n <= 4 else None


def _as_date(v) -> date | None:
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    if isinstance(v, str):
        try:
            return date.fromisoformat(v[:10])
        except ValueError:
            return None
    return None


def _part(value, kind: str) -> str | None:
    """One piece of a row label, shown by the column's kind."""
    if value is None:
        return None
    if kind == "month":
        m = _month_number(value)
        return calendar.month_name[m] if m else str(value)
    if kind == "quarter":
        q = _quarter_number(value)
        return f"Q{q}" if q else str(value)
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value)


def _row_label(row: dict, cols: list[ColumnSpec]) -> str:
    """The row's label from its label / time columns; each word once ("2026 April April" is "2026 April")."""
    parts: list[str] = []
    for c in cols:
        p = _part(row.get(c.name), c.kind)
        if p is not None and p.lower() not in {x.lower() for x in parts}:
            parts.append(p)
    return " ".join(parts) if parts else "Unassigned"


def _axis_cols(rows: list[dict], cols: list[ColumnSpec]) -> list[ColumnSpec]:
    """
    The columns that label a point on an axis. A part that is the same on every row says nothing there (the
    "2026" in "2026 April", "2026 May", ...): left out, so the host never has to tidy labels by their text.
    """
    if len(cols) < 2 or len(rows) < 2:
        return cols
    varying = [c for c in cols if len({str(r.get(c.name)) for r in rows}) > 1]
    return varying or cols


def _metric(c: ColumnSpec, label: str | None = None) -> dict:
    return {
        "key": c.name,
        "label": label or c.label or c.name.replace("_", " "),
        "kind": c.kind if c.kind in MEASURE_KINDS else "number",
        "aggregation": c.aggregation or "sum",
        "polarity": c.polarity,
    }


def _change(first: float, last: float) -> tuple[float, float | None, str]:
    """(delta, delta_pct, direction) going from `first` to `last`."""
    delta = last - first
    pct = None if first == 0 else _round(delta / abs(first) * 100.0)
    return round(delta, 4), pct, ("up" if delta > 0 else "down" if delta < 0 else "flat")


# --------------------------------------------------------------------------
# is the last bucket of the time axis the one still running?
# --------------------------------------------------------------------------

def _norm(label) -> str:
    """A period label compared by its letters and digits only (case and punctuation do not matter)."""
    return "".join(ch for ch in str(label).lower() if ch.isalnum())


def _same_period(label, ctx: Context) -> bool:
    """Is a period label the host's current period (or the current calendar year)? 'Y26' equals 'y-26'."""
    if label is None:
        return False
    accepted = {str(ctx.as_of.year)}
    if ctx.current_period:
        accepted.add(_norm(ctx.current_period))
    return _norm(label) in accepted


def _date_current(d: date, grain: str | None, as_of: date) -> bool:
    if grain == "month":
        return (d.year, d.month) == (as_of.year, as_of.month)
    if grain == "quarter":
        return (d.year, (d.month - 1) // 3) == (as_of.year, (as_of.month - 1) // 3)
    if grain == "year":
        return d.year == as_of.year
    if grain == "week":
        return d.isocalendar()[:2] == as_of.isocalendar()[:2]
    return d == as_of                                              # day, or not said: only today's bucket


def _period_current(spec: VisualSpec, row: dict, x_cols: list[ColumnSpec], period_value, ctx: Context) -> bool:
    """A month or a quarter has no year of its own: which period is the row in, and is that the current one?"""
    for c in x_cols:
        if c.kind == "year":
            y = _as_int(row.get(c.name))
            if y is not None:
                return y == ctx.as_of.year                         # a calendar year decides
    candidate = period_value
    if candidate is None:
        series = spec.by_role("series")
        if series and spec.series_order is not None:
            candidate = row.get(series[0].name)
    if candidate is None:
        candidate = spec.period
    return _same_period(candidate, ctx)


def _bucket_running(spec: VisualSpec, row: dict, x_cols: list[ColumnSpec], period_value, ctx: Context) -> bool:
    """Conservative: True only when the row's bucket is clearly the one `as_of` falls in."""
    for c in x_cols:
        if c.kind == "date":
            d = _as_date(row.get(c.name))
            if d is not None:
                return _date_current(d, spec.time_grain, ctx.as_of)
    for c in x_cols:
        if c.kind == "month":
            m = _month_number(row.get(c.name))
            if m is None or m != ctx.as_of.month:
                return False
            return _period_current(spec, row, x_cols, period_value, ctx)
        if c.kind == "quarter":
            q = _quarter_number(row.get(c.name))
            if q is None or q != (ctx.as_of.month - 1) // 3 + 1:
                return False
            return _period_current(spec, row, x_cols, period_value, ctx)
    for c in x_cols:
        if c.kind == "year":
            y = _as_int(row.get(c.name))
            return y is not None and y == ctx.as_of.year
    return False


# --------------------------------------------------------------------------
# layouts
# --------------------------------------------------------------------------

def _measures(spec: VisualSpec) -> list[ColumnSpec]:
    return spec.by_role("measure")


def _x_cols(spec: VisualSpec) -> list[ColumnSpec]:
    return spec.by_role("label", "time")


def _metrics(spec, rows, ctx):
    """ONE row of KPIs: a tile each."""
    if len(rows) != 1:
        return None
    tiles = []
    for c in _measures(spec):
        v = _num(rows[0].get(c.name))
        if v is not None:
            tiles.append({**_metric(c), "value": v})
    if not tiles:
        return None
    return {"format": "answer", "tiles": tiles, "_drawn": {t["key"] for t in tiles}}


def _ranking(spec, rows, ctx):
    measures = _measures(spec)
    labels_cols = spec.by_role("label") or _x_cols(spec)
    if len(rows) < 2 or not measures or not labels_cols:
        return None
    primary = spec.column(spec.rank_by) if spec.rank_by else measures[0]
    if primary is None:
        return None
    vals = [_num(r.get(primary.name)) for r in rows]
    if any(v is None for v in vals) or any(v < 0 for v in vals):
        return None
    top = max(vals)
    if top <= 0:
        return None
    order = "desc" if vals[0] >= vals[-1] else "asc"
    extras = [c for c in measures if c.name != primary.name and all(_num(r.get(c.name)) is not None for r in rows)]
    items = []
    for i, (row, v) in enumerate(zip(rows, vals), start=1):
        item = {"rank": i, "label": _row_label(row, labels_cols), "value": v, "pct_of_max": _pct(v, top)}
        if extras:
            item["extras"] = [{**_metric(c), "value": _num(row.get(c.name))} for c in extras]
        items.append(item)
    gap = None
    if order == "desc" and vals[1] > 0:
        gap = _round((vals[0] - vals[1]) / vals[1] * 100.0)
    return {
        "format": "ranking", "metric": _metric(primary), "order": order, "items": items,
        "shown": len(items), "total": max(ctx.total_rows or 0, len(rows)), "gap_to_next_pct": gap,
        "_drawn": {primary.name, *(c.name for c in extras)},
    }


def _trend_series(c: ColumnSpec, rows, labels: list[str], running: bool) -> dict | None:
    vals = [_num(r.get(c.name)) for r in rows]
    if any(v is None for v in vals):
        return None
    points = [{"label": l, "value": v, "in_progress": bool(running and i == len(rows) - 1)}
              for i, (l, v) in enumerate(zip(labels, vals))]
    complete = [p for p in points if not p["in_progress"]]
    out = {"metric": _metric(c), "points": points, "peak": None, "low": None, "change": None}
    if len(complete) >= 2:
        peak = max(complete, key=lambda p: p["value"])
        low = min(complete, key=lambda p: p["value"])
        out["peak"] = {"label": peak["label"], "value": peak["value"]}
        out["low"] = {"label": low["label"], "value": low["value"]}
        first, last = complete[0], complete[-1]
        out["change"] = {"from": first["label"], "to": last["label"],
                         "pct": None if first["value"] == 0 else _round((last["value"] - first["value"]) / abs(first["value"]) * 100.0)}
    return out


def _trend_single(spec, rows, ctx):
    """One series per measure, all over the same buckets, each drawn on its own scale."""
    x_cols = _x_cols(spec)
    measures = _measures(spec)
    if len(rows) < 2 or not x_cols or not measures:
        return None
    label_cols = _axis_cols(rows, x_cols)
    labels = [_row_label(r, label_cols) for r in rows]
    if len(set(labels)) != len(labels):
        return None
    running = _bucket_running(spec, rows[-1], x_cols, None, ctx)
    series = [s for s in (_trend_series(c, rows, labels, running) for c in measures) if s]
    if not series:
        return None
    return {"format": "trend", "in_progress": labels[-1] if running else None, "series": series,
            "_drawn": {s["metric"]["key"] for s in series}}


# ---- the same measures over several periods ("this year against last") ----

@dataclass
class _Measure:
    column: ColumnSpec                      # its spec (kind, aggregation, polarity)
    label: str
    series: dict                            # period -> [value | None] per bucket
    members: list[str]                      # the result columns behind it


@dataclass
class _Matrix:
    labels: list[str]                       # the buckets, in order
    periods: list[str]                      # oldest first
    measures: list[_Measure]
    x_cols: list[ColumnSpec]
    rows_by_bucket: list[dict]              # a row per bucket, to read its time columns


def _wide_matrix(spec: VisualSpec, rows) -> _Matrix | None:
    """One column per period for each measure."""
    x_cols = _x_cols(spec)
    label_cols = _axis_cols(rows, x_cols)
    labels = [_row_label(r, label_cols) for r in rows]
    if len(set(labels)) != len(labels):
        return None
    periods = [m.period for m in spec.groups[0].members]
    measures = []
    for g in spec.groups:
        cols = [m.column for m in g.members]
        rep = spec.column(cols[0])
        if rep is None:
            return None
        series = {m.period: [_num(r.get(m.column)) for r in rows] for m in g.members}
        measures.append(_Measure(rep, g.label, series, cols))
    return _Matrix(labels, periods, measures, x_cols, list(rows))


def _long_matrix(spec: VisualSpec, rows) -> _Matrix | None:
    """One row per (bucket, period): a `series` column says which period a row belongs to."""
    series_col = spec.by_role("series")[0]
    x_cols = [c for c in _x_cols(spec)]
    row_periods = [None if r.get(series_col.name) is None else str(r.get(series_col.name)) for r in rows]
    if any(p is None for p in row_periods):
        return None
    periods = list(spec.series_order) if spec.series_order else list(dict.fromkeys(row_periods))
    cells: dict = {}
    labels: list[str] = []
    label_cols = _axis_cols(rows, x_cols)
    for r, p in zip(rows, row_periods):
        lab = _row_label(r, label_cols)
        if lab not in labels:
            labels.append(lab)
        if (p, lab) in cells:
            return None                                              # two rows for one bucket and period
        cells[(p, lab)] = r
    if sum(1 for lab in labels if sum((p, lab) in cells for p in periods) >= 2) < 2:
        return None                                                  # the periods do not lie over each other
    grouped = spec.grouped_columns()
    measures = []
    for c in _measures(spec):
        if c.name in grouped:
            continue
        series = {p: [_num(cells[(p, lab)].get(c.name)) if (p, lab) in cells else None for lab in labels] for p in periods}
        measures.append(_Measure(c, c.label or c.name.replace("_", " "), series, [c.name]))
    bucket_rows = [next(cells[(p, lab)] for p in reversed(periods) if (p, lab) in cells) for lab in labels]
    return _Matrix(labels, periods, measures, x_cols, bucket_rows)


def _periods_matrix(spec, rows) -> _Matrix | None:
    if spec.groups:
        return _wide_matrix(spec, rows)
    if spec.by_role("series") and spec.series_order is not None:
        return _long_matrix(spec, rows)
    return None


def _overlay(spec, mx: _Matrix, ctx):
    """
    Several periods of the same measures over the same buckets: a line per period for each measure, and what
    the newest period did against the oldest. Needs the whole result (a truncated one would make totals and
    "higher in N months" wrong).
    """
    labels, periods, n = mx.labels, mx.periods, len(mx.labels)
    old_p, new_p = periods[0], periods[-1]
    if n < 2 or not mx.measures:
        return None
    # A table often has zero rows for buckets that have not happened: the newest period stops at its last real one.
    live = [i for i in range(n) if any((m.series[new_p][i] not in (None, 0)) for m in mx.measures)]
    if not live:
        return None
    last_live = live[-1]
    for m in mx.measures:
        m.series[new_p] = [v if i <= last_live else None for i, v in enumerate(m.series[new_p])]
    running = _bucket_running(spec, mx.rows_by_bucket[last_live], mx.x_cols, new_p, ctx)
    running_idx = last_live if running else -1

    out, compared = [], set()
    for m in mx.measures:
        old, new = m.series[old_p], m.series[new_p]
        if all(v is None for v in old) or all(v is None for v in new):
            continue
        idx = [i for i in range(n) if i != running_idx and old[i] is not None and new[i] is not None]
        ahead = {"months": len(idx), "newer": sum(1 for i in idx if new[i] > old[i])} if idx else None
        change = None
        if idx:
            compared.update(idx)
            if (m.column.aggregation or "sum") == "sum":
                a, b = sum(old[i] for i in idx), sum(new[i] for i in idx)
                basis = "total"
                where = labels[idx[0]] if len(idx) == 1 else f"{labels[idx[0]]}–{labels[idx[-1]]}"
            else:
                a, b = old[idx[-1]], new[idx[-1]]
                basis, where = "latest", labels[idx[-1]]
            change = {"basis": basis, "label": where, "from": old_p, "to": new_p,
                      "delta": round(b - a, 4), "pct": _round((b - a) / a * 100.0) if a > 0 else None}
        out.append({
            "metric": _metric(m.column, m.label),
            "series": [{"period": p, "values": m.series[p]} for p in periods],
            "change": change, "ahead": ahead,
        })
    if not out:
        return None
    rng = {"from": labels[min(compared)], "to": labels[max(compared)], "months": len(compared)} if compared else None
    return {
        "format": "trend", "layout": "overlay", "labels": labels, "periods": periods, "grain": spec.time_grain,
        "in_progress": labels[last_live] if running else None, "range": rng, "measures": out,
        "_drawn": {c for m in mx.measures for c in m.members},
    }


def _grouped(spec, mx: _Matrix, ctx):
    """Categories x periods for ONE measure ("sales by region, last year against this year")."""
    if len(mx.labels) < 2 or not mx.measures:
        return None
    m = mx.measures[0]
    is_time = True                                                   # `groups` / `series_order` are periods by definition
    cats = []
    for i, lab in enumerate(mx.labels):
        values = [m.series[p][i] for p in mx.periods]
        if all(v is None for v in values):
            continue
        entry = {"label": lab, "values": values, "delta": None, "delta_pct": None}
        if is_time and values[0] is not None and values[-1] is not None:
            entry["delta"], entry["delta_pct"], _ = _change(values[0], values[-1])
        cats.append(entry)
    if len(cats) < 2:
        return None
    cats.sort(key=lambda c: max((v for v in c["values"] if v is not None), default=0), reverse=True)
    return {"format": "comparison", "layout": "grouped", "metric": _metric(m.column, m.label), "series": mx.periods,
            "categories": cats, "is_time": is_time, "more": 0, "_drawn": set(m.members)}


def _periods_layout(spec, rows, ctx):
    """A trend or a comparison across periods: lines over a time axis, or bars over categories."""
    complete = not (ctx.total_rows and ctx.total_rows > len(rows))
    if not complete:
        return None
    mx = _periods_matrix(spec, rows)
    if mx is None:
        return None
    if any(c.kind in TIME_KINDS for c in mx.x_cols):
        return _overlay(spec, mx, ctx)
    return _grouped(spec, mx, ctx)


# A line needs this many points on the time axis; fewer are put side by side as a comparison (the response-format
# guard makes the same call for the format, and the client draws a trend from this many points).
MIN_TREND_POINTS = 3


def _trend(spec, rows, ctx):
    if spec.groups or spec.by_role("series"):
        return _periods_layout(spec, rows, ctx)
    if len(rows) < MIN_TREND_POINTS:
        return _comparison_measures(spec, rows, ctx)
    return _trend_single(spec, rows, ctx)


def _comparison_measures(spec, rows, ctx):
    """Entities (periods, stores, ...) one per row, measures as columns: a card per measure."""
    x_cols = _x_cols(spec)
    measures = _measures(spec)
    if len(rows) < 2 or not x_cols or not measures:
        return None
    label_cols = _axis_cols(rows, x_cols)
    labels = [_row_label(r, label_cols) for r in rows]
    if len(set(labels)) != len(labels):
        return None
    is_time = any(c.kind in TIME_KINDS for c in x_cols)
    # Over time, the last bucket may still be running: its figure is not like for like with the finished ones.
    running = is_time and _bucket_running(spec, rows[-1], x_cols, None, ctx)
    out = []
    for c in measures:
        values = [_num(r.get(c.name)) for r in rows]
        if any(v is None for v in values):
            continue
        delta, pct, direction = _change(values[0], values[-1])
        steps = [None] + [None if values[i - 1] == 0 else _round((values[i] - values[i - 1]) / abs(values[i - 1]) * 100.0)
                          for i in range(1, len(values))]
        out.append({**_metric(c), "values": values, "delta": delta, "delta_pct": pct, "direction": direction, "steps_pct": steps})
    if not out:
        return None
    return {"format": "comparison", "layout": "measures", "entities": labels, "measures": out, "is_time": is_time,
            "in_progress": labels[-1] if running else None, "_drawn": {m["key"] for m in out}}


def _comparison(spec, rows, ctx):
    if spec.groups or (spec.by_role("series") and spec.series_order is not None):
        return _periods_layout(spec, rows, ctx)
    return _comparison_measures(spec, rows, ctx)


def _breakdown(spec, rows, ctx):
    """The parts of a whole: each row's share of the total of an additive measure."""
    measures = _measures(spec)
    labels_cols = spec.by_role("label") or _x_cols(spec)
    if len(rows) < 2 or not measures or not labels_cols:
        return None
    if ctx.total_rows and ctx.total_rows > len(rows):               # truncated: shares would be wrong
        return None
    primary = spec.column(spec.rank_by) if spec.rank_by else measures[0]
    if primary is None or (primary.aggregation or "sum") != "sum":   # shares of an average or a rate mean nothing
        return None
    vals = [_num(r.get(primary.name)) for r in rows]
    if any(v is None for v in vals) or any(v < 0 for v in vals):
        return None
    total = sum(vals)
    if total <= 0:
        return None
    ranked = sorted(zip((_row_label(r, labels_cols) for r in rows), vals), key=lambda t: t[1], reverse=True)
    return {
        "format": "breakdown", "metric": _metric(primary),
        "items": [{"label": l, "value": v, "share_pct": _pct(v, total)} for l, v in ranked],
        "total": total, "top_share_pct": _pct(ranked[0][1], total),
        "top3_share_pct": _pct(sum(v for _, v in ranked[:3]), total) if len(ranked) > 3 else None,
        "_drawn": {primary.name},
    }


_BUILDERS = {
    "metrics": _metrics,
    "ranking": _ranking,
    "trend": _trend,
    "comparison": _comparison,
    "breakdown": _breakdown,
}


def compute_facts(spec: VisualSpec, rows: list[dict] | None, ctx: Context) -> dict | None:
    """The facts for the spec's layout, or None (the answer then shows its table only)."""
    try:
        if not rows or not isinstance(rows[0], dict):
            return None
        builder = _BUILDERS.get(spec.layout)
        if builder is None:                                          # table_only
            return None
        body = builder(spec, rows, ctx)
        if not body:
            return None
        drawn = body.pop("_drawn", set())
        fmt = body.pop("format")
        omitted = [c.label or c.name.replace("_", " ") for c in _measures(spec) if c.name not in drawn]
        if omitted:
            body["omitted_metrics"] = omitted                        # named, never dropped silently
        return {"version": FACTS_VERSION, "format": fmt, **body}
    except Exception as e:                                           # never break an answer over a decoration
        log.warning("compute_facts(%s) failed, no facts: %s: %s", getattr(spec, "layout", "?"), type(e).__name__, e)
        return None
