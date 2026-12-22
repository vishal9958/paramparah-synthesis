# app/api/endpoints/dashboard.py
import json
from datetime import datetime

from sqlalchemy.orm import Session
from fastapi import APIRouter, Depends, HTTPException, Query, status, Response

from app.api import deps
from app.core.config import settings
from app import schemas, models
from app.crud import crud_dashboard
from app.graph.nodes import chart_generator
from app.services import dashboard_service, period_service
from app.services.period.provider import refresh_calendar
from app.services.period_service import PeriodServiceError
from app.services.dashboard_service import DashboardError
from app.services.visual.render import render_table_page, render_visual
from app.services.visual.spec import load_spec
from app.utils.datetime_utils import calendar_now, get_current_financial_year

router = APIRouter()


def _http(error: DashboardError) -> HTTPException:
    """The dashboard service's refusals carry {code, message, ...} as the detail, so the UI can act on the code."""
    return HTTPException(status_code=error.status_code, detail=error.detail)


# ═══════════════════════════════════════════
#  DASHBOARD ENDPOINTS
# ═══════════════════════════════════════════


@router.post("", response_model=schemas.DashboardCreateResponse, status_code=status.HTTP_201_CREATED)
def create_dashboard(
    dashboard_in: schemas.DashboardCreate,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Create a new dashboard for the current user.
    """
    dashboard = crud_dashboard.create_dashboard(
        db=db,
        dashboard_in=dashboard_in,
        user_id=current_user.id,
    )
    return {
        "status": "dashboard created",
        "dashboard_id": dashboard.id,
        "dashboard_creation_timestamp": dashboard.created_at,
        "dashboard_name": dashboard.dashboard_name,
    }


@router.get("", response_model=schemas.DashboardListResponse)
def get_all_dashboards(
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
    pagination: dict = Depends(deps.common_pagination_params),
    search: str | None = Query(default=None, min_length=2, description="Search by dashboard name"),
):
    """
    Get all dashboards for the current user.
    Searchable by dashboard name.
    """
    dashboards, total_count = crud_dashboard.get_dashboards_for_user(
        db=db,
        user_id=current_user.id,
        search=search,
        skip=pagination["skip"],
        limit=pagination["limit"],
    )
    return {"dashboards": dashboards, "total_count": total_count, "max_tiles": settings.DASHBOARD_MAX_TILES}


# ── Must be before /{dashboard_id} to avoid route conflict ──
@router.get("/chart/{visual_id}", response_model=schemas.DashboardVisualChartResponse)
async def get_visual_chart(
    visual_id: str,
    page: int = 1,
    limit: int = 50,
    search: str | None = None,
    sort_by: str | None = None,
    sort_dir: str = "asc",
    column_filters: str | None = None,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Run the chart generator for a saved dashboard visual and return fresh chart data.
    Pass the visual_id returned when the visual was added to the dashboard.

    `search`, `sort_by`, `sort_dir` and `column_filters` (a JSON object string) are the table's server-side
    search / sort / filters, as on /chat/paginate.
    """
    if sort_dir not in ("asc", "desc"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="sort_dir must be 'asc' or 'desc'.")
    filters = None
    if column_filters:
        try:
            filters = json.loads(column_filters)
        except json.JSONDecodeError:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid column_filters.")
        if not isinstance(filters, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in filters.items()):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="column_filters must be an object of {column: value} strings.")

    visual = crud_dashboard.get_visual_by_id(
        db=db, visual_id=visual_id, user_id=current_user.id
    )
    if not visual:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Visual not found or access denied.",
        )

    spec = load_spec(visual.chart_config)
    if spec is not None:
        # A pinned visual-spec answer: fresh rows through its stored spec, no LLM. The plain first page is the whole
        # visual; a later page, a search, a sort or a filter is only the table.
        try:
            now = calendar_now()
            # A tile is a living object: a rolling period runs for today on every read (every page of the table).
            prepared = await period_service.prepare_for(visual)
            if page == 1 and not (search or sort_by or filters):
                payload = await render_visual(
                    spec, prepared.sql, now=now, current_period=get_current_financial_year(), page_size=limit, period=prepared.view,
                )
            else:
                payload = await render_table_page(
                    spec, prepared.sql, page=page, page_size=limit, search=search,
                    sort_by=sort_by, sort_dir=sort_dir, column_filters=filters,
                )
            return {"id": visual.id, "chart_title": visual.chart_title, "chart_data": payload, "added_at": visual.added_at}
        except Exception as e:
            print(f"Error retrieving visual chart data: {e}")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"An error occurred while processing the chart: {str(e)}",
            )

    # Detect multi-statement SQL — skip pagination to avoid TOP/OFFSET conflict
    _depth, _count, _i, _upper = 0, 0, 0, (visual.sql_query or "").upper()
    while _i < len(_upper):
        if _upper[_i] == '(':
            _depth += 1
        elif _upper[_i] == ')':
            _depth -= 1
        elif _depth == 0 and _upper[_i:_i+6] == 'SELECT':
            _before = _upper[_i-1] if _i > 0 else ' '
            if not _before.isalnum() and _before != '_':
                _count += 1
        _i += 1
    effective_page_size = 0 if _count > 1 else limit

    initial_state = {
        "sql_query": visual.sql_query,
        "chart_config": visual.chart_config,
        "question": visual.chart_title,
        "page": page,
        "page_size": effective_page_size,
        "search": search,
        "sort_by": sort_by,
        "sort_dir": sort_dir,
        "column_filters": filters,
        "result": None,
        "pagination": None,
    }

    try:
        node_output = await chart_generator(initial_state)
        generated_chart_data = node_output.get("chart_data")

        if generated_chart_data:
            print(f"[visual:{visual_id}] Live SQL returned data — using fresh chart_data.")
        else:
            print(f"[visual:{visual_id}] Live SQL returned 0 rows — falling back to stored chart_data.")

        # If live query returned empty, fall back to stored chart_data
        if not generated_chart_data:
            if visual.chart_data:
                generated_chart_data = visual.chart_data
            else:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail="Failed to generate data for this chart and no stored data available.",
                )

        return {
            "id": visual.id,
            "chart_title": visual.chart_title,
            "chart_data": generated_chart_data,
            "added_at": visual.added_at,
        }

    except HTTPException as he:
        raise he
    except Exception as e:
        print(f"Error retrieving visual chart data: {e}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"An error occurred while processing the chart: {str(e)}",
        )


@router.get("/{dashboard_id}/tiles", response_model=schemas.DashboardTilesResponse)
async def get_dashboard_tiles(
    dashboard_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    The dashboard as it is drawn: every tile in board order with a slim copy of its last run, plus the limits the UI
    needs (tile cap, how long a run is trusted, how many re-runs at once). Runs no query against the source database.
    """
    await refresh_calendar()  # so `period_stale` is judged against today in the organisation's calendar
    try:
        return dashboard_service.get_board(db, dashboard_id=dashboard_id, user_id=current_user.id)
    except DashboardError as error:
        raise _http(error)


@router.put("/{dashboard_id}/layout", status_code=status.HTTP_204_NO_CONTENT)
def update_dashboard_layout(
    dashboard_id: str,
    layout: schemas.DashboardLayoutUpdate,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """The tiles of the dashboard in the order they now go (and a new size where one is given). Lists every tile once."""
    try:
        dashboard_service.apply_layout(db, dashboard_id=dashboard_id, user_id=current_user.id, items=layout.tiles)
    except DashboardError as error:
        raise _http(error)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/{dashboard_id}", response_model=schemas.DashboardCreateResponse)
def rename_dashboard(
    dashboard_id: str,
    rename: schemas.DashboardRename,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Rename a dashboard."""
    dashboard = crud_dashboard.rename_dashboard(db, dashboard_id=dashboard_id, user_id=current_user.id, name=rename.dashboard_name)
    if not dashboard:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Dashboard not found or access denied.")
    return {
        "status": "dashboard renamed",
        "dashboard_id": dashboard.id,
        "dashboard_creation_timestamp": dashboard.created_at,
        "dashboard_name": dashboard.dashboard_name,
    }


@router.post("/{dashboard_id}/duplicate", response_model=schemas.DashboardCreateResponse, status_code=status.HTTP_201_CREATED)
def duplicate_dashboard(
    dashboard_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """A copy of a dashboard, named "<name> (copy)", with its tiles in the same order and sizes."""
    try:
        copy = dashboard_service.duplicate_dashboard(db, dashboard_id=dashboard_id, user_id=current_user.id)
    except DashboardError as error:
        raise _http(error)
    return {
        "status": "dashboard duplicated",
        "dashboard_id": copy.id,
        "dashboard_creation_timestamp": copy.created_at,
        "dashboard_name": copy.dashboard_name,
    }


@router.get("/{dashboard_id}", response_model=schemas.DashboardDetailResponse)
def get_dashboard(
    dashboard_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Get a single dashboard with all its visuals.
    """
    dashboard = crud_dashboard.get_dashboard_by_id(
        db=db, dashboard_id=dashboard_id, user_id=current_user.id
    )
    if not dashboard:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dashboard not found or access denied.",
        )

    visuals, total_visuals = crud_dashboard.get_visuals_for_dashboard(
        db=db, dashboard_id=dashboard_id, user_id=current_user.id
    )

    return {
        "dashboard_id": dashboard.id,
        "dashboard_creation_timestamp": dashboard.created_at,
        "dashboard_name": dashboard.dashboard_name,
        "visuals": visuals,
        "total_visuals": total_visuals,
    }


@router.delete("/{dashboard_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_dashboard(
    dashboard_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Delete a dashboard and all its visuals.
    """
    was_deleted = crud_dashboard.delete_dashboard(
        db=db, dashboard_id=dashboard_id, user_id=current_user.id
    )
    if not was_deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dashboard not found or access denied.",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ═══════════════════════════════════════════
#  DASHBOARD VISUAL ENDPOINTS
# ═══════════════════════════════════════════


@router.post("/{dashboard_id}/visuals", response_model=schemas.DashboardVisualAddResponse, status_code=status.HTTP_201_CREATED)
def add_visual_to_dashboard(
    dashboard_id: str,
    visual_in: schemas.DashboardVisualAdd,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Pin an answer to a dashboard using its message_id. The backend takes the query, the spec and the last numbers from
    the message, which must be the caller's own and finished. Pinning an answer that is already on the dashboard adds
    nothing (`already_pinned`); a full dashboard is a 409 `dashboard_full`. Errors carry {code, message} as the detail.
    """
    try:
        visual, already_pinned = dashboard_service.pin_visual(
            db,
            dashboard_id=dashboard_id,
            message_id=str(visual_in.message_id),
            chart_title=visual_in.chart_title,
            user_id=current_user.id,
            period_mode=visual_in.period_mode,
        )
    except DashboardError as error:
        raise _http(error)

    return {
        "status": f"already on dashboard {dashboard_id}" if already_pinned else f"saved to dashboard {dashboard_id}",
        "visual_id": visual.id,
        "already_pinned": already_pinned,
    }


@router.get("/{dashboard_id}/visuals", response_model=schemas.DashboardVisualsListResponse)
def get_dashboard_visuals(
    dashboard_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
    pagination: dict = Depends(deps.common_pagination_params),
):
    """
    Get paginated visuals for a dashboard.
    """
    dashboard = crud_dashboard.get_dashboard_by_id(
        db=db, dashboard_id=dashboard_id, user_id=current_user.id
    )
    if not dashboard:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dashboard not found or access denied.",
        )

    visuals, total_count = crud_dashboard.get_visuals_for_dashboard(
        db=db,
        dashboard_id=dashboard_id,
        user_id=current_user.id,
        skip=pagination["skip"],
        limit=pagination["limit"],
    )

    return {"visuals": visuals, "total_count": total_count}


@router.delete("/{dashboard_id}/visuals/{visual_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_visual_from_dashboard(
    dashboard_id: str,
    visual_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Remove a single visual from a dashboard.
    """
    was_deleted = crud_dashboard.delete_visual_from_dashboard(
        db=db, visual_id=visual_id, dashboard_id=dashboard_id, user_id=current_user.id
    )
    if not was_deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Visual not found or access denied.",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/{dashboard_id}/visuals/{visual_id}")
def rename_dashboard_visual(
    dashboard_id: str,
    visual_id: str,
    rename: schemas.DashboardVisualRename,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """Change the title a tile shows (the answer it came from keeps its own)."""
    visual = crud_dashboard.rename_visual(
        db, dashboard_id=dashboard_id, visual_id=visual_id, user_id=current_user.id, title=rename.chart_title,
    )
    if not visual:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Visual not found or access denied.")
    return {"status": "tile renamed", "visual_id": visual.id, "chart_title": visual.chart_title}


@router.post("/{dashboard_id}/visuals/{visual_id}/refresh", response_model=schemas.DashboardTile)
async def refresh_dashboard_visual(
    dashboard_id: str,
    visual_id: str,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Re-run one tile's query and store the new numbers (no LLM call). Returns the tile either way: when the query
    fails the tile keeps its last numbers and carries `refresh_error`.
    """
    visual = crud_dashboard.get_visual_on_dashboard(db, dashboard_id=dashboard_id, visual_id=visual_id, user_id=current_user.id)
    if not visual:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Visual not found or access denied.")
    visual = await dashboard_service.refresh_visual(db, visual)
    return dashboard_service.tile_of(db, visual)


@router.put("/{dashboard_id}/visuals/{visual_id}/period", response_model=schemas.DashboardPeriodEditResponse)
async def edit_dashboard_visual_period(
    dashboard_id: str,
    visual_id: str,
    body: schemas.PeriodEdit,
    db: Session = Depends(deps.get_db),
    current_user: models.User = Depends(deps.get_current_user),
):
    """
    Changes the period of a tile (a preset, a custom range, back to the original, or only rolling / fixed) and re-runs
    its query with no LLM call. Stored only if the query succeeds (502 `query_failed` otherwise). Returns the tile as
    the board draws it and the full first page the open dialog shows.
    """
    visual = crud_dashboard.get_visual_on_dashboard(db, dashboard_id=dashboard_id, visual_id=visual_id, user_id=current_user.id)
    if not visual:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Visual not found or access denied.")
    try:
        visual = await dashboard_service.edit_visual_period(db, visual, body.model_dump())
    except PeriodServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=error.detail)
    return {
        "tile": dashboard_service.tile_of(db, visual),
        "chart": {"id": visual.id, "chart_title": visual.chart_title, "chart_data": visual.chart_data, "added_at": visual.added_at},
    }
