# app/schemas/dashboard.py
from typing import Annotated, List, Literal, Optional, Any
from pydantic import AfterValidator, BaseModel, Field, UUID4, StringConstraints


def _not_blank(value: str) -> str:
    if not value.strip():
        raise ValueError("must not be empty")
    return value


# A dashboard or tile name: trimmed, 1-255 characters (the column is String(255)).
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255), AfterValidator(_not_blank)]

# The size presets of a tile on the grid: small, wide, medium, large. None = the default for its kind of answer.
TileSize = Literal["s", "w", "m", "l"]


# ── Create Dashboard ──

class DashboardCreate(BaseModel):
    dashboard_name: Name


class DashboardCreateResponse(BaseModel):
    status: str
    dashboard_id: str
    dashboard_creation_timestamp: Any
    dashboard_name: str


# ── Add Visual to Dashboard ──

class DashboardVisualAdd(BaseModel):
    message_id: UUID4
    chart_title: Name
    # For an answer whose period is relative ("this year to date"): "rolling" (the default) moves it to today at every
    # refresh, "fixed" keeps the dates it has now. Ignored for an answer with a fixed or no period.
    period_mode: Optional[Literal["rolling", "fixed"]] = None


class DashboardVisualAddResponse(BaseModel):
    status: str
    visual_id: str
    # The answer was already on this dashboard, so nothing was added (visual_id is the existing tile).
    already_pinned: bool = False


# ── Visual Info (used in list/detail responses) ──

class DashboardVisualInfo(BaseModel):
    id: str
    chart_title: str
    message_id: Optional[str] = None
    added_at: Any

    class Config:
        from_attributes = True


# ── Visual Chart Response (GET /chart/{visual_id}) ──

class DashboardPeriodEditResponse(BaseModel):
    """After a period edit: the tile as the board draws it, and the full first page the open dialog shows."""
    tile: "DashboardTile"
    chart: "DashboardVisualChartResponse"


class DashboardVisualChartResponse(BaseModel):
    id: str
    chart_title: str
    chart_data: Optional[dict] = None
    added_at: Any


# ── Dashboard List (GET all dashboards) ──

class DashboardListItem(BaseModel):
    dashboard_id: str
    dashboard_name: str
    visuals_present: int

    class Config:
        from_attributes = True


class DashboardListResponse(BaseModel):
    dashboards: List[DashboardListItem]
    total_count: Optional[int] = None
    # The most tiles a dashboard takes (so a list can say "7 of 12" without opening each dashboard).
    max_tiles: Optional[int] = None


# ── Dashboard Detail (GET single dashboard with visuals) ──

class DashboardInfo(BaseModel):
    dashboard_id: str
    dashboard_creation_timestamp: Any
    dashboard_name: str

    class Config:
        from_attributes = True


class DashboardDetailResponse(BaseModel):
    dashboard_id: str
    dashboard_creation_timestamp: Any
    dashboard_name: str
    visuals: List[DashboardVisualInfo]
    total_visuals: int


# ── Dashboard Visuals Paginated ──

class DashboardVisualsListResponse(BaseModel):
    visuals: List[DashboardVisualInfo]
    total_count: int


# ── Rename ──

class DashboardRename(BaseModel):
    dashboard_name: Name


class DashboardVisualRename(BaseModel):
    chart_title: Name


# ── The board: tiles, their layout and their freshness ──

class DashboardTile(BaseModel):
    """One pinned answer as the dashboard draws it: a slim copy of its last run, never a query."""
    id: str
    chart_title: str
    message_id: Optional[str] = None
    # The chat the answer came from (None once that chat was deleted), for "open in chat".
    conversation_id: Optional[str] = None
    size: Optional[TileSize] = None
    position: int
    # When the numbers were last re-run (ISO, UTC) and why the last re-run failed (the numbers shown are then older).
    refreshed_at: Optional[str] = None
    refresh_error: Optional[str] = None
    added_at: Any = None
    # An answer stored in the older chart shape: only its title and a few rows are in chart_data.
    legacy: bool = False
    chart_data: Optional[dict] = None
    # A rolling period whose dates would be different if the tile were run today (a day or month has turned): the
    # client re-runs it however recently it was refreshed.
    period_stale: bool = False


class DashboardTilesResponse(BaseModel):
    dashboard_id: str
    dashboard_name: str
    tiles: List[DashboardTile]
    total: int
    # The most tiles a dashboard takes, and how long a tile's last run is trusted before it is re-run on open.
    max_tiles: int
    stale_after_seconds: int
    # How many tile re-runs the client may ask for at the same time.
    refresh_concurrency: int


class DashboardLayoutItem(BaseModel):
    visual_id: str
    # Omitted = keep the tile's size.
    size: Optional[TileSize] = None


class DashboardLayoutUpdate(BaseModel):
    """Every tile of the dashboard, in the order they now go."""
    tiles: List[DashboardLayoutItem] = Field(max_length=500)
