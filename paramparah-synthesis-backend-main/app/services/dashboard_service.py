# app/services/dashboard_service.py
"""
What a dashboard does beyond storing rows:

  pin_visual          an answer becomes a tile (it must be the caller's, finished, with a query to re-run; one tile per
                      answer per dashboard; a dashboard takes DASHBOARD_MAX_TILES)
  get_board           the tiles a dashboard is drawn from: a slim copy of each tile's last run, in board order. No query.
  apply_layout        the order (and sizes) the user arranged
  duplicate_dashboard a copy of a dashboard with its tiles
  refresh_visual      re-runs one tile's query and stores the new numbers

A tile re-run is the only thing here that queries the source database. It costs no LLM call (the stored spec says what
the columns mean), is bounded (DASHBOARD_REFRESH_CONCURRENCY at a time, each query in a worker thread: see
visual.render.default_fetch) and never loses the tile: when it fails the tile keeps its last numbers and says so.
"""
import asyncio
import logging
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app.core.config import settings
from app.crud import dashboard as crud_dashboard
from app.models.conversation import Conversation, Message
from app.models.dashboard import Dashboard, DashboardVisual
from app.schemas.dashboard import DashboardLayoutItem
from app.services import period_service
from app.services.legacy.refresh import refresh_chart_data
from app.services.period import model as period_model
from app.services.period.calconfig import today_in
from app.services.period.provider import get_calendar
from app.services.visual.render import render_visual
from app.services.visual.spec import load_spec
from app.utils.chart_payload import is_snapshot
from app.utils.datetime_utils import calendar_now, get_current_financial_year

log = logging.getLogger(__name__)

# What the user is told when a re-run fails. The cause goes to the log, never to the screen.
REFRESH_FAILED = "Couldn't re-run this tile's query."
NO_QUERY_TO_RERUN = "This tile has no query to re-run."


class DashboardError(Exception):
    """A request the dashboard cannot honour, with the HTTP status and a code the UI can act on."""

    def __init__(self, status_code: int, code: str, message: str, **extra):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.extra = extra

    @property
    def detail(self) -> dict:
        return {"code": self.code, "message": self.message, **self.extra}


def _dashboard_or_404(db: Session, dashboard_id: str, user_id: str) -> Dashboard:
    dashboard = crud_dashboard.get_dashboard_by_id(db, dashboard_id=dashboard_id, user_id=user_id)
    if not dashboard:
        raise DashboardError(404, "dashboard_not_found", "Dashboard not found or access denied.")
    return dashboard


# ── pinning ──────────────────────────────────────────────────────────────────────────────────────────────────────

def _period_for_pin(message: Message, period_mode: str | None) -> tuple[dict | None, dict | None]:
    """
    The period and snapshot a new tile starts with. A relative period rolls (the tile is "this year to date" at every
    refresh) unless the user chose to fix the dates it has now; a named or custom one is fixed already. The snapshot's
    view of the period is brought in line with the choice.
    """
    time_period, chart_data = message.time_period, message.chart_data
    if not time_period or time_period.get("status") != "bound" or period_mode != "fixed":
        return time_period, chart_data
    cfg = get_calendar()
    today = today_in(cfg)
    for entry in time_period["periods"]:
        if entry["mode"] == "rolling":
            time_period = period_model.set_mode(time_period, entry["id"], "fixed", cfg, today)
    if isinstance(chart_data, dict):
        chart_data = {**chart_data, "time_period": period_model.public_view(time_period, cfg, today, message.chart_config)}
    return time_period, chart_data


def pin_visual(
    db: Session, *, dashboard_id: str, message_id: str, chart_title: str, user_id: str, period_mode: str | None = None,
) -> tuple[DashboardVisual, bool]:
    """
    Adds an answer to a dashboard as a tile. Returns (tile, already_pinned): pinning an answer that is already on the
    dashboard changes nothing and returns its tile. The tile copies the answer's query, spec and last numbers.
    """
    _dashboard_or_404(db, dashboard_id, user_id)

    # The answer must be one of the caller's own (a message id alone must not be enough to pin someone else's answer).
    message = (
        db.query(Message)
        .join(Conversation, Message.conversation_id == Conversation.id)
        .filter(Message.id == message_id, Conversation.user_id == user_id)
        .first()
    )
    if not message:
        raise DashboardError(404, "message_not_found", "That answer could not be found.")
    if message.status != "complete":
        raise DashboardError(409, "answer_not_ready", "That answer is not finished yet.")
    # A tile needs a query to re-run.
    if not message.sql_query:
        raise DashboardError(400, "no_query", "This message has no SQL query to work with.")

    existing = crud_dashboard.get_pinned_message(db, dashboard_id=dashboard_id, message_id=message_id)
    if existing:
        return existing, True

    limit = settings.DASHBOARD_MAX_TILES
    if crud_dashboard.count_visuals(db, dashboard_id=dashboard_id) >= limit:
        raise DashboardError(
            409, "dashboard_full", f"This dashboard already has {limit} tiles. Remove one to add another.", limit=limit,
        )

    time_period, chart_data = _period_for_pin(message, period_mode)
    visual = DashboardVisual(
        user_id=user_id,
        dashboard_id=dashboard_id,
        message_id=message_id,
        chart_title=chart_title,
        sql_query=message.sql_query,
        time_period=time_period,
        chart_config=message.chart_config,
        chart_data=chart_data,
        position=crud_dashboard.next_position(db, dashboard_id=dashboard_id),
    )
    db.add(visual)
    db.commit()
    db.refresh(visual)
    return visual, False


# ── the board ────────────────────────────────────────────────────────────────────────────────────────────────────

def _utc_iso(value: datetime | None) -> str | None:
    """A stored timestamp as ISO with its zone: the app database keeps naive UTC."""
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat()


_SNAPSHOT_HEAD = ("version", "title", "layout", "as_of", "refreshed_at", "default_view", "default_view_explicit", "facts", "time_period")


def slim_chart_data(chart_data, rows: int) -> tuple[dict | None, bool]:
    """
    A tile's copy of an answer: what the dashboard draws (title, facts, the first rows of the table) without the rest
    of the table, which loads when the tile is opened. Returns (payload, legacy); legacy is an answer in the older
    chart shape, of which only the title and a few rows are kept.
    """
    if not isinstance(chart_data, dict):
        return None, False
    if is_snapshot(chart_data):
        table = chart_data.get("table") if isinstance(chart_data.get("table"), dict) else {}
        slim = {key: chart_data[key] for key in _SNAPSHOT_HEAD if key in chart_data}
        slim["table"] = {
            "layout": table.get("layout", "standard"),
            "schema": table.get("schema") or [],
            "rows": (table.get("rows") or [])[:rows],
            "pagination": table.get("pagination"),
        }
        return slim, False
    stored_rows = chart_data.get("table_data")
    if not isinstance(stored_rows, list):
        stored_rows = chart_data.get("chart_data") if isinstance(chart_data.get("chart_data"), list) else []
    slim = {key: chart_data[key] for key in ("chart_type", "title") if key in chart_data}
    slim.update({"table_data": stored_rows[:rows], "table_schema": chart_data.get("table_schema") or [], "pagination": chart_data.get("pagination")})
    return slim, True


def _period_stale(visual: DashboardVisual) -> bool:
    """A rolling period whose dates would be different today than the ones the tile was last run for."""
    try:
        cfg = get_calendar()
        return period_model.is_stale(visual.time_period, cfg, today_in(cfg))
    except Exception as exc:  # a tile is never worth failing the board
        log.warning("tile %s: period staleness unknown (%s: %s)", visual.id, type(exc).__name__, exc)
        return False


def build_tile(visual: DashboardVisual, conversation_id: str | None, index: int) -> dict:
    payload, legacy = slim_chart_data(visual.chart_data, settings.DASHBOARD_TILE_ROWS)
    return {
        "id": visual.id,
        "chart_title": visual.chart_title,
        "message_id": visual.message_id,
        "conversation_id": conversation_id,
        "size": visual.size,
        "position": visual.position if visual.position is not None else index,
        "refreshed_at": _utc_iso(visual.refreshed_at),
        "refresh_error": visual.refresh_error,
        "added_at": visual.added_at,
        "legacy": legacy,
        "chart_data": payload,
        "period_stale": _period_stale(visual),
    }


def tile_of(db: Session, visual: DashboardVisual) -> dict:
    """One tile's payload (after a re-run, a rename)."""
    conversation_id = None
    if visual.message_id:
        conversation_id = db.query(Message.conversation_id).filter(Message.id == visual.message_id).scalar()
    return build_tile(visual, conversation_id, visual.position or 0)


def get_board(db: Session, *, dashboard_id: str, user_id: str) -> dict:
    dashboard = _dashboard_or_404(db, dashboard_id, user_id)
    rows = crud_dashboard.get_tiles_for_dashboard(db, dashboard_id=dashboard_id, user_id=user_id)
    tiles = [build_tile(visual, conversation_id, index) for index, (visual, conversation_id) in enumerate(rows)]
    return {
        "dashboard_id": dashboard.id,
        "dashboard_name": dashboard.dashboard_name,
        "tiles": tiles,
        "total": len(tiles),
        "max_tiles": settings.DASHBOARD_MAX_TILES,
        "stale_after_seconds": settings.DASHBOARD_STALE_AFTER_S,
        "refresh_concurrency": settings.DASHBOARD_REFRESH_CONCURRENCY,
    }


def apply_layout(db: Session, *, dashboard_id: str, user_id: str, items: list[DashboardLayoutItem]) -> None:
    """The list is every tile of the dashboard, in the order they now go (a size is changed only where one is given)."""
    _dashboard_or_404(db, dashboard_id, user_id)
    visuals = {
        v.id: v
        for v in db.query(DashboardVisual).filter(DashboardVisual.dashboard_id == dashboard_id, DashboardVisual.user_id == user_id)
    }
    ids = [item.visual_id for item in items]
    if len(set(ids)) != len(ids) or set(ids) != set(visuals):
        raise DashboardError(422, "layout_mismatch", "The layout must list every tile of the dashboard exactly once.")
    for position, item in enumerate(items):
        visual = visuals[item.visual_id]
        visual.position = position
        if item.size is not None:
            visual.size = item.size
    db.commit()


def duplicate_dashboard(db: Session, *, dashboard_id: str, user_id: str) -> Dashboard:
    """
    A copy of a dashboard with its tiles (their queries, specs, last numbers, order and sizes). The tile cap limits what
    is added to a dashboard, not a copy: a dashboard that was already over it copies whole.
    """
    source = _dashboard_or_404(db, dashboard_id, user_id)
    copy = Dashboard(user_id=user_id, dashboard_name=f"{source.dashboard_name} (copy)"[:255])
    db.add(copy)
    db.flush()
    for visual, _conversation_id in crud_dashboard.get_tiles_for_dashboard(db, dashboard_id=dashboard_id, user_id=user_id):
        db.add(DashboardVisual(
            user_id=user_id,
            dashboard_id=copy.id,
            message_id=visual.message_id,
            chart_title=visual.chart_title,
            sql_query=visual.sql_query,
            chart_config=visual.chart_config,
            chart_data=visual.chart_data,
            time_period=visual.time_period,
            position=visual.position,
            size=visual.size,
            refreshed_at=visual.refreshed_at,
            refresh_error=visual.refresh_error,
        ))
    db.commit()
    db.refresh(copy)
    return copy


# ── re-running a tile ────────────────────────────────────────────────────────────────────────────────────────────

_slots: asyncio.Semaphore | None = None


def _refresh_slots() -> asyncio.Semaphore:
    """Created on first use, inside the running loop."""
    global _slots
    if _slots is None:
        _slots = asyncio.Semaphore(max(1, settings.DASHBOARD_REFRESH_CONCURRENCY))
    return _slots


async def _rerun(visual: DashboardVisual, now: datetime) -> tuple[dict, "period_service.Prepared | None"]:
    """The tile's fresh answer, in the shape it is stored in, and the period it was run for. No LLM call."""
    spec = load_spec(visual.chart_config)
    if spec is not None:
        # A rolling period runs for today: its dates move, and the SQL with them.
        prepared = await period_service.prepare_for(visual)
        fresh = await render_visual(
            spec, prepared.sql, now=now, current_period=get_current_financial_year(), period=prepared.view,
        )
        # Which side the card opens on was decided when the answer was written; a re-run does not change it.
        period_service.carry_presentation(fresh, visual.chart_data)
        return fresh, prepared
    fresh = await refresh_chart_data(
        sql_query=visual.sql_query, chart_config=visual.chart_config, stored_chart_data=visual.chart_data, question=visual.chart_title,
    )
    if not fresh:
        raise RuntimeError("the query returned nothing")
    return fresh, None


async def edit_visual_period(db: Session, visual: DashboardVisual, body: dict) -> DashboardVisual:
    """
    Changes a tile's period and re-runs it (no LLM call), stored only if the query worked. It takes a refresh slot, so
    edits and refreshes together never ask the source database for more than DASHBOARD_REFRESH_CONCURRENCY at a time.
    Raises period_service.PeriodServiceError.
    """
    async with _refresh_slots():
        edited = await period_service.apply_edit(visual, body)
    period_service.store(
        db, visual, chart_data=edited.chart_data, sql=edited.sql, time_period=edited.time_period, chart_config=edited.chart_config,
    )
    visual.refreshed_at = edited.now.astimezone(timezone.utc)
    visual.refresh_error = None
    db.commit()
    db.refresh(visual)
    return visual


async def refresh_visual(db: Session, visual: DashboardVisual) -> DashboardVisual:
    """
    Re-runs one tile and stores the result. A failure keeps the tile's last numbers and records a short, user-safe
    reason (`refresh_error`); the next successful run clears it.
    """
    if not visual.sql_query:
        visual.refresh_error = NO_QUERY_TO_RERUN
        db.commit()
        return visual

    async with _refresh_slots():
        now = calendar_now()
        try:
            fresh, prepared = await _rerun(visual, now)
        except Exception as error:
            log.warning("tile %s could not be re-run: %s", visual.id, error)
            visual.refresh_error = REFRESH_FAILED
            db.commit()
            return visual

    # Marks the numbers as re-run after the answer was written. Readers of every stored shape ignore keys they do not know.
    fresh["refreshed_at"] = now.isoformat()
    visual.chart_data = fresh
    if prepared is not None and prepared.time_period is not None:
        visual.time_period = prepared.time_period
        visual.sql_query = prepared.sql
    visual.refreshed_at = now.astimezone(timezone.utc)
    visual.refresh_error = None
    db.commit()
    db.refresh(visual)
    return visual
