# app/utils/chart_payload.py
"""
Readers for a stored answer's `chart_data`, which exists in two shapes: the older one (`table_data`, `chart_type`,
series, optional v1 `facts`) and the visual snapshot (`version: 2`: `table`, `facts`, `layout`). Code that only needs
the rows (follow-up context, admin logs) goes through these, so it never has to know which shape an answer is in.
"""

SNAPSHOT_VERSION = 2


def is_snapshot(chart_data) -> bool:
    return isinstance(chart_data, dict) and chart_data.get("version") == SNAPSHOT_VERSION


def table_rows(chart_data) -> list | None:
    """The answer's rows, as they are shown in its table, whichever shape it is stored in."""
    if not isinstance(chart_data, dict):
        return None
    rows = (chart_data.get("table") or {}).get("rows") if is_snapshot(chart_data) else chart_data.get("table_data")
    return rows if isinstance(rows, list) else None


def visual_description(chart_data) -> str | None:
    """A few words on how the answer was drawn, for the follow-up context ("bar chart", "trend visual")."""
    if not isinstance(chart_data, dict):
        return None
    if is_snapshot(chart_data):
        layout = chart_data.get("layout")
        if not layout or layout == "table_only":
            return None
        return f"{layout} visual"
    chart_type = chart_data.get("chart_type")
    return f"{chart_type} chart" if chart_type else None
