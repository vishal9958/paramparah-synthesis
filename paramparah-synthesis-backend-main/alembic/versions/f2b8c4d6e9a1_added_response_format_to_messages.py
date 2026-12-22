"""added response_format to messages

How a data answer was presented (answer / ranking / trend / comparison / breakdown / listing / legacy), chosen by
the response-format classifier and checked against the real result (app.services.response_format). NULL for
every existing row and for non-data answers: readers treat NULL as "legacy". Additive and nullable, so the
previous backend keeps working against the new schema: run this BEFORE deploying the new code, which selects the column.

Revision ID: f2b8c4d6e9a1
Revises: e7a3b5c9d1f4
Create Date: 2026-10-18 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'f2b8c4d6e9a1'
down_revision: Union[str, Sequence[str], None] = 'e7a3b5c9d1f4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('messages', sa.Column('response_format', sa.String(length=32), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('messages', 'response_format')
