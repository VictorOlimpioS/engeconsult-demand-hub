"""Transactional and idempotent loader: PostgreSQL upsert into `demands` plus quarantine.

Flow: hash the file bytes, open an `ingestion_runs` record (RUNNING), sanitize the
workbook, resolve areas/people, upsert every valid row inside one transaction (each row
guarded by a SAVEPOINT), persist rejected rows in `ingestion_errors` and close the run
with the real counters.
"""

import hashlib
import io
import logging
import uuid
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from sqlalchemy import func, literal_column, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import DataError, IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.ingestion.sanitizer import (
    JsonScalar,
    RowError,
    SanitizationResult,
    SanitizedDemand,
    SpreadsheetFormatError,
    sanitize_workbook,
)
from app.models import Area, Demand, IngestionError, IngestionRun, Person

logger = logging.getLogger(__name__)

STATUS_RUNNING = "RUNNING"
STATUS_SUCCESS = "SUCCESS"
STATUS_PARTIAL = "PARTIAL"
STATUS_FAILED = "FAILED"

# Columns overwritten when an existing demand changes (audit creation fields are preserved).
_UPSERT_COLUMNS: tuple[str, ...] = (
    "source_hash",
    "project_name",
    "objective",
    "area_id",
    "requester_id",
    "owner_id",
    "status",
    "impact",
    "urgency",
    "effort",
    "priority_score",
    "requires_exclusive_dedication",
    "estimated_days",
    "start_date",
    "end_date",
    "progress_pct",
    "observation",
)


class AreasNotSeededError(RuntimeError):
    """The canonical areas required by the batch are missing from `areas`."""


class IngestionFailedError(RuntimeError):
    """Fatal failure; the run was recorded as FAILED and no demand change was committed."""

    def __init__(self, run_id: uuid.UUID, reason: str) -> None:
        super().__init__(reason)
        self.run_id = run_id
        self.reason = reason


@dataclass(frozen=True, slots=True)
class IngestionSummary:
    run_id: uuid.UUID
    source_name: str
    file_hash: str
    status: str
    rows_read: int
    rows_inserted: int
    rows_updated: int
    rows_unchanged: int
    rows_rejected: int

    def as_dict(self) -> dict[str, str | int]:
        data = asdict(self)
        data["run_id"] = str(self.run_id)
        return data


def compute_file_hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def resolve_run_status(valid_rows: int, rejected_rows: int) -> str:
    """SUCCESS without rejections, PARTIAL with both, FAILED when nothing valid was loaded."""
    if valid_rows == 0:
        return STATUS_FAILED
    if rejected_rows == 0:
        return STATUS_SUCCESS
    return STATUS_PARTIAL


def _resolve_area_ids(session: Session, codes: Iterable[str]) -> dict[str, int]:
    area_ids = {code: area_id for code, area_id in session.execute(select(Area.code, Area.id))}
    if not area_ids:
        raise AreasNotSeededError(
            "tabela 'areas' vazia; execute 'python -m app.db.seed' antes da ingestao"
        )
    missing = sorted(set(codes) - area_ids.keys())
    if missing:
        raise AreasNotSeededError(
            "areas canonicas ausentes na tabela 'areas': "
            + ", ".join(missing)
            + "; execute 'python -m app.db.seed' antes da ingestao"
        )
    return area_ids


def _ensure_people(session: Session, names: set[str]) -> dict[str, int]:
    """Idempotently insert people by `full_name` and return the name -> id mapping."""
    if not names:
        return {}
    ordered = sorted(names)
    session.execute(
        pg_insert(Person)
        .values([{"full_name": name} for name in ordered])
        .on_conflict_do_nothing(index_elements=["full_name"])
    )
    rows = session.execute(
        select(Person.full_name, Person.id).where(Person.full_name.in_(ordered))
    )
    return {full_name: person_id for full_name, person_id in rows}


def _upsert_demand(session: Session, values: dict[str, Any]) -> bool | None:
    """Upsert one demand. True = inserted, False = updated, None = unchanged (same hash)."""
    statement = pg_insert(Demand).values(**values)
    excluded = statement.excluded
    assignments: dict[str, Any] = {column: excluded[column] for column in _UPSERT_COLUMNS}
    assignments["updated_at"] = func.now()
    assignments["updated_by"] = None
    statement = statement.on_conflict_do_update(
        index_elements=["external_item_code"],
        set_=assignments,
        where=Demand.source_hash.is_distinct_from(excluded.source_hash),
    ).returning(literal_column("(xmax = 0)").label("inserted"))
    row = session.execute(statement).first()
    if row is None:
        return None
    return bool(row.inserted)


def _demand_values(
    demand: SanitizedDemand, area_ids: dict[str, int], people_ids: dict[str, int]
) -> dict[str, Any]:
    return {
        "external_item_code": demand.external_item_code,
        "source_hash": demand.source_hash,
        "project_name": demand.project_name,
        "objective": demand.objective,
        "area_id": area_ids[demand.area_code],
        "requester_id": people_ids[demand.requester_name],
        "owner_id": people_ids[demand.owner_name],
        "status": demand.status,
        "impact": demand.impact,
        "urgency": demand.urgency,
        "effort": demand.effort,
        "priority_score": demand.priority_score,
        "requires_exclusive_dedication": demand.requires_exclusive_dedication,
        "estimated_days": demand.estimated_days,
        "start_date": demand.start_date,
        "end_date": demand.end_date,
        "progress_pct": demand.progress_pct,
        "observation": demand.observation,
    }


def _sanitized_payload(demand: SanitizedDemand) -> dict[str, JsonScalar]:
    payload: dict[str, JsonScalar] = {}
    for key, value in asdict(demand).items():
        if value is None or isinstance(value, (bool, int, str)):
            payload[key] = value
        else:
            payload[key] = str(value)
    return payload


def _constraint_name(exc: SQLAlchemyError) -> str:
    original = getattr(exc, "orig", None)
    diag = getattr(original, "diag", None)
    name = getattr(diag, "constraint_name", None)
    return str(name) if name else type(original or exc).__name__


def _load(
    session: Session, run_id: uuid.UUID, result: SanitizationResult
) -> tuple[str, dict[str, int]]:
    """Upsert valid rows, quarantine rejected ones and update the run; no commit here."""
    area_ids = _resolve_area_ids(session, {demand.area_code for demand in result.valid})
    people_ids = _ensure_people(
        session,
        {demand.requester_name for demand in result.valid}
        | {demand.owner_name for demand in result.valid},
    )

    inserted = updated = unchanged = 0
    errors: list[RowError] = list(result.errors)
    for demand in result.valid:
        values = _demand_values(demand, area_ids, people_ids)
        try:
            with session.begin_nested():
                outcome = _upsert_demand(session, values)
        except (IntegrityError, DataError) as exc:
            errors.append(
                RowError(
                    row_number=demand.row_number,
                    raw_payload=_sanitized_payload(demand),
                    error_reason=f"rejeitada pelo banco de dados: {_constraint_name(exc)}",
                )
            )
            continue
        if outcome is None:
            unchanged += 1
        elif outcome:
            inserted += 1
        else:
            updated += 1

    session.add_all(
        IngestionError(
            run_id=run_id,
            row_number=error.row_number,
            raw_payload=dict(error.raw_payload),
            error_reason=error.error_reason,
        )
        for error in errors
    )

    rejected = len(errors)
    status = resolve_run_status(inserted + updated + unchanged, rejected)
    counters = {
        "rows_read": result.rows_read,
        "rows_inserted": inserted,
        "rows_updated": updated,
        "rows_unchanged": unchanged,
        "rows_rejected": rejected,
    }
    session.execute(
        update(IngestionRun).where(IngestionRun.id == run_id).values(status=status, **counters)
    )
    if result.duplicates_discarded:
        logger.warning(
            "Run %s discarded %s duplicated ITEM occurrence(s)",
            run_id,
            result.duplicates_discarded,
        )
    return status, counters


def _mark_failed(session: Session, run_id: uuid.UUID, rows_read: int) -> None:
    try:
        session.execute(
            update(IngestionRun)
            .where(IngestionRun.id == run_id)
            .values(status=STATUS_FAILED, rows_read=rows_read)
        )
        session.commit()
    except SQLAlchemyError:
        session.rollback()
        logger.error("Could not mark ingestion run %s as FAILED", run_id)


def ingest_file(
    session: Session, path: Path, *, source_name: str | None = None
) -> IngestionSummary:
    """Run the full idempotent ingestion of an `.xlsx` file and return the run summary."""
    data = path.read_bytes()
    file_hash = compute_file_hash(data)
    effective_source = source_name or path.name

    run = IngestionRun(
        source_name=effective_source, file_hash=file_hash, status=STATUS_RUNNING, executed_by=None
    )
    session.add(run)
    session.flush()
    run_id = run.id
    session.commit()

    rows_read = 0
    try:
        result = sanitize_workbook(io.BytesIO(data))
        rows_read = result.rows_read
        status, counters = _load(session, run_id, result)
        session.commit()
    except Exception as exc:
        session.rollback()
        _mark_failed(session, run_id, rows_read)
        if isinstance(exc, (SpreadsheetFormatError, AreasNotSeededError)):
            reason = str(exc)
        else:
            reason = f"erro inesperado durante a ingestao ({type(exc).__name__})"
        logger.error("Ingestion run %s failed: %s", run_id, reason)
        raise IngestionFailedError(run_id, reason) from exc

    summary = IngestionSummary(
        run_id=run_id, source_name=effective_source, file_hash=file_hash, status=status, **counters
    )
    logger.info(
        "Ingestion run %s finished: status=%s read=%s inserted=%s updated=%s "
        "unchanged=%s rejected=%s",
        summary.run_id,
        summary.status,
        summary.rows_read,
        summary.rows_inserted,
        summary.rows_updated,
        summary.rows_unchanged,
        summary.rows_rejected,
    )
    return summary
