"""dropped saved_charts

The Saved Charts feature was removed (the dashboard replaces it): its endpoints, share links and table are gone.
THIS DROPS THE DATA of every saved chart. The answers themselves stay in their chats and can be pinned to a dashboard.
Back up `saved_charts` first if anyone needs it.

Revision ID: b5e9c1d7a3f6
Revises: a7c3e9f1b5d2
Create Date: 2026-10-24 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql


# revision identifiers, used by Alembic.
revision: str = 'b5e9c1d7a3f6'
down_revision: Union[str, Sequence[str], None] = 'a7c3e9f1b5d2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.drop_table('saved_charts')


def downgrade() -> None:
    """Downgrade schema: the empty table as it was (the saved charts themselves are not restored)."""
    op.create_table('saved_charts',
    sa.Column('id', mysql.CHAR(length=36), nullable=False),
    sa.Column('title', sa.String(length=255), nullable=False),
    sa.Column('user_id', mysql.CHAR(length=36), nullable=False),
    sa.Column('message_id', mysql.CHAR(length=36), nullable=True),
    sa.Column('chart_data', sa.JSON(), nullable=False),
    sa.Column('chart_config', sa.JSON(), nullable=True),
    sa.Column('sql_query', sa.Text(), nullable=True),
    sa.Column('time_period', sa.JSON(), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
    sa.Column('chart_data_updated_at', sa.DateTime(timezone=True), nullable=True),
    sa.Column('share_token', sa.String(length=255), nullable=True),
    sa.Column('share_token_expires_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['message_id'], ['messages.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['user_id'], ['users.id'], ),
    sa.PrimaryKeyConstraint('id')
    )
