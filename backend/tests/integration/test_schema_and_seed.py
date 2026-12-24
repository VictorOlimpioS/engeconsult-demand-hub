from collections.abc import Iterator
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_engine
from app.db.seed import run_seed
from app.models import Area, User


@pytest.fixture(scope="module", autouse=True)
def migrated_schema() -> None:
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture
def connection() -> Iterator[Connection]:
    """Connection inside a transaction that is always rolled back."""
    with get_engine().connect() as conn:
        transaction = conn.begin()
        try:
            yield conn
        finally:
            transaction.rollback()


def _insert_user(conn: Connection, role: str) -> None:
    conn.execute(
        text(
            "INSERT INTO public.users (username, password_hash, role) "
            "VALUES ('tmp_user', 'x', :role)"
        ),
        {"role": role},
    )


def _insert_demand(conn: Connection, **overrides: Any) -> None:
    conn.execute(text("INSERT INTO public.areas (code, name) VALUES ('TMP', 'Tmp')"))
    conn.execute(text("INSERT INTO public.people (full_name) VALUES ('Pessoa Tmp')"))
    values: dict[str, Any] = {
        "status": "PLANNING",
        "impact": "LOW",
        "urgency": "LOW",
        "effort": "LOW",
        "estimated_days": 5,
        "progress_pct": 10,
    }
    values.update(overrides)
    conn.execute(
        text(
            "INSERT INTO public.demands (project_name, objective, area_id, requester_id, "
            "owner_id, status, impact, urgency, effort, priority_score, "
            "requires_exclusive_dedication, estimated_days, start_date, progress_pct) "
            "SELECT 'P', 'O', a.id, p.id, p.id, :status, :impact, :urgency, :effort, 1.00, false, "
            ":estimated_days, current_date, :progress_pct "
            "FROM public.areas a, public.people p "
            "WHERE a.code = 'TMP' AND p.full_name = 'Pessoa Tmp'"
        ),
        values,
    )


def test_valid_demand_and_user_are_accepted(connection: Connection) -> None:
    _insert_user(connection, "admin")
    _insert_demand(connection)


def test_invalid_user_role_is_rejected(connection: Connection) -> None:
    with pytest.raises(IntegrityError):
        _insert_user(connection, "superuser")


def test_invalid_demand_status_is_rejected(connection: Connection) -> None:
    with pytest.raises(IntegrityError):
        _insert_demand(connection, status="DONE")


@pytest.mark.parametrize(
    ("column", "invalid_value"),
    [("impact", "EXTREME"), ("urgency", "EXTREME"), ("effort", "CRITICAL")],
)
def test_invalid_demand_domain_value_is_rejected(
    connection: Connection, column: str, invalid_value: str
) -> None:
    with pytest.raises(IntegrityError):
        _insert_demand(connection, **{column: invalid_value})


def _insert_ingestion_run(conn: Connection, status: str) -> None:
    conn.execute(
        text(
            "INSERT INTO public.ingestion_runs (source_name, file_hash, status) "
            "VALUES ('src.xlsx', :file_hash, :status)"
        ),
        {"file_hash": "a" * 64, "status": status},
    )


@pytest.mark.parametrize("status", ["RUNNING", "SUCCESS", "PARTIAL", "FAILED"])
def test_valid_ingestion_run_status_is_accepted(connection: Connection, status: str) -> None:
    _insert_ingestion_run(connection, status)


def test_invalid_ingestion_run_status_is_rejected(connection: Connection) -> None:
    with pytest.raises(IntegrityError):
        _insert_ingestion_run(connection, "DONE")


@pytest.mark.parametrize("days", [0, -1])
def test_non_positive_estimated_days_is_rejected(connection: Connection, days: int) -> None:
    with pytest.raises(IntegrityError):
        _insert_demand(connection, estimated_days=days)


@pytest.mark.parametrize("progress", [-1, 101])
def test_progress_out_of_range_is_rejected(connection: Connection, progress: int) -> None:
    with pytest.raises(IntegrityError):
        _insert_demand(connection, progress_pct=progress)


def _counts(session: Session) -> tuple[int, int, int]:
    areas = session.scalar(select(func.count()).select_from(Area)) or 0
    admins = session.scalar(select(func.count()).select_from(User).where(User.role == "admin"))
    viewers = session.scalar(select(func.count()).select_from(User).where(User.role == "viewer"))
    return areas, admins or 0, viewers or 0


def test_seed_is_idempotent_over_two_runs() -> None:
    settings: Settings = get_settings()
    with Session(get_engine()) as session:
        run_seed(session, settings)
        first = _counts(session)
        run_seed(session, settings)
        second = _counts(session)

        codes = set(session.scalars(select(Area.code)).all())
        hashes = session.scalars(select(User.password_hash)).all()

    assert first == second == (5, 1, 1)
    assert codes == {"TI", "SEGURANCA", "BANCO_DE_DADOS", "DESENVOLVIMENTO", "INFRAESTRUTURA"}
    assert len(hashes) == 2
    assert all(value.startswith("$argon2id$") for value in hashes)
