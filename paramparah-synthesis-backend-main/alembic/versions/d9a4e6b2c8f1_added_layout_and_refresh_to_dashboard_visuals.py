"""added layout and refresh state to dashboard_visuals

dashboard_visuals.position: the tile's place on its dashboard (0 first). Existing tiles are numbered per dashboard in
the order they were pinned (oldest first); a new pin goes last.
dashboard_visuals.size: the size preset the user chose for the tile ('s' | 'w' | 'm' | 'l'); NULL = the default for
its kind of answer, which the frontend decides.
dashboard_visuals.refreshed_at / refresh_error: when the tile's numbers were last re-run, and why the last re-run
failed (a short user-safe sentence), so the dashboard can say "updated 5m ago" / "couldn't refresh".
All additive and nullable, so the previous backend keeps working against the new schema: run this BEFORE deploying
the new code.

Revision ID: d9a4e6b2c8f1
Revises: c8e1a5d3f7b2
Create Date: 2026-10-20 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import context, op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'd9a4e6b2c8f1'
down_revision: Union[str, Sequence[str], None] = 'c8e1a5d3f7b2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('dashboard_visuals', sa.Column('position', sa.Integer(), nullable=True))
    op.add_column('dashboard_visuals', sa.Column('size', sa.String(length=8), nullable=True))
    op.add_column('dashboard_visuals', sa.Column('refreshed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('dashboard_visuals', sa.Column('refresh_error', sa.String(length=255), nullable=True))

    # Number the tiles that exist, per dashboard, in the order they were pinned. (Data work, so not in --sql mode.)
    if context.is_offline_mode():
        return
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT id, dashboard_id FROM dashboard_visuals ORDER BY dashboard_id, added_at, id")).fetchall()
    next_position: dict[str, int] = {}
    for visual_id, dashboard_id in rows:
        position = next_position.get(dashboard_id, 0)
        next_position[dashboard_id] = position + 1
        bind.execute(sa.text("UPDATE dashboard_visuals SET position = :position WHERE id = :id"), {"position": position, "id": visual_id})


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('dashboard_visuals', 'refresh_error')
    op.drop_column('dashboard_visuals', 'refreshed_at')
    op.drop_column('dashboard_visuals', 'size')
    op.drop_column('dashboard_visuals', 'position')
