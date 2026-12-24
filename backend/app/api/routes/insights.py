from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models import User
from app.schemas.insight import (
    AnomalyInsightListResponse,
    AreaCode,
    PriorityBand,
    PriorityInsightListResponse,
    ScheduleRiskInsightListResponse,
    ScheduleRiskStatus,
    WorkloadInsightListResponse,
)
from app.services.insights import (
    get_anomalies_insights,
    get_priority_insights,
    get_schedule_risk_insights,
    get_workload_insights,
)

router = APIRouter(prefix="/api/v1/insights", tags=["insights"])


@router.get("/priority", response_model=PriorityInsightListResponse)
def priority_insights_route(
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    only_active: Annotated[bool | None, Query()] = None,
    area_code: Annotated[AreaCode | None, Query()] = None,
    priority_band: Annotated[PriorityBand | None, Query()] = None,
) -> PriorityInsightListResponse:
    return get_priority_insights(
        db,
        only_active=only_active,
        area_code=area_code,
        priority_band=priority_band,
    )


@router.get("/workload", response_model=WorkloadInsightListResponse)
def workload_insights_route(
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    only_conflicts: Annotated[bool | None, Query()] = None,
    area_code: Annotated[AreaCode | None, Query()] = None,
) -> WorkloadInsightListResponse:
    return get_workload_insights(
        db,
        only_conflicts=only_conflicts,
        area_code=area_code,
    )


@router.get("/schedule-risk", response_model=ScheduleRiskInsightListResponse)
def schedule_risk_insights_route(
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    risk_status: Annotated[ScheduleRiskStatus | None, Query()] = None,
    area_code: Annotated[AreaCode | None, Query()] = None,
) -> ScheduleRiskInsightListResponse:
    return get_schedule_risk_insights(
        db,
        risk_status=risk_status,
        area_code=area_code,
    )


@router.get("/anomalies", response_model=AnomalyInsightListResponse)
def anomalies_insights_route(
    db: Annotated[Session, Depends(get_db)],
    _current_user: Annotated[User, Depends(get_current_user)],
    only_anomalies: Annotated[bool | None, Query()] = None,
    area_code: Annotated[AreaCode | None, Query()] = None,
) -> AnomalyInsightListResponse:
    return get_anomalies_insights(
        db,
        only_anomalies=only_anomalies,
        area_code=area_code,
    )
