# app/services/visual/profile.py
"""
A profile of a query result, computed from the VALUES only (python types, ranges, distinct counts, ordering).
It is what the LLM is shown next to the column names when it writes the spec, so it can tell an id from a
measure, a month number from a count, a repeating group from a unique name, from evidence and not from
how a column happens to be spelled. Pure; standard library only.
"""
from datetime import date, datetime
from decimal import Decimal

_SAMPLE_LEN = 40


def _is_number(v) -> bool:
    return isinstance(v, (int, float, Decimal)) and not isinstance(v, bool)


def _type_name(values: list) -> str:
    if not values:
        return "empty"
    if all(isinstance(v, bool) for v in values):
        return "boolean"
    if all(isinstance(v, (datetime, date)) for v in values):
        return "date"
    if all(_is_number(v) for v in values):
        return "integer" if all(float(v).is_integer() for v in values) else "decimal"
    if all(isinstance(v, str) for v in values):
        return "text"
    return "mixed"


def _ordering(values: list) -> str | None:
    """'ascending' / 'descending' when the values (in row order) are monotonic, else None."""
    if len(values) < 3:
        return None
    try:
        pairs = list(zip(values, values[1:]))
        if all(a <= b for a, b in pairs) and values[0] != values[-1]:
            return "ascending"
        if all(a >= b for a, b in pairs) and values[0] != values[-1]:
            return "descending"
    except TypeError:
        return None
    return None


def _short(v) -> str:
    s = v.isoformat() if isinstance(v, (datetime, date)) else str(v)
    return s if len(s) <= _SAMPLE_LEN else s[: _SAMPLE_LEN - 1] + "…"


def profile_columns(rows: list[dict], sample: int = 3) -> list[dict]:
    """One entry per column, in result order."""
    if not rows:
        return []
    out = []
    total = len(rows)
    for name in rows[0].keys():
        values = [r.get(name) for r in rows]
        present = [v for v in values if v is not None]
        distinct: list = []
        seen = set()
        for v in present:
            key = v if isinstance(v, (str, int, float, Decimal, bool, date, datetime)) else repr(v)
            if key not in seen:
                seen.add(key)
                distinct.append(v)
        kind = _type_name(present)
        entry = {
            "name": name,
            "type": kind,
            "nulls": total - len(present),
            "distinct": len(distinct),
            "repeats": len(distinct) < len(present),        # some value appears in more than one row
            "samples": [_short(v) for v in distinct[:sample]],
        }
        if kind in ("integer", "decimal"):
            entry["min"] = min(float(v) for v in present)
            entry["max"] = max(float(v) for v in present)
        order = _ordering(present) if kind in ("integer", "decimal", "date") else None
        if order:
            entry["ordering"] = order
        out.append(entry)
    return out


def profile_text(rows: list[dict]) -> str:
    """The profile as compact lines for a prompt."""
    lines = [f"{len(rows)} rows."]
    for p in profile_columns(rows):
        bits = [f"type={p['type']}", f"distinct={p['distinct']}", f"nulls={p['nulls']}"]
        if p["repeats"]:
            bits.append("values repeat across rows")
        if "min" in p:
            bits.append(f"range={p['min']:g}..{p['max']:g}")
        if "ordering" in p:
            bits.append(f"{p['ordering']} in row order")
        bits.append("samples=" + ", ".join(p["samples"]))
        lines.append(f"- {p['name']}: " + "; ".join(bits))
    return "\n".join(lines)
