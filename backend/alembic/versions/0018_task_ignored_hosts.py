"""Keep explicit per-host ignore markers for failure navigation."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tasks", sa.Column("ignored_hosts", JSONB, nullable=False, server_default="[]"))


def downgrade() -> None:
    op.drop_column("tasks", "ignored_hosts")
