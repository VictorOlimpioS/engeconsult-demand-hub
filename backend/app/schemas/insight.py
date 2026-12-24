from datetime import date
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.schemas.demand import (
    AreaCode,
    DemandEffort,
    DemandImpact,
    DemandStatus,
    DemandUrgency,
)

PriorityBand = Literal["P1 - Crítica", "P2 - Alta", "P3 - Média", "P4 - Baixa"]
ScheduleRiskStatus = Literal[
    "CONCLUIDA",
    "CANCELADA",
    "SEM_DATA_FINAL",
    "ATRASADA",
    "VENCE_EM_7_DIAS",
    "NO_PRAZO",
]

__all__ = [
    "AnomalyInsightItem",
    "AnomalyInsightListResponse",
    "AreaCode",
    "PriorityBand",
    "PriorityInsightItem",
    "PriorityInsightListResponse",
    "ScheduleRiskInsightItem",
    "ScheduleRiskInsightListResponse",
    "ScheduleRiskStatus",
    "WorkloadInsightItem",
    "WorkloadInsightListResponse",
]


class PriorityInsightItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    demand_id: UUID
    external_item_code: int | None
    project_name: str
    objective: str
    area_code: str
    area_name: str
    requester_name: str
    owner_name: str
    status: DemandStatus
    is_active: bool
    impact: DemandImpact
    urgency: DemandUrgency
    effort: DemandEffort
    priority_score: Decimal
    priority_band: PriorityBand
    active_priority_rank: int | None
    requires_exclusive_dedication: bool
    estimated_days: int
    progress_pct: Decimal
    project_demand_count: int
    project_active_demand_count: int
    project_avg_priority_score: Decimal


class PriorityInsightListResponse(BaseModel):
    items: list[PriorityInsightItem]
    total: int


class WorkloadInsightItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    owner_id: int
    owner_name: str
    area_code: str
    area_name: str
    total_demands: int
    active_demands: int
    completed_demands: int
    cancelled_demands: int
    active_estimated_days: int
    critical_active_demands: int
    active_exclusive_demands: int
    owner_total_active_exclusive_demands: int
    has_exclusive_conflict: bool


class WorkloadInsightListResponse(BaseModel):
    items: list[WorkloadInsightItem]
    total: int


class ScheduleRiskInsightItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    demand_id: UUID
    external_item_code: int | None
    project_name: str
    area_code: str
    area_name: str
    owner_name: str
    status: DemandStatus
    start_date: date
    end_date: date | None
    estimated_days: int
    progress_pct: Decimal
    schedule_risk_status: ScheduleRiskStatus
    days_overdue: int
    calendar_duration_days: int | None
    schedule_overrun_days: int | None


class ScheduleRiskInsightListResponse(BaseModel):
    items: list[ScheduleRiskInsightItem]
    total: int


class AnomalyInsightItem(BaseModel):
    model_config = ConfigDict(from_attributes=True, extra="forbid")

    demand_id: UUID
    external_item_code: int | None
    project_name: str
    area_code: str
    area_name: str
    owner_name: str
    status: DemandStatus
    end_date: date | None
    progress_pct: Decimal
    observation: str | None
    completed_below_100_pct: bool
    completed_without_end_date: bool
    planning_with_progress: bool
    active_without_end_date: bool
    observation_blocker_detected: bool
    anomaly_count: int
    has_anomaly: bool
    anomaly_summary: str | None


class AnomalyInsightListResponse(BaseModel):
    items: list[AnomalyInsightItem]
    total: int
