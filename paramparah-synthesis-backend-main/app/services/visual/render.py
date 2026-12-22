# app/services/visual/render.py
"""
The one place a visual is built or refreshed. Every surface calls these: the first answer, a refresh, the table
pagination / search / sort, the CSV export, a pinned dashboard card, a saved or shared chart.

  render_visual(spec, sql, now=...)      -> a snapshot {version, title, layout, as_of, table, facts}, from FRESH rows
  render_table_page(spec, sql, ...)      -> {version, table} for one page of the table (search / sort / filter)
  render_export(spec, sql, ...)          -> the whole result as a table, for a CSV

No LLM is involved: the spec (stored with the answer) says what the columns mean and the facts are computed from
the rows, so a refresh costs one query. The rows come from `fetch`, so tests can supply their own.
"""
import asyncio
from datetime import datetime
from typing import Awaitable, Callable

from .compute import Context, compute_facts
from .spec import VisualSpec
from .table import build_table, searchable_columns, sortable_columns

SNAPSHOT_VERSION = 2

Fetch = Callable[..., Awaitable[tuple[list[dict], dict]]]


async def default_fetch(
    sql: str, page: int, page_size: int, *, search=None, sort_by=None, sort_dir="asc",
    searchable=None, sortable=None, column_filters=None,
) -> tuple[list[dict], dict]:
    """
    The application's source database (imported lazily: the graph module pulls in the whole LLM stack).

    The query runs in a worker thread: the driver is synchronous, so on the event loop one slow query would stall every
    other request of the worker (chat streams and their heartbeats included). It needs no loop of its own, so a
    throwaway one runs the coroutine.
    """
    from app.graph import nodes
    return await asyncio.to_thread(
        asyncio.run,
        nodes.execute_paginated_query(
            sql, page, page_size, nodes.db,
            search=search, sort_by=sort_by, sort_dir=sort_dir,
            searchable_columns=searchable, sortable_columns=sortable, column_filters=column_filters,
        ),
    )


def make_snapshot(spec: VisualSpec, table: dict, facts: dict | None, now: datetime, period: dict | None = None) -> dict:
    snapshot = {
        "version": SNAPSHOT_VERSION,
        "title": spec.title,
        "layout": spec.layout,
        "as_of": now.isoformat(),
        "table": table,
        "facts": facts,
    }
    if period:
        # The client's view of the period (names and dates, no SQL), so every surface that shows the card shows it.
        snapshot["time_period"] = period
    return snapshot


async def render_visual(
    spec: VisualSpec, sql: str, *, now: datetime, current_period: str | None = None,
    page_size: int = 50, fetch: Fetch | None = None, rows: list[dict] | None = None, pagination: dict | None = None,
    period: dict | None = None,
) -> dict:
    """
    The snapshot of the plain first page of the result. Pass `rows` / `pagination` when the first page is
    already in hand (the first answer: the query already ran), so it is not fetched twice.
    """
    if rows is None:
        rows, pagination = await (fetch or default_fetch)(sql, 1, page_size)
    ctx = Context(as_of=now.date(), current_period=current_period, total_rows=(pagination or {}).get("total_rows"))
    return make_snapshot(spec, build_table(spec, rows, pagination), compute_facts(spec, rows, ctx), now, period)


async def render_table_page(
    spec: VisualSpec, sql: str, *, page: int = 1, page_size: int = 50, search: str | None = None,
    sort_by: str | None = None, sort_dir: str = "asc", column_filters: dict | None = None, fetch: Fetch | None = None,
) -> dict:
    """One page of the table. The facts describe the whole result, so they are not recomputed for a search or a sort."""
    rows, pagination = await (fetch or default_fetch)(
        sql, page, page_size, search=search, sort_by=sort_by, sort_dir=sort_dir,
        searchable=searchable_columns(spec), sortable=sortable_columns(spec), column_filters=column_filters,
    )
    narrowed = bool(search or sort_by or column_filters)
    return {"version": SNAPSHOT_VERSION, "table": build_table(spec, rows, pagination, force_standard_layout=narrowed)}


async def render_export(spec: VisualSpec, sql: str, *, fetch: Fetch | None = None) -> dict:
    """The whole result as a table (page size 0 = no paging), for a CSV."""
    rows, pagination = await (fetch or default_fetch)(sql, 1, 0)
    return build_table(spec, rows, pagination, force_standard_layout=True)
