from typing import Annotated, NoReturn
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.database import get_db
from app.models import User
from app.schemas.demand import (
    AreaCode,
    DemandCreate,
    DemandListResponse,
    DemandPatch,
    DemandResponse,
    DemandSortBy,
    DemandStatus,
    DemandUpdate,
    SortOrder,
)
from app.services.demands import (
    DemandServiceError,
    create_demand,
    delete_demand,
    get_demand_by_id,
    list_demands,
    patch_demand,
    update_demand,
)

router = APIRouter(prefix="/api/v1/demands", tags=["demands"])


def _raise_http_error(exc: DemandServiceError) -> NoReturn:
    raise HTTPException(
        status_code=exc.status_code,
        detail={
            "code": exc.code,
            "message": exc.message,
            "details": exc.details,
        },
    ) from None


@router.get("", response_model=DemandListResponse)
def list_demands_route(
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    area_code: Annotated[AreaCode | None, Query()] = None,
    status_filter: Annotated[DemandStatus | None, Query(alias="status")] = None,
    owner: Annotated[str | None, Query(max_length=200)] = None,
    search: Annotated[str | None, Query(max_length=200)] = None,
    sort_by: Annotated[DemandSortBy, Query()] = "priority_score",
    sort_order: Annotated[SortOrder, Query()] = "desc",
) -> DemandListResponse:
    try:
        return list_demands(
            db,
            page=page,
            page_size=page_size,
            area_code=area_code,
            status=status_filter,
            owner=owner,
            search=search,
            sort_by=sort_by,
            sort_order=sort_order,
        )
    except DemandServiceError as exc:
        _raise_http_error(exc)


@router.get("/{demand_id}", response_model=DemandResponse)
def get_demand_route(
    demand_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
) -> DemandResponse:
    try:
        return get_demand_by_id(db, demand_id)
    except DemandServiceError as exc:
        _raise_http_error(exc)


@router.post("", response_model=DemandResponse, status_code=status.HTTP_201_CREATED)
def create_demand_route(
    payload: DemandCreate,
    db: Annotated[Session, Depends(get_db)],
    current_user: Annotated[User, Depends(require_roles("admin"))],
) -> DemandResponse:
    try:
        return create_demand(db, payload, actor_id=current_user.id)
    except DemandServiceError as exc:
        _raise_http_error(exc)


@router.put("/{demand_id}", response_model=DemandResponse)
def update_demand_route(
    demand_id: UUID,
    payload: DemandUpdate,
    db: Annotated[Session, Depends(get_db)],
    current_user: Annotated[User, Depends(require_roles("admin"))],
) -> DemandResponse:
    try:
        return update_demand(db, demand_id, payload, actor_id=current_user.id)
    except DemandServiceError as exc:
        _raise_http_error(exc)


@router.patch("/{demand_id}", response_model=DemandResponse)
def patch_demand_route(
    demand_id: UUID,
    payload: DemandPatch,
    db: Annotated[Session, Depends(get_db)],
    current_user: Annotated[User, Depends(require_roles("admin"))],
) -> DemandResponse:
    try:
        return patch_demand(db, demand_id, payload, actor_id=current_user.id)
    except DemandServiceError as exc:
        _raise_http_error(exc)


@router.delete(
    "/{demand_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
def delete_demand_route(
    demand_id: UUID,
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(require_roles("admin"))],
) -> Response:
    try:
        delete_demand(db, demand_id)
    except DemandServiceError as exc:
        _raise_http_error(exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
