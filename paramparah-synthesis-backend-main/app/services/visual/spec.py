# app/services/visual/spec.py
"""
The visual spec: a small, declarative description of what a query result MEANS, written by the LLM (see
app.services.visual.generate) and checked by code against the real rows (validate_spec). Everything the
facts engine used to guess from column names (is this a rate or an additive measure? is it a time axis?
which columns are the same measure in different periods?) is stated here instead.

The spec says nothing about numbers. Code computes every figure from the spec and the rows
(app.services.visual.compute), so the figures are exact and a refresh needs no LLM call: the spec is
stored with the answer and re-applied to fresh rows.

Standard library + pydantic only.
"""
from decimal import Decimal
from itertools import groupby
from typing import Literal

from pydantic import BaseModel, Field

SPEC_VERSION = 2

Role = Literal["label", "measure", "time", "series", "ignore"]
Kind = Literal["number", "currency", "percentage", "ratio", "text", "date", "month", "quarter", "year"]
Aggregation = Literal["sum", "average", "rate"]
Polarity = Literal["higher_better", "lower_better", "neutral"]
Layout = Literal["metrics", "ranking", "trend", "comparison", "breakdown", "table_only"]
Grain = Literal["day", "week", "month", "quarter", "year"]

MEASURE_KINDS = ("number", "currency", "percentage", "ratio")
TIME_KINDS = ("date", "month", "quarter", "year")


class ColumnSpec(BaseModel):
    name: str = Field(description="The EXACT column name as it appears in the SQL result (case-sensitive).")
    label: str | None = Field(
        default=None,
        description=(
            "A short, friendly display name for the column (e.g. 'Net Sales'). Omit to show the column name. "
            "Keep every number the column name carries (a range, a band, a threshold, a year, a period), worded as a reader would say it. "
            "Never replace such numbers with a generic word (a 'lower band', a 'second tier')."
        ),
    )
    role: Role = Field(description=(
        "label: names the thing in each row (a store, a region, a campaign). "
        "measure: a numeric value that is drawn and compared. "
        "time: the time axis (a date, a month, a quarter, a year). "
        "series: a column that splits the rows into periods or groups to compare side by side (a financial year, a plan). "
        "ignore: not drawn (ids, helper columns). The table still shows it."
    ))
    kind: Kind = Field(description=(
        "How the values are shown. Measures: number (counts, quantities), currency (money), percentage (already 0-100, e.g. 25.5), "
        "ratio (a fraction 0.0-1.0). Others: text (names, ids, codes: NEVER abbreviated), date (a date or timestamp), "
        "month (a calendar month: 1-12 or a month name), quarter (1-4), year (2026). Years and ids are never number."
    ))
    aggregation: Aggregation | None = Field(
        default=None,
        description=(
            "MEASURES ONLY: how the value combines across rows or periods. sum: an amount or count that can be added up (sales, units, orders). "
            "average: an average or per-unit value that must never be added up (average price, spend per head). "
            "rate: a percentage or ratio of two quantities (conversion rate, margin %, utilisation)."
        ),
    )
    polarity: Polarity = Field(
        default="neutral",
        description=(
            "MEASURES ONLY: higher_better (sales, growth), lower_better (cost, churn, refunds), or neutral when more is neither good nor bad. "
            "Decides whether an increase is shown as good news."
        ),
    )


class PeriodMember(BaseModel):
    period: str = Field(description="The period this column holds, e.g. '2025-26' or '2025'.")
    column: str = Field(description="The EXACT column name holding that period's value.")


class PeriodGroup(BaseModel):
    label: str = Field(description="The measure these columns share, without the period (e.g. 'Orders').")
    members: list[PeriodMember] = Field(
        description="One entry per period, OLDEST FIRST. Every group must list the same periods in the same order."
    )


class VisualSpec(BaseModel):
    version: Literal[2] = Field(default=2, description="Always 2.")
    title: str = Field(description="A concise 4-6 word title for the answer. It must match the data actually returned (a 'Top 100' question that returned 50 rows is 'Top 50').")
    layout: Layout = Field(description=(
        "How the answer is drawn. "
        "metrics: ONE row of KPIs shown as tiles. "
        "ranking: entities ordered by a measure (top stores). "
        "trend: measures over a time axis, or the same measures over time for several periods side by side (this year against last). "
        "comparison: entities or periods side by side across measures. "
        "breakdown: parts of a whole (only for an additive measure). "
        "table_only: nothing suits a visual (a plain list of records, or too many unrelated columns)."
    ))
    columns: list[ColumnSpec] = Field(description="One entry for EVERY column of the SQL result, in the SQL order.")
    groups: list[PeriodGroup] = Field(
        default_factory=list,
        description="Only when one measure is spread over several columns, one per period (e.g. 'Sales 2025' and 'Sales 2026'). Each member column must also be listed in `columns` as a measure.",
    )
    series_order: list[str] | None = Field(
        default=None,
        description="Only when a `series` column holds periods: its distinct values, OLDEST FIRST.",
    )
    rank_by: str | None = Field(default=None, description="For `ranking` or `breakdown`: the measure column the rows are ordered by / split by. Omit to use the first measure.")
    time_grain: Grain | None = Field(default=None, description="The size of one bucket on the time axis (day, week, month, quarter, year), when there is a time axis.")
    period: str | None = Field(
        default=None,
        description="The single period the whole result is about when the SQL filters on one (e.g. '2026-27' or '2026'). Omit otherwise.",
    )

    # ---- helpers (not part of the LLM schema) ----

    def column(self, name: str) -> ColumnSpec | None:
        return next((c for c in self.columns if c.name == name), None)

    def by_role(self, *roles: str) -> list[ColumnSpec]:
        return [c for c in self.columns if c.role in roles]

    def grouped_columns(self) -> set[str]:
        return {m.column for g in self.groups for m in g.members}


# --------------------------------------------------------------------------
# validation against the real rows
# --------------------------------------------------------------------------

def _is_number(v) -> bool:
    return isinstance(v, (int, float, Decimal)) and not isinstance(v, bool)


def validate_spec(spec: VisualSpec, rows: list[dict]) -> list[str]:
    """
    Problems in the spec, as plain sentences the LLM can act on (they are fed back to it for one repair).
    Empty list = the spec is consistent with the data. Checks structure and types only; it never judges what
    a column "means".
    """
    errors: list[str] = []
    if not rows or not isinstance(rows[0], dict):
        return ["There are no rows to check the spec against."]
    present = list(rows[0].keys())

    names = [c.name for c in spec.columns]
    for n in names:
        if n not in present:
            errors.append(f"Column '{n}' is not in the result. The result columns are: {', '.join(present)}.")
    for n in {n for n in names if names.count(n) > 1}:
        errors.append(f"Column '{n}' is listed more than once.")
    for n in present:
        if n not in names:
            errors.append(f"Result column '{n}' is missing from `columns`: list every column.")

    for c in spec.columns:
        if c.name not in present:
            continue
        values = [r.get(c.name) for r in rows if r.get(c.name) is not None]
        if c.role == "measure":
            if c.kind not in MEASURE_KINDS:
                errors.append(f"Measure '{c.name}' has kind '{c.kind}': a measure is number, currency, percentage or ratio.")
            if values and not all(_is_number(v) for v in values):
                errors.append(f"Measure '{c.name}' holds non-numeric values: it cannot be a measure.")
            if not values:
                errors.append(f"Measure '{c.name}' has no values in any row.")
            if c.aggregation is None:
                errors.append(f"Measure '{c.name}' needs an `aggregation` (sum, average or rate).")
        elif c.role == "time" and c.kind not in TIME_KINDS:
            errors.append(f"Time column '{c.name}' has kind '{c.kind}': use date, month, quarter or year.")
        elif c.kind in MEASURE_KINDS and c.role != "measure" and c.role != "ignore":
            errors.append(f"Column '{c.name}' has a numeric kind but role '{c.role}': only measures are numeric.")

    measures = {c.name for c in spec.by_role("measure")}
    for g in spec.groups:
        periods = [m.period for m in g.members]
        if len(g.members) < 2:
            errors.append(f"Group '{g.label}' needs at least two period columns.")
        if len(set(periods)) != len(periods):
            errors.append(f"Group '{g.label}' repeats a period.")
        for m in g.members:
            if m.column not in present:
                errors.append(f"Group '{g.label}': column '{m.column}' is not in the result.")
            elif m.column not in measures:
                errors.append(f"Group '{g.label}': column '{m.column}' must be listed in `columns` as a measure.")
    if len(spec.groups) > 1:
        first = [m.period for m in spec.groups[0].members]
        for g in spec.groups[1:]:
            if [m.period for m in g.members] != first:
                errors.append(f"Group '{g.label}' must list the same periods in the same order as group '{spec.groups[0].label}'.")
    members = [m.column for g in spec.groups for m in g.members]
    if len(set(members)) != len(members):
        errors.append("A column is a member of more than one group.")

    series_cols = spec.by_role("series")
    if len(series_cols) > 1:
        errors.append("At most one column can have the role `series`.")
    if spec.series_order is not None:
        if not series_cols:
            errors.append("`series_order` is only for a `series` column; there is none.")
        elif series_cols[0].name in present:
            distinct = []
            for r in rows:
                v = r.get(series_cols[0].name)
                if v is not None and str(v) not in distinct:
                    distinct.append(str(v))
            if sorted(spec.series_order) != sorted(distinct):
                errors.append(f"`series_order` must list exactly the distinct values of '{series_cols[0].name}': {', '.join(distinct)}.")
    if spec.rank_by is not None and spec.rank_by not in measures:
        errors.append(f"`rank_by` '{spec.rank_by}' must be a measure column.")

    errors += _layout_errors(spec, rows, measures)
    return errors


def _layout_errors(spec: VisualSpec, rows: list[dict], measures: set[str]) -> list[str]:
    layout, n = spec.layout, len(rows)
    out: list[str] = []
    if layout == "table_only":
        return out
    if not measures:
        return [f"Layout '{layout}' needs at least one measure; there is none."]
    x_cols = spec.by_role("label", "time")
    if layout == "metrics" and n != 1:
        out.append(f"Layout 'metrics' is for ONE row of KPIs; the result has {n} rows.")
    if layout in ("ranking", "breakdown", "comparison") and n < 2:
        out.append(f"Layout '{layout}' needs at least two rows; the result has {n}.")
    if layout in ("ranking", "breakdown") and not spec.by_role("label"):
        out.append(f"Layout '{layout}' needs a `label` column naming each row.")
    if layout == "breakdown":
        primary = spec.rank_by or next((c.name for c in spec.columns if c.role == "measure"), None)
        col = spec.column(primary) if primary else None
        if col is not None and col.aggregation != "sum":
            out.append(f"Layout 'breakdown' splits an additive measure into shares: '{col.name}' has aggregation '{col.aggregation}', not 'sum'.")
    if layout == "trend":
        overlay = bool(spec.groups) or bool(spec.by_role("series"))
        if n < 2:
            out.append(f"Layout 'trend' needs at least two rows; the result has {n}.")
        if not overlay and not spec.by_role("time"):
            out.append("Layout 'trend' needs a `time` column (or period `groups` / a `series` column to compare periods).")
        if overlay and not x_cols:
            out.append("Comparing periods over time needs a `time` (or `label`) column for the buckets.")
    return out


# --------------------------------------------------------------------------
# labels must not hide what a column counts
# --------------------------------------------------------------------------

def _numbers(text: str) -> list[str]:
    """The runs of digits in a text, in order ('x_0_100' -> ['0', '100'])."""
    return ["".join(chars) for is_digit, chars in groupby(text, key=str.isdigit) if is_digit]


def drop_labels_without_numbers(spec: VisualSpec) -> list[str]:
    """
    A label that leaves out EVERY number of its column's name (a range column called 'lower band') hides what the
    column counts: the reader cannot tell which rows are in it. Such a label is dropped, so the
    column name shows; a label that keeps at least one number is the model's friendlier wording and stays.
    Returns the names of the columns whose label was dropped.
    """
    dropped: list[str] = []
    for c in spec.columns:
        if c.label and _numbers(c.name) and not _numbers(c.label):
            c.label = None
            dropped.append(c.name)
    return dropped


# --------------------------------------------------------------------------
# stored specs
# --------------------------------------------------------------------------

def is_v2_config(chart_config) -> bool:
    """Is a stored `chart_config` a visual spec (and not the older chart configuration)?"""
    return isinstance(chart_config, dict) and chart_config.get("version") == SPEC_VERSION


def load_spec(chart_config) -> "VisualSpec | None":
    """The VisualSpec stored in a message / pinned visual, or None when it holds an older config."""
    if not is_v2_config(chart_config):
        return None
    try:
        return VisualSpec.model_validate(chart_config)
    except Exception:
        return None


# --------------------------------------------------------------------------
# the spec that needs no LLM: a table only
# --------------------------------------------------------------------------

def _kind_of_values(values: list) -> Kind:
    sample = [v for v in values if v is not None]
    if sample and all(_is_number(v) for v in sample):
        return "number"
    if sample and all(hasattr(v, "isoformat") for v in sample):
        return "date"
    return "text"


def table_only_spec(rows: list[dict], title: str = "Results") -> VisualSpec:
    """
    A valid spec for any result: layout `table_only`, every column `ignore`, kinds read from the python
    types of the values (never from the names). Used when the LLM spec is unavailable or invalid, so an
    answer always has its table.
    """
    cols = list(rows[0].keys()) if rows else []
    return VisualSpec(
        title=title or "Results",
        layout="table_only",
        columns=[ColumnSpec(name=c, role="ignore", kind=_kind_of_values([r.get(c) for r in rows])) for c in cols],
    )
