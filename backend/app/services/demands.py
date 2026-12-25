import math
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import Select, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased

from app.domain.priority import calculate_priority_score
from app.models import Area, Demand, Person
from app.schemas.demand import (
    DemandCreate,
    DemandListResponse,
    DemandPatch,
    DemandResponse,
    DemandUpdate,
)

_SORT_COLUMNS = {
    "priority_score": Demand.priority_score,
    "created_at": Demand.created_at,
    "start_date": Demand.start_date,
    "project_name": Demand.project_name,
    "progress_pct": Demand.progress_pct,
    "estimated_days": Demand.estimated_days,
}

_PATCH_DIRECT_FIELDS: tuple[str, ...] = (
    "project_name",
    "objective",
    "status",
    "impact",
    "urgency",
    "effort",
    "requires_exclusive_dedication",
    "estimated_days",
    "start_date",
    "end_date",
    "progress_pct",
    "observation",
    "external_item_code",
)


class DemandServiceError(Exception):
    """Domain/service error mapped to a safe HTTP contract at the route boundary."""

    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        message: str,
        details: list[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details


class DemandNotFoundError(DemandServiceError):
    def __init__(self) -> None:
        super().__init__(
            status_code=404,
            code="DEMAND_NOT_FOUND",
            message="Demanda nao encontrada.",
        )


class DemandConflictError(DemandServiceError):
    def __init__(self) -> None:
        super().__init__(
            status_code=409,
            code="DEMAND_CONFLICT",
            message="Ja existe uma demanda com o mesmo external_item_code.",
        )


class DemandValidationError(DemandServiceError):
    def __init__(self, message: str, *, field: str | None = None) -> None:
        details = (
            [{"loc": ["body", field], "msg": message, "type": "value_error"}]
            if field is not None
            else None
        )
        super().__init__(
            status_code=422,
            code="VALIDATION_ERROR",
            message=message,
            details=details,
        )


def _escape_ilike(term: str) -> str:
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _is_external_item_code_conflict(exc: IntegrityError) -> bool:
    orig = exc.orig
    sqlstate = getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)
    if sqlstate != "23505":
        return False
    diag = getattr(orig, "diag", None)
    constraint_name = getattr(diag, "constraint_name", None)
    if constraint_name is not None:
        return constraint_name == "uq_demands_external_item_code"
    return "external_item_code" in str(orig)


def _demand_response_select(requester_alias: Any, owner_alias: Any) -> Select[Any]:
    return (
        select(
            Demand,
            Area.code.label("area_code"),
            Area.name.label("area_name"),
            requester_alias.full_name.label("requester_name"),
            owner_alias.full_name.label("owner_name"),
        )
        .join(Area, Demand.area_id == Area.id)
        .join(requester_alias, Demand.requester_id == requester_alias.id)
        .join(owner_alias, Demand.owner_id == owner_alias.id)
    )


def _build_demand_response(
    demand: Demand,
    *,
    area_code: str,
    area_name: str,
    requester_name: str,
    owner_name: str,
) -> DemandResponse:
    return DemandResponse(
        id=demand.id,
        external_item_code=demand.external_item_code,
        project_name=demand.project_name,
        objective=demand.objective,
        area_code=area_code,
        area_name=area_name,
        requester_name=requester_name,
        owner_name=owner_name,
        status=demand.status,  # type: ignore[arg-type]
        impact=demand.impact,  # type: ignore[arg-type]
        urgency=demand.urgency,  # type: ignore[arg-type]
        effort=demand.effort,  # type: ignore[arg-type]
        priority_score=demand.priority_score,
        requires_exclusive_dedication=demand.requires_exclusive_dedication,
        estimated_days=demand.estimated_days,
        start_date=demand.start_date,
        end_date=demand.end_date,
        progress_pct=demand.progress_pct,
        observation=demand.observation,
        created_at=demand.created_at,
        updated_at=demand.updated_at,
        created_by=demand.created_by,
        updated_by=demand.updated_by,
    )


def _row_to_demand_response(row: Any) -> DemandResponse:
    return _build_demand_response(
        row[0],
        area_code=row.area_code,
        area_name=row.area_name,
        requester_name=row.requester_name,
        owner_name=row.owner_name,
    )


def _resolve_area(db: Session, area_code: str) -> Area:
    area = db.scalar(select(Area).where(Area.code == area_code))
    if area is None:
        raise DemandValidationError("Area informada nao existe.", field="area_code")
    return area


def _get_or_create_person(db: Session, full_name: str) -> Person:
    normalized = full_name.strip()
    if not normalized:
        raise DemandValidationError("Nome de pessoa nao pode ficar em branco.")
    db.execute(
        pg_insert(Person)
        .values(full_name=normalized)
        .on_conflict_do_nothing(index_elements=["full_name"])
    )
    person = db.scalar(select(Person).where(Person.full_name == normalized))
    if person is None:
        raise RuntimeError("Falha ao resolver pessoa apos insercao idempotente.")
    return person


def _commit_or_handle_conflict(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        if _is_external_item_code_conflict(exc):
            raise DemandConflictError() from None
        raise


def list_demands(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
    area_code: str | None = None,
    status: str | None = None,
    owner: str | None = None,
    search: str | None = None,
    sort_by: str = "priority_score",
    sort_order: str = "desc",
) -> DemandListResponse:
    """List demands with pagination, filtering, and allowlisted sorting without N+1 queries."""
    if page < 1:
        raise DemandValidationError("Parametro 'page' deve ser maior ou igual a 1.", field="page")
    if page_size < 1 or page_size > 100:
        raise DemandValidationError(
            "Parametro 'page_size' deve estar entre 1 e 100.", field="page_size"
        )
    if sort_by not in _SORT_COLUMNS:
        raise DemandValidationError("Campo de ordenacao invalido.", field="sort_by")
    if sort_order not in ("asc", "desc"):
        raise DemandValidationError("Direcao de ordenacao invalida.", field="sort_order")

    requester_alias = aliased(Person, name="requester")
    owner_alias = aliased(Person, name="owner")

    conditions: list[Any] = []
    if area_code is not None:
        conditions.append(Area.code == area_code)
    if status is not None:
        conditions.append(Demand.status == status)
    if owner is not None:
        cleaned_owner = owner.strip()
        if cleaned_owner:
            conditions.append(
                owner_alias.full_name.ilike(_escape_ilike(cleaned_owner), escape="\\")
            )
    if search is not None:
        cleaned_search = search.strip()
        if cleaned_search:
            pattern = _escape_ilike(cleaned_search)
            conditions.append(
                or_(
                    Demand.project_name.ilike(pattern, escape="\\"),
                    Demand.objective.ilike(pattern, escape="\\"),
                    Demand.observation.ilike(pattern, escape="\\"),
                    requester_alias.full_name.ilike(pattern, escape="\\"),
                    owner_alias.full_name.ilike(pattern, escape="\\"),
                )
            )

    count_stmt = (
        select(func.count(Demand.id))
        .select_from(Demand)
        .join(Area, Demand.area_id == Area.id)
        .join(requester_alias, Demand.requester_id == requester_alias.id)
        .join(owner_alias, Demand.owner_id == owner_alias.id)
        .where(*conditions)
    )
    total = int(db.scalar(count_stmt) or 0)
    total_pages = math.ceil(total / page_size) if total > 0 else 0
    offset = (page - 1) * page_size

    if total == 0 or offset >= total:
        return DemandListResponse(
            items=[],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    sort_column = _SORT_COLUMNS[sort_by]
    primary_order = sort_column.asc() if sort_order == "asc" else sort_column.desc()
    order_clauses: list[Any] = [primary_order]
    if sort_by != "created_at":
        order_clauses.append(Demand.created_at.desc())
    order_clauses.append(Demand.id.asc())

    rows = db.execute(
        _demand_response_select(requester_alias, owner_alias)
        .where(*conditions)
        .order_by(*order_clauses)
        .limit(page_size)
        .offset(offset)
    ).all()

    return DemandListResponse(
        items=[_row_to_demand_response(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


def get_demand_by_id(db: Session, demand_id: UUID) -> DemandResponse:
    """Return a single demand with area and people names or raise DemandNotFoundError."""
    requester_alias = aliased(Person, name="requester")
    owner_alias = aliased(Person, name="owner")

    row = db.execute(
        _demand_response_select(requester_alias, owner_alias).where(Demand.id == demand_id)
    ).first()
    if row is None:
        raise DemandNotFoundError()
    return _row_to_demand_response(row)


def create_demand(db: Session, payload: DemandCreate, actor_id: UUID) -> DemandResponse:
    """Create a demand with server-calculated priority_score and audit metadata."""
    area = _resolve_area(db, payload.area_code)
    requester = _get_or_create_person(db, payload.requester_name)
    owner = _get_or_create_person(db, payload.owner_name)
    priority_score = calculate_priority_score(payload.impact, payload.urgency, payload.effort)

    demand = Demand(
        external_item_code=payload.external_item_code,
        source_hash=None,
        project_name=payload.project_name,
        objective=payload.objective,
        area_id=area.id,
        requester_id=requester.id,
        owner_id=owner.id,
        status=payload.status,
        impact=payload.impact,
        urgency=payload.urgency,
        effort=payload.effort,
        priority_score=priority_score,
        requires_exclusive_dedication=payload.requires_exclusive_dedication,
        estimated_days=payload.estimated_days,
        start_date=payload.start_date,
        end_date=payload.end_date,
        progress_pct=payload.progress_pct,
        observation=payload.observation,
        created_by=actor_id,
        updated_by=actor_id,
    )
    db.add(demand)
    _commit_or_handle_conflict(db)
    db.refresh(demand)

    return _build_demand_response(
        demand,
        area_code=area.code,
        area_name=area.name,
        requester_name=requester.full_name,
        owner_name=owner.full_name,
    )


def update_demand(
    db: Session, demand_id: UUID, payload: DemandUpdate, actor_id: UUID
) -> DemandResponse:
    """Replace all mutable fields of a demand while preserving created_by/created_at."""
    demand = db.scalar(select(Demand).where(Demand.id == demand_id))
    if demand is None:
        raise DemandNotFoundError()

    area = _resolve_area(db, payload.area_code)
    requester = _get_or_create_person(db, payload.requester_name)
    owner = _get_or_create_person(db, payload.owner_name)
    priority_score = calculate_priority_score(payload.impact, payload.urgency, payload.effort)

    demand.external_item_code = payload.external_item_code
    demand.project_name = payload.project_name
    demand.objective = payload.objective
    demand.area_id = area.id
    demand.requester_id = requester.id
    demand.owner_id = owner.id
    demand.status = payload.status
    demand.impact = payload.impact
    demand.urgency = payload.urgency
    demand.effort = payload.effort
    demand.priority_score = priority_score
    demand.requires_exclusive_dedication = payload.requires_exclusive_dedication
    demand.estimated_days = payload.estimated_days
    demand.start_date = payload.start_date
    demand.end_date = payload.end_date
    demand.progress_pct = payload.progress_pct
    demand.observation = payload.observation
    demand.updated_by = actor_id
    demand.updated_at = datetime.now(UTC)

    _commit_or_handle_conflict(db)
    db.refresh(demand)

    return _build_demand_response(
        demand,
        area_code=area.code,
        area_name=area.name,
        requester_name=requester.full_name,
        owner_name=owner.full_name,
    )


def patch_demand(
    db: Session, demand_id: UUID, payload: DemandPatch, actor_id: UUID
) -> DemandResponse:
    """Partially update a demand, validating resulting dates and recalculating priority_score."""
    demand = db.scalar(select(Demand).where(Demand.id == demand_id))
    if demand is None:
        raise DemandNotFoundError()

    fields = payload.model_fields_set

    effective_start_date = (
        payload.start_date
        if "start_date" in fields and payload.start_date is not None
        else demand.start_date
    )
    effective_end_date = payload.end_date if "end_date" in fields else demand.end_date
    if effective_end_date is not None and effective_end_date < effective_start_date:
        raise DemandValidationError(
            "A data final deve ser maior ou igual a data de inicio.",
            field="end_date",
        )

    if "area_code" in fields and payload.area_code is not None:
        area = _resolve_area(db, payload.area_code)
        demand.area_id = area.id

    if "requester_name" in fields and payload.requester_name is not None:
        requester = _get_or_create_person(db, payload.requester_name)
        demand.requester_id = requester.id

    if "owner_name" in fields and payload.owner_name is not None:
        owner = _get_or_create_person(db, payload.owner_name)
        demand.owner_id = owner.id

    for field_name in _PATCH_DIRECT_FIELDS:
        if field_name in fields:
            setattr(demand, field_name, getattr(payload, field_name))

    demand.priority_score = calculate_priority_score(demand.impact, demand.urgency, demand.effort)
    demand.updated_by = actor_id
    demand.updated_at = datetime.now(UTC)

    _commit_or_handle_conflict(db)
    return get_demand_by_id(db, demand.id)


def delete_demand(db: Session, demand_id: UUID) -> None:
    """Delete a demand by id, blocking deletion of in-progress demands."""
    demand = db.scalar(select(Demand).where(Demand.id == demand_id))
    if demand is None:
        raise DemandNotFoundError()
    if demand.status == "IN_PROGRESS":
        raise DemandServiceError(
            status_code=409,
            code="DEMAND_CONFLICT",
            message=(
                "Demandas em andamento não podem ser excluídas. "
                "Pause ou cancele a demanda antes de excluir."
            ),
        )
    db.delete(demand)
    db.commit()
