# app/services/visual/table.py
"""
The table of an answer: its rows, schema and pagination, shaped by the visual spec. Replaces the table half of
ChartTransformer: how a cell is shown follows the column's KIND in the spec (a month number is a month name
because the spec says the column is a month), never the column's name. Pure; standard library only.
"""
import calendar
from datetime import date, datetime
from decimal import Decimal

from .spec import ColumnSpec, VisualSpec
from .compute import _month_number, _quarter_number

# the schema types the table component understands
_SCHEMA_TYPE = {
    "number": "number", "currency": "currency", "percentage": "percentage", "ratio": "ratio",
    "date": "date", "text": "string", "month": "string", "quarter": "string", "year": "string",
}
_NUMERIC_KINDS = ("number", "currency", "percentage", "ratio")


def _json_value(v):
    """A value as JSON can hold it (the rows come straight from the database)."""
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    return v


def _cell(value, kind: str):
    """One cell as the table shows it: '-' for nothing, month / quarter names for those kinds."""
    if value is None:
        return "-"
    if kind == "month":
        m = _month_number(value)
        return calendar.month_abbr[m] if m else _json_value(value)
    if kind == "quarter":
        q = _quarter_number(value)
        return f"Q{q}" if q else _json_value(value)
    return _json_value(value)


def _columns(spec: VisualSpec, rows: list[dict]) -> list[ColumnSpec]:
    """The result's columns in result order, each with its spec (a column the spec lacks is plain text)."""
    names = list(rows[0].keys()) if rows else [c.name for c in spec.columns]
    out = []
    for n in names:
        c = spec.column(n)
        out.append(c if c is not None else ColumnSpec(name=n, role="ignore", kind="text"))
    return out


def _header(c: ColumnSpec) -> str:
    return c.label or c.name.replace("_", " ")


def is_searchable(c: ColumnSpec) -> bool:
    """Search and filters match text, so numeric measures are left out."""
    return c.kind not in _NUMERIC_KINDS


def searchable_columns(spec: VisualSpec) -> list[str]:
    return [c.name for c in spec.columns if is_searchable(c)]


def sortable_columns(spec: VisualSpec) -> list[str]:
    return [c.name for c in spec.columns]


def build_table(spec: VisualSpec, rows: list[dict], pagination: dict | None, *, force_standard_layout: bool = False) -> dict:
    """
    {layout, rows, schema, pagination}. One row is shown as a vertical Metric / Value list, unless that one
    row is only there because a search or sort narrowed a larger result (then the search box must stay).
    """
    pagination = pagination or {"current_page": 1, "page_size": len(rows), "total_rows": len(rows), "total_pages": 1}
    cols = _columns(spec, rows)
    vertical = len(rows) == 1 and not force_standard_layout
    if vertical:
        row = rows[0]
        return {
            "layout": "vertical",
            "rows": [{"metric": _header(c), "value": _cell(row.get(c.name), c.kind), "format": _SCHEMA_TYPE.get(c.kind, "string")} for c in cols],
            "schema": [{"header": "Metric", "accessor": "metric", "type": "string"},
                       {"header": "Value", "accessor": "value", "type": "mixed"}],
            "pagination": pagination,
        }
    return {
        "layout": "standard",
        "rows": [{c.name: _cell(r.get(c.name), c.kind) for c in cols} for r in rows],
        "schema": [{"header": _header(c), "accessor": c.name, "type": _SCHEMA_TYPE.get(c.kind, "string")} for c in cols],
        "pagination": pagination,
    }
