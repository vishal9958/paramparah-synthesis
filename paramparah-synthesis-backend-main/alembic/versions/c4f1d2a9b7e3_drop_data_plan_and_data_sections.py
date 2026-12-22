"""drop data_plan and data_sections from messages

The data planner is gone: a message is one SQL query again, stored in the normal
sql_query / chart_config / chart_data columns. Run
scripts/backfill_planner_messages.py (--apply, then --verify) BEFORE this
migration: it moves the planner-era data into those columns, and this drop is
otherwise irreversible (downgrade only re-creates the empty columns).

Revision ID: c4f1d2a9b7e3
Revises: a63acdda1ce9
Create Date: 2026-10-16 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'c4f1d2a9b7e3'
down_revision: Union[str, Sequence[str], None] = 'a63acdda1ce9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_column('messages', 'data_sections')
    op.drop_column('messages', 'data_plan')


def downgrade() -> None:
    """Downgrade schema (the columns come back empty; restore the data from the backfill script's backup file)."""
    op.add_column('messages', sa.Column('data_plan', sa.JSON(), nullable=True))
    op.add_column('messages', sa.Column('data_sections', sa.JSON(), nullable=True))
