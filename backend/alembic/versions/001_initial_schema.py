"""initial schema

Revision ID: 001_initial_schema
Revises:
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "001_initial_schema"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_NOW = sa.text("now()")
_UUID = sa.text("gen_random_uuid()")


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=_UUID, nullable=False),
        sa.Column("username", sa.String(100), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default=sa.text("true"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=_NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=_NOW, nullable=False),
        sa.CheckConstraint("role IN ('admin', 'viewer')", name="role"),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
        sa.UniqueConstraint("username", name="uq_users_username"),
        schema="public",
    )

    op.create_table(
        "areas",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("code", sa.String(50), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=_NOW, nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_areas"),
        sa.UniqueConstraint("code", name="uq_areas_code"),
        schema="public",
    )

    op.create_table(
        "people",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("full_name", sa.String(200), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=_NOW, nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_people"),
        sa.UniqueConstraint("full_name", name="uq_people_full_name"),
        schema="public",
    )

    op.create_table(
        "demands",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=_UUID, nullable=False),
        sa.Column("external_item_code", sa.Integer(), nullable=True),
        sa.Column("source_hash", sa.CHAR(64), nullable=True),
        sa.Column("project_name", sa.String(255), nullable=False),
        sa.Column("objective", sa.String(1000), nullable=False),
        sa.Column("area_id", sa.Integer(), nullable=False),
        sa.Column("requester_id", sa.Integer(), nullable=False),
        sa.Column("owner_id", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("impact", sa.String(20), nullable=False),
        sa.Column("urgency", sa.String(20), nullable=False),
        sa.Column("effort", sa.String(20), nullable=False),
        sa.Column("priority_score", sa.Numeric(5, 2), nullable=False),
        sa.Column("requires_exclusive_dedication", sa.Boolean(), nullable=False),
        sa.Column("estimated_days", sa.Integer(), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("progress_pct", sa.Numeric(5, 2), nullable=False),
        sa.Column("observation", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=_NOW, nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=_NOW, nullable=False),
        sa.Column("created_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("updated_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED', 'COMPLETED', 'CANCELLED')",
            name="status",
        ),
        sa.CheckConstraint(
            "impact IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')", name="impact"
        ),
        sa.CheckConstraint(
            "urgency IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')", name="urgency"
        ),
        sa.CheckConstraint(
            "effort IN ('LOW', 'MEDIUM', 'HIGH', 'VERY_HIGH')", name="effort"
        ),
        sa.CheckConstraint("estimated_days > 0", name="estimated_days"),
        sa.CheckConstraint("progress_pct BETWEEN 0 AND 100", name="progress_pct"),
        sa.ForeignKeyConstraint(
            ["area_id"], ["public.areas.id"], name="fk_demands_area_id_areas"
        ),
        sa.ForeignKeyConstraint(
            ["requester_id"], ["public.people.id"], name="fk_demands_requester_id_people"
        ),
        sa.ForeignKeyConstraint(
            ["owner_id"], ["public.people.id"], name="fk_demands_owner_id_people"
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["public.users.id"], name="fk_demands_created_by_users"
        ),
        sa.ForeignKeyConstraint(
            ["updated_by"], ["public.users.id"], name="fk_demands_updated_by_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_demands"),
        sa.UniqueConstraint("external_item_code", name="uq_demands_external_item_code"),
        schema="public",
    )
    for column in ("area_id", "requester_id", "owner_id", "status", "priority_score"):
        op.create_index(f"ix_demands_{column}", "demands", [column], schema="public")

    op.create_table(
        "ingestion_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), server_default=_UUID, nullable=False),
        sa.Column("source_name", sa.String(255), nullable=False),
        sa.Column("file_hash", sa.CHAR(64), nullable=False),
        sa.Column("rows_read", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("rows_inserted", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("rows_updated", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("rows_unchanged", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("rows_rejected", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("executed_at", sa.DateTime(timezone=True), server_default=_NOW, nullable=False),
        sa.Column("executed_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED')",
            name="status",
        ),
        sa.ForeignKeyConstraint(
            ["executed_by"], ["public.users.id"], name="fk_ingestion_runs_executed_by_users"
        ),
        sa.PrimaryKeyConstraint("id", name="pk_ingestion_runs"),
        schema="public",
    )

    op.create_table(
        "ingestion_errors",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("row_number", sa.Integer(), nullable=False),
        sa.Column("raw_payload", postgresql.JSONB(), nullable=False),
        sa.Column("error_reason", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=_NOW, nullable=False),
        sa.ForeignKeyConstraint(
            ["run_id"],
            ["public.ingestion_runs.id"],
            name="fk_ingestion_errors_run_id_ingestion_runs",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_ingestion_errors"),
        schema="public",
    )
    op.create_index("ix_ingestion_errors_run_id", "ingestion_errors", ["run_id"], schema="public")


def downgrade() -> None:
    op.drop_index("ix_ingestion_errors_run_id", table_name="ingestion_errors", schema="public")
    op.drop_table("ingestion_errors", schema="public")
    op.drop_table("ingestion_runs", schema="public")
    for column in ("priority_score", "status", "owner_id", "requester_id", "area_id"):
        op.drop_index(f"ix_demands_{column}", table_name="demands", schema="public")
    op.drop_table("demands", schema="public")
    op.drop_table("people", schema="public")
    op.drop_table("areas", schema="public")
    op.drop_table("users", schema="public")
