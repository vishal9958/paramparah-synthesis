"""added status, error_code and updated_at to messages

A chat turn now runs detached from the HTTP connection (app.services.chat_runner):
the AI row is created up front with status 'generating', progress is flushed to
it, and it ends 'complete' or 'failed'. Additive and defaulted ('complete' for
every existing row), so the previous backend keeps working against the new
schema: run this BEFORE deploying the new code, which needs the columns.

Rolling the code back afterwards? Fail the in-flight rows first
(UPDATE messages SET status='failed' WHERE status='generating'): the old code
does not filter by status and would feed partial answers into history.

Revision ID: e7a3b5c9d1f4
Revises: c4f1d2a9b7e3
Create Date: 2026-10-17 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'e7a3b5c9d1f4'
down_revision: Union[str, Sequence[str], None] = 'c4f1d2a9b7e3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('messages', sa.Column('status', sa.String(length=16), server_default='complete', nullable=False))
    op.add_column('messages', sa.Column('error_code', sa.String(length=64), nullable=True))
    op.add_column('messages', sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('messages', 'updated_at')
    op.drop_column('messages', 'error_code')
    op.drop_column('messages', 'status')
