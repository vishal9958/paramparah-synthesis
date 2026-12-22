"""added time_period to messages, saved_charts and dashboard_visuals

time_period: the period of an answer (app.services.period.model): the specs the question named, whether each one rolls
with the calendar or is fixed, the dates it was last run for, and the SQL template that makes it editable. NULL = the
answer has no tracked period (every answer made before this, and questions that name none); those keep running their
stored SQL exactly as before.
All additive and nullable, so the previous backend keeps working against the new schema: run this BEFORE deploying
the new code.

Revision ID: a7c3e9f1b5d2
Revises: d9a4e6b2c8f1
Create Date: 2026-10-22 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'a7c3e9f1b5d2'
down_revision: Union[str, Sequence[str], None] = 'd9a4e6b2c8f1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('messages', sa.Column('time_period', sa.JSON(), nullable=True))
    op.add_column('saved_charts', sa.Column('time_period', sa.JSON(), nullable=True))
    op.add_column('dashboard_visuals', sa.Column('time_period', sa.JSON(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('dashboard_visuals', 'time_period')
    op.drop_column('saved_charts', 'time_period')
    op.drop_column('messages', 'time_period')
