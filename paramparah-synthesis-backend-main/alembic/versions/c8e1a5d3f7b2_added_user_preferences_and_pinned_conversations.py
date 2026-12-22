"""added user preferences and pinned conversations

users.preferences: a JSON object of the user's UI preferences (default answer view, theme, number format), returned
by /users/me and changed by PATCH /users/me/preferences. NULL = no preference chosen, every key has a default.
conversations.pinned_at: when the user pinned the conversation (NULL = not pinned); pinned chats list first.
Both additive and nullable, so the previous backend keeps working against the new schema: run this BEFORE deploying
the new code, because get_current_user loads the whole users row on every request ("Unknown column" otherwise).

Revision ID: c8e1a5d3f7b2
Revises: f2b8c4d6e9a1
Create Date: 2026-10-19 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = 'c8e1a5d3f7b2'
down_revision: Union[str, Sequence[str], None] = 'f2b8c4d6e9a1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column('users', sa.Column('preferences', sa.JSON(), nullable=True))
    op.add_column('conversations', sa.Column('pinned_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column('conversations', 'pinned_at')
    op.drop_column('users', 'preferences')
