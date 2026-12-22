# app/models/dashboard.py
import uuid
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship
from sqlalchemy.dialects.mysql import CHAR
from sqlalchemy import Column, ForeignKey, String, JSON, DateTime, Text, Integer

from app.db.base import Base


class Dashboard(Base):
    __tablename__ = "dashboards"

    id = Column(CHAR(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(CHAR(36), ForeignKey("users.id"), nullable=False, index=True)
    dashboard_name = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    user = relationship("User")
    visuals = relationship("DashboardVisual", back_populates="dashboard", cascade="all, delete-orphan")


class DashboardVisual(Base):
    __tablename__ = "dashboard_visuals"

    id = Column(CHAR(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    user_id = Column(CHAR(36), ForeignKey("users.id"), nullable=False, index=True)
    dashboard_id = Column(CHAR(36), ForeignKey("dashboards.id", ondelete="CASCADE"), nullable=False, index=True)
    message_id = Column(CHAR(36), ForeignKey("messages.id", ondelete="SET NULL"), nullable=True, index=True)

    chart_title = Column(String(255), nullable=False)
    sql_query = Column(Text, nullable=True)
    # The period of the answer (app.services.period.model): specs, rolling/fixed, resolved dates and the SQL template.
    time_period = Column(JSON, nullable=True)
    chart_config = Column(JSON, nullable=True)
    chart_data = Column(JSON, nullable=True)

    added_at = Column(DateTime(timezone=True), server_default=func.now())

    # Layout: where the tile sits on its dashboard (0 first) and the size preset the user chose for it
    # ('s' | 'w' | 'm' | 'l'; NULL = the default for its kind of answer, which the frontend decides).
    position = Column(Integer, nullable=True)
    size = Column(String(8), nullable=True)
    # When the numbers were last re-run, and why the last re-run failed (a short user-safe sentence, never raw error text).
    refreshed_at = Column(DateTime(timezone=True), nullable=True)
    refresh_error = Column(String(255), nullable=True)

    # Relationships
    user = relationship("User")
    dashboard = relationship("Dashboard", back_populates="visuals")
    message = relationship("Message")
