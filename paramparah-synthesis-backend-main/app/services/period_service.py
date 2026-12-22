# app/services/period_service.py
"""
The period of a STORED answer (a chat message, a dashboard tile): running it again for today, and changing
it. The pure parts are app.services.period; this module adds the calendar, the query and the storage.

  prepare_for(owner)      the SQL to run now for a stored answer and the client's view of its period. A rolling period
                          is moved to today; an answer with no period (or a fixed one) runs exactly what is stored.
  apply_edit(owner, ...)  the user changed the period: resolve it, run the query, and return the new answer. NOTHING is
                          stored by this call: the caller stores it with `store()` once it has worked, so a query that
                          fails leaves the answer as it was.
  store(db, owner, ...)   writes the result of a re-run or an edit onto the owner

"Owner" is anything with sql_query, chart_config, chart_data and time_period (Message, DashboardVisual).
No LLM call anywhere: the stored visual spec says what the columns mean.
"""
import logging
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy.orm import Session

from app.services.period import model, runtime
from app.services.period.calconfig import today_in
from app.services.period.provider import get_calendar, refresh_calendar
from app.services.period.resolve import PeriodError
from app.services.visual.render import render_visual
from app.services.visual.spec import load_spec
from app.utils.datetime_utils import calendar_now, get_current_financial_year

log = logging.getLogger(__name__)

# PeriodError codes -> HTTP status.
_STATUS = {"invalid_period": 422, "cannot_roll": 422}


class PeriodServiceError(Exception):
    """A request that cannot be honoured, with the HTTP status and a code the UI can act on."""

    def __init__(self, status_code: int, code: str, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message

    @property
    def detail(self) -> dict:
        return {"code": self.code, "message": self.message}


@dataclass(frozen=True)
class Prepared:
    sql: str
    time_period: dict | None
    # The client's view of the period (put in the snapshot as `time_period`); None when the answer has none.
    view: dict | None
    # The dates moved (a rolling period) or the SQL differs from what is stored: the owner should store the result.
    changed: bool


async def prepare_for(owner) -> Prepared:
    """The SQL to run now for a stored answer, and its period as the client will see it."""
    cfg = await refresh_calendar()
    today = today_in(cfg)
    run = runtime.prepare_run(owner.time_period, owner.sql_query, cfg, today)
    view = None
    if run.tp:
        try:
            view = model.public_view(run.tp, cfg, today, owner.chart_config)
        except (KeyError, ValueError, TypeError, PeriodError) as exc:  # a corrupt stored period degrades to "no period shown"
            log.warning("stored time period is unreadable (%s: %s)", type(exc).__name__, exc)
    return Prepared(run.sql, run.tp, view, run.changed)


def with_view(chart_data: dict, view: dict | None) -> dict:
    """A snapshot carrying the period view (or without one when the answer has none)."""
    if isinstance(chart_data, dict) and view:
        chart_data["time_period"] = view
    return chart_data


def carry_presentation(fresh: dict, old) -> dict:
    """Which side the card opens on was decided when the answer was written; a re-run or an edit does not change it."""
    if isinstance(old, dict) and "default_view" in old:
        fresh["default_view"] = old["default_view"]
        if old.get("default_view_explicit"):
            fresh["default_view_explicit"] = True
    return fresh


@dataclass(frozen=True)
class Edited:
    chart_data: dict
    sql: str
    time_period: dict
    chart_config: dict | None
    now: datetime


async def apply_edit(owner, body: dict, *, fetch=None) -> Edited:
    """
    `body`: {"period_id": "p1", "choice": {"kind": "preset", "id": ...} | {"kind": "range", "start", "end"} |
    {"kind": "reset"} | {"kind": "mode"}, "mode": "rolling" | "fixed" | None}. Raises PeriodServiceError.
    """
    tp = owner.time_period
    if not tp:
        raise PeriodServiceError(409, "period_not_editable", "This answer has no period to change.")
    reason = model.not_editable_reason(tp, owner.chart_config)
    if reason:
        raise PeriodServiceError(409, "period_not_editable", reason)
    spec = load_spec(owner.chart_config)
    if spec is None:
        raise PeriodServiceError(409, "period_not_editable", "This answer is in an older format and cannot be edited.")

    cfg = await refresh_calendar()
    today = today_in(cfg)
    period_id = body.get("period_id") or tp["periods"][0]["id"]
    try:
        run = runtime.apply_edit(tp, period_id, body.get("choice") or {}, body.get("mode"), cfg, today)
    except PeriodError as exc:
        raise PeriodServiceError(_STATUS.get(exc.code, 422), exc.code, exc.message) from exc

    # The visual's own period label ("FY-27") follows the new dates. Whether it ever had one is remembered with the period,
    # because the label is dropped while the dates span several years and has to come back on a reset.
    had_label = tp.get("visual_has_period", bool((owner.chart_config or {}).get("period")))
    run = runtime.Run(run.sql, {**run.tp, "visual_has_period": had_label}, run.changed)
    resolved = model.current_resolved(run.tp, cfg, today)[period_id]
    chart_config = model.retarget_visual_period(owner.chart_config, resolved, cfg, had_label)
    new_spec = load_spec(chart_config) or spec
    view = model.public_view(run.tp, cfg, today, chart_config)
    now = calendar_now()
    try:
        snapshot = await render_visual(
            new_spec, run.sql, now=now, current_period=get_current_financial_year(), period=view, fetch=fetch,
        )
    except Exception as exc:
        log.warning("period edit: the query for the new period failed (%s: %s)", type(exc).__name__, exc)
        raise PeriodServiceError(502, "query_failed", "Couldn't run the query for that period. Nothing was changed.") from exc
    carry_presentation(snapshot, owner.chart_data)
    snapshot["refreshed_at"] = now.isoformat()
    return Edited(snapshot, run.sql, run.tp, chart_config, now)


def store(db: Session, owner, *, chart_data: dict, sql: str | None = None, time_period: dict | None = None,
          chart_config: dict | None = None) -> None:
    """Writes the result of a re-run or an edit onto the owner. New dicts are assigned (an in-place change of a JSON
    column is not seen by SQLAlchemy)."""
    owner.chart_data = chart_data
    if time_period is not None:
        owner.time_period = time_period
        if sql is not None:
            owner.sql_query = sql
    if chart_config is not None:
        owner.chart_config = chart_config
    db.commit()
    db.refresh(owner)
