"""End-to-end ingestion against the real PostgreSQL database.

Test data uses a reserved ITEM range, a reserved people-name prefix and a reserved
source file prefix, and is removed before and after every test.
"""

from collections.abc import Callable, Iterator, Sequence
from datetime import datetime
from decimal import Decimal
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.database import get_engine
from app.db.seed import CANONICAL_AREAS
from app.domain.priority import calculate_priority_score
from app.ingestion.loader import IngestionFailedError, IngestionSummary, ingest_file
from app.models import Area, Demand, IngestionError, IngestionRun, Person

ITEM_BASE = 990_000
ITEM_RANGE = (ITEM_BASE, ITEM_BASE + 999)
NAME_PREFIX = "Pytest US05"
SOURCE_PREFIX = "pytest_us05_"
AREA_SPELLINGS = ("TI", "t.i.c", "Segurança", "banco de dados", "Infraestrutura")
VALID_ROWS = 5

WriteWorkbook = Callable[..., Path]


def _cleanup() -> None:
    run_ids = select(IngestionRun.id).where(IngestionRun.source_name.like(f"{SOURCE_PREFIX}%"))
    with get_engine().begin() as conn:
        conn.execute(delete(Demand).where(Demand.external_item_code.between(*ITEM_RANGE)))
        conn.execute(delete(IngestionError).where(IngestionError.run_id.in_(run_ids)))
        conn.execute(
            delete(IngestionRun).where(IngestionRun.source_name.like(f"{SOURCE_PREFIX}%"))
        )
        conn.execute(delete(Person).where(Person.full_name.like(f"{NAME_PREFIX}%")))


@pytest.fixture(scope="module", autouse=True)
def migrated_schema() -> None:
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture(autouse=True)
def isolated_ingestion_data(migrated_schema: None) -> Iterator[None]:
    with get_engine().begin() as conn:
        for code, name in CANONICAL_AREAS:
            conn.execute(
                pg_insert(Area)
                .values(code=code, name=name)
                .on_conflict_do_nothing(index_elements=["code"])
            )
    _cleanup()
    yield
    _cleanup()


def _row(index: int, **overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "ITEM": ITEM_BASE + index,
        "PROJETO": f"Projeto Teste {index}",
        "OBJETIVO": "Objetivo de teste",
        "ÁREA": AREA_SPELLINGS[index % len(AREA_SPELLINGS)],
        "SOLICITANTE": f"{NAME_PREFIX} Solicitante {index % 2}",
        "RESPONSÁVEL": f"{NAME_PREFIX} Responsavel {index % 3}",
        "STATUS": "Em andamento",
        "IMPACTO": "Alto",
        "URGÊNCIA": "MÉDIO",
        "ESFORÇO": "Baixo",
        "PRIORIDADE": 0,
        "EXIGE DEDICAÇÃO EXCLUSIVA?": "Não",
        "PRAZO ESTIMADO": f"{10 + index} dias",
        "DATA: INÍCIO": datetime(2025, 3, 10) if index % 2 else "10/03/2025",
        "DATA: FIM": "SEM DATA FINAL CADASTRADA",
        "PROGRESSO %": "66,7",
        "OBSERVAÇÃO": "",
    }
    row.update(overrides)
    return row


def _valid_rows() -> list[dict[str, object]]:
    return [_row(index) for index in range(VALID_ROWS)]


def _ingest(path: Path) -> IngestionSummary:
    with Session(get_engine()) as session:
        return ingest_file(session, path)


def _counters(summary: IngestionSummary) -> tuple[int, int, int, int, int, str]:
    return (
        summary.rows_read,
        summary.rows_inserted,
        summary.rows_updated,
        summary.rows_unchanged,
        summary.rows_rejected,
        summary.status,
    )


def _test_demands(session: Session) -> Sequence[Demand]:
    return session.scalars(
        select(Demand)
        .where(Demand.external_item_code.between(*ITEM_RANGE))
        .order_by(Demand.external_item_code)
    ).all()


def _updated_at_by_item(session: Session) -> dict[int | None, datetime]:
    return {demand.external_item_code: demand.updated_at for demand in _test_demands(session)}


def _total_demands(session: Session) -> int:
    return session.scalar(select(func.count()).select_from(Demand)) or 0


def test_first_run_inserts_all_valid_rows(write_workbook: WriteWorkbook) -> None:
    path = write_workbook(_valid_rows(), name=f"{SOURCE_PREFIX}first.xlsx")

    summary = _ingest(path)

    assert _counters(summary) == (VALID_ROWS, VALID_ROWS, 0, 0, 0, "SUCCESS")
    assert len(summary.file_hash) == 64
    with Session(get_engine()) as session:
        demands = _test_demands(session)
        run = session.get(IngestionRun, summary.run_id)
        area_codes = dict(session.execute(select(Area.id, Area.code)).tuples().all())
        people = session.scalars(
            select(Person.full_name).where(Person.full_name.like(f"{NAME_PREFIX}%"))
        ).all()

    assert run is not None
    assert (run.status, run.rows_read, run.rows_inserted, run.executed_by) == (
        "SUCCESS",
        VALID_ROWS,
        VALID_ROWS,
        None,
    )
    assert run.file_hash == summary.file_hash
    assert len(demands) == VALID_ROWS
    first = demands[0]
    assert first.priority_score == calculate_priority_score("HIGH", "MEDIUM", "LOW")
    assert first.progress_pct == Decimal("66.70")
    assert first.end_date is None
    assert first.requires_exclusive_dedication is False
    assert first.estimated_days == 10
    assert len(first.source_hash or "") == 64
    assert {area_codes[d.area_id] for d in demands} == {
        "TI",
        "SEGURANCA",
        "BANCO_DE_DADOS",
        "INFRAESTRUTURA",
    }
    assert sorted(people) == sorted(set(people))
    assert len(people) == 5


def test_second_run_with_same_file_is_idempotent(write_workbook: WriteWorkbook) -> None:
    path = write_workbook(_valid_rows(), name=f"{SOURCE_PREFIX}same.xlsx")
    first = _ingest(path)
    with Session(get_engine()) as session:
        updated_before = _updated_at_by_item(session)
        total_before = _total_demands(session)
        people_before = session.scalar(select(func.count()).select_from(Person))

    second = _ingest(path)

    assert first.status == "SUCCESS"
    assert _counters(second) == (VALID_ROWS, 0, 0, VALID_ROWS, 0, "SUCCESS")
    assert second.file_hash == first.file_hash
    with Session(get_engine()) as session:
        assert _total_demands(session) == total_before
        assert _updated_at_by_item(session) == updated_before
        assert session.scalar(select(func.count()).select_from(Person)) == people_before


def test_changing_one_row_updates_only_that_row(write_workbook: WriteWorkbook) -> None:
    rows = _valid_rows()
    _ingest(write_workbook(rows, name=f"{SOURCE_PREFIX}base.xlsx"))
    with Session(get_engine()) as session:
        before = {
            d.external_item_code: (d.created_at, d.updated_at) for d in _test_demands(session)
        }

    rows[2] = _row(2, **{"PROGRESSO %": "80%"})
    summary = _ingest(write_workbook(rows, name=f"{SOURCE_PREFIX}changed.xlsx"))

    assert _counters(summary) == (VALID_ROWS, 0, 1, VALID_ROWS - 1, 0, "SUCCESS")
    changed_item = ITEM_BASE + 2
    with Session(get_engine()) as session:
        demands = {d.external_item_code: d for d in _test_demands(session)}

    assert demands[changed_item].progress_pct == Decimal("80.00")
    assert demands[changed_item].created_at == before[changed_item][0]
    assert demands[changed_item].updated_at > before[changed_item][1]
    for item, (created_at, updated_at) in before.items():
        if item != changed_item:
            assert (demands[item].created_at, demands[item].updated_at) == (created_at, updated_at)


def test_corrupted_row_is_quarantined_and_valid_rows_are_loaded(
    write_workbook: WriteWorkbook,
) -> None:
    rows = [_row(0), _row(1), _row(2)]
    rows.insert(
        2,
        _row(
            3,
            **{
                "IMPACTO": "Altíssimo",
                "PRAZO ESTIMADO": "0 dias",
                "DATA: INÍCIO": "31/02/2025",
            },
        ),
    )
    path = write_workbook(rows, name=f"{SOURCE_PREFIX}corrupted.xlsx")

    summary = _ingest(path)

    assert _counters(summary) == (4, 3, 0, 0, 1, "PARTIAL")
    with Session(get_engine()) as session:
        run = session.get(IngestionRun, summary.run_id)
        errors = session.scalars(
            select(IngestionError).where(IngestionError.run_id == summary.run_id)
        ).all()
        payload_type = session.scalar(
            text(
                "SELECT jsonb_typeof(raw_payload) FROM public.ingestion_errors "
                "WHERE run_id = :run_id"
            ),
            {"run_id": summary.run_id},
        )
        loaded = [d.external_item_code for d in _test_demands(session)]

    assert run is not None
    assert (run.status, run.rows_rejected, run.rows_inserted) == ("PARTIAL", 1, 3)
    assert len(errors) == 1
    error = errors[0]
    assert error.row_number == 4  # header on row 1, corrupted row is the 3rd data row
    assert payload_type == "object"
    assert error.raw_payload["ITEM"] == ITEM_BASE + 3
    assert error.raw_payload["IMPACTO"] == "Altíssimo"
    for field in ("impact", "estimated_days", "start_date"):
        assert field in error.error_reason
    assert loaded == [ITEM_BASE, ITEM_BASE + 1, ITEM_BASE + 2]


def test_batch_without_valid_rows_is_failed(write_workbook: WriteWorkbook) -> None:
    rows = [_row(0, **{"ÁREA": "Financeiro"}), _row(1, **{"PROGRESSO %": "150%"})]

    summary = _ingest(write_workbook(rows, name=f"{SOURCE_PREFIX}all_invalid.xlsx"))

    assert _counters(summary) == (2, 0, 0, 0, 2, "FAILED")
    with Session(get_engine()) as session:
        assert _test_demands(session) == []
        error_count = session.scalar(
            select(func.count())
            .select_from(IngestionError)
            .where(IngestionError.run_id == summary.run_id)
        )
    assert error_count == 2


def test_fatal_format_error_marks_run_failed(write_workbook: WriteWorkbook) -> None:
    path = write_workbook(_valid_rows(), name=f"{SOURCE_PREFIX}wrong_sheet.xlsx", sheet_name="X")

    with pytest.raises(IngestionFailedError) as exc_info:
        _ingest(path)

    with Session(get_engine()) as session:
        run = session.get(IngestionRun, exc_info.value.run_id)
        assert _test_demands(session) == []
    assert run is not None
    assert run.status == "FAILED"
    assert "Projetos" in exc_info.value.reason
