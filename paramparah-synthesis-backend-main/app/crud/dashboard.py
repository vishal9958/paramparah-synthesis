# app/crud/crud_dashboard.py
from sqlalchemy import case, desc, func as sa_func
from sqlalchemy.orm import Session

from app.models.dashboard import Dashboard, DashboardVisual
from app.models.conversation import Message
from app.schemas.dashboard import DashboardCreate


# ═══════════════════════════════════════════
#  DASHBOARD CRUD
# ═══════════════════════════════════════════

def create_dashboard(db: Session, *, dashboard_in: DashboardCreate, user_id: str) -> Dashboard:
    """
    Creates a new dashboard for the user.
    """
    db_dashboard = Dashboard(
        user_id=user_id,
        dashboard_name=dashboard_in.dashboard_name,
    )
    db.add(db_dashboard)
    db.commit()
    db.refresh(db_dashboard)
    return db_dashboard


def get_dashboards_for_user(
    db: Session,
    *,
    user_id: str,
    search: str | None = None,
    skip: int = 0,
    limit: int = 100,
) -> tuple[list[dict], int]:
    """
    Returns all dashboards for a user with visual count.
    Optionally searchable by dashboard_name.
    Returns a tuple of (dashboard_list_with_counts, total_count).
    """
    query = db.query(Dashboard).filter(Dashboard.user_id == user_id)

    if search:
        query = query.filter(Dashboard.dashboard_name.ilike(f"%{search}%"))

    total_count = query.count()

    dashboards = query.order_by(desc(Dashboard.created_at)).offset(skip).limit(limit).all()

    # One grouped count for the page, not one query per dashboard.
    counts = {}
    if dashboards:
        counts = dict(
            db.query(DashboardVisual.dashboard_id, sa_func.count(DashboardVisual.id))
            .filter(DashboardVisual.dashboard_id.in_([d.id for d in dashboards]))
            .group_by(DashboardVisual.dashboard_id)
            .all()
        )

    result = [
        {"dashboard_id": d.id, "dashboard_name": d.dashboard_name, "visuals_present": counts.get(d.id, 0)}
        for d in dashboards
    ]
    return result, total_count


def get_dashboard_by_id(db: Session, *, dashboard_id: str, user_id: str) -> Dashboard | None:
    """
    Retrieves a single dashboard by ID, ensuring it belongs to the user.
    """
    return (
        db.query(Dashboard)
        .filter(Dashboard.id == dashboard_id, Dashboard.user_id == user_id)
        .first()
    )


def delete_dashboard(db: Session, *, dashboard_id: str, user_id: str) -> bool:
    """
    Deletes a dashboard and all its visuals (via cascade).
    """
    db_dashboard = (
        db.query(Dashboard)
        .filter(Dashboard.id == dashboard_id, Dashboard.user_id == user_id)
        .first()
    )
    if db_dashboard:
        db.delete(db_dashboard)
        db.commit()
        return True
    return False


# ═══════════════════════════════════════════
#  DASHBOARD VISUAL CRUD
# ═══════════════════════════════════════════

def rename_dashboard(db: Session, *, dashboard_id: str, user_id: str, name: str) -> Dashboard | None:
    """Renames a dashboard of the user; None when it is not theirs."""
    dashboard = get_dashboard_by_id(db, dashboard_id=dashboard_id, user_id=user_id)
    if dashboard:
        dashboard.dashboard_name = name
        db.commit()
        db.refresh(dashboard)
    return dashboard


def count_visuals(db: Session, *, dashboard_id: str) -> int:
    return db.query(sa_func.count(DashboardVisual.id)).filter(DashboardVisual.dashboard_id == dashboard_id).scalar() or 0


def get_visual_on_dashboard(db: Session, *, dashboard_id: str, visual_id: str, user_id: str) -> DashboardVisual | None:
    return (
        db.query(DashboardVisual)
        .filter(
            DashboardVisual.id == visual_id,
            DashboardVisual.dashboard_id == dashboard_id,
            DashboardVisual.user_id == user_id,
        )
        .first()
    )


def get_pinned_message(db: Session, *, dashboard_id: str, message_id: str) -> DashboardVisual | None:
    """The tile that already holds this answer on this dashboard, if any."""
    return (
        db.query(DashboardVisual)
        .filter(DashboardVisual.dashboard_id == dashboard_id, DashboardVisual.message_id == message_id)
        .first()
    )


def next_position(db: Session, *, dashboard_id: str) -> int:
    """The place after the last tile."""
    last = db.query(sa_func.max(DashboardVisual.position)).filter(DashboardVisual.dashboard_id == dashboard_id).scalar()
    return 0 if last is None else last + 1


def rename_visual(db: Session, *, dashboard_id: str, visual_id: str, user_id: str, title: str) -> DashboardVisual | None:
    visual = get_visual_on_dashboard(db, dashboard_id=dashboard_id, visual_id=visual_id, user_id=user_id)
    if visual:
        visual.chart_title = title
        db.commit()
        db.refresh(visual)
    return visual


def get_tiles_for_dashboard(db: Session, *, dashboard_id: str, user_id: str) -> list[tuple[DashboardVisual, str | None]]:
    """
    Every tile of a dashboard in board order, each with the id of the chat its answer came from (None once that chat
    was deleted). Tiles that were never placed (no position) go last, in the order they were pinned.
    """
    unplaced_last = case((DashboardVisual.position.is_(None), 1), else_=0)
    return (
        db.query(DashboardVisual, Message.conversation_id)
        .outerjoin(Message, DashboardVisual.message_id == Message.id)
        .filter(DashboardVisual.dashboard_id == dashboard_id, DashboardVisual.user_id == user_id)
        .order_by(unplaced_last, DashboardVisual.position, DashboardVisual.added_at, DashboardVisual.id)
        .all()
    )


def get_visual_by_id(db: Session, *, visual_id: str, user_id: str) -> DashboardVisual | None:
    """
    Retrieves a single dashboard visual by ID, scoped to the user.
    """
    return (
        db.query(DashboardVisual)
        .filter(DashboardVisual.id == visual_id, DashboardVisual.user_id == user_id)
        .first()
    )


def get_visuals_for_dashboard(
    db: Session,
    *,
    dashboard_id: str,
    user_id: str,
    skip: int = 0,
    limit: int = 100,
) -> tuple[list[DashboardVisual], int]:
    """
    Retrieves paginated visuals for a specific dashboard.
    """
    query = db.query(DashboardVisual).filter(
        DashboardVisual.dashboard_id == dashboard_id,
        DashboardVisual.user_id == user_id,
    )

    total_count = query.count()
    visuals = query.order_by(desc(DashboardVisual.added_at)).offset(skip).limit(limit).all()

    return visuals, total_count


def delete_visual_from_dashboard(
    db: Session,
    *,
    visual_id: str,
    dashboard_id: str,
    user_id: str,
) -> bool:
    """
    Removes a single visual from a dashboard.
    """
    db_visual = (
        db.query(DashboardVisual)
        .filter(
            DashboardVisual.id == visual_id,
            DashboardVisual.dashboard_id == dashboard_id,
            DashboardVisual.user_id == user_id,
        )
        .first()
    )
    if db_visual:
        db.delete(db_visual)
        db.commit()
        return True
    return False
