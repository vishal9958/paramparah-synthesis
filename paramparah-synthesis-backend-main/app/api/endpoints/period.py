# app/api/endpoints/period.py
from fastapi import APIRouter, Depends

from app import models
from app.api import deps
from app.services.period import presets
from app.services.period.calconfig import today_in
from app.services.period.provider import calendar_source, refresh_calendar

router = APIRouter()


@router.get("/options")
async def get_period_options(current_user: models.User = Depends(deps.get_current_user)):
    """
    The choices the period picker offers, worked out with the organisation's calendar (fiscal year, week start, today),
    so the client does no calendar arithmetic. `groups`: [{id, label, items: [{id, label, range_text, rolling}]}]. A
    preset id goes back in the body of a period edit. `limits` are the longest span and furthest future date allowed.
    """
    cfg = await refresh_calendar()
    today = today_in(cfg)
    return {
        "today": today.isoformat(),
        "timezone": cfg.timezone,
        "calendar_source": calendar_source(),
        "fiscal_year_differs": cfg.fiscal_differs,
        "limits": {"max_span_days": cfg.max_span_days, "max_future_days": cfg.max_future_days},
        "groups": presets.build_options(cfg, today),
    }
