from sqlalchemy import text
from sqlalchemy.orm import Session

from app.schemas.insight import (
    AnomalyInsightItem,
    AnomalyInsightListResponse,
    AreaCode,
    PriorityBand,
    PriorityInsightItem,
    PriorityInsightListResponse,
    ScheduleRiskInsightItem,
    ScheduleRiskInsightListResponse,
    ScheduleRiskStatus,
    WorkloadInsightItem,
    WorkloadInsightListResponse,
)

_PRIORITY_QUERY = text(
    """
    SELECT
        demand_id,
        external_item_code,
        project_name,
        objective,
        area_code,
        area_name,
        requester_name,
        owner_name,
        status,
        is_active,
        impact,
        urgency,
        effort,
        priority_score,
        priority_band,
        active_priority_rank,
        requires_exclusive_dedication,
        estimated_days,
        progress_pct,
        project_demand_count,
        project_active_demand_count,
        project_avg_priority_score
    FROM analytics.vw_priority_and_portfolio_ranking
    WHERE (CAST(:only_active AS BOOLEAN) IS NOT TRUE OR is_active IS TRUE)
      AND (CAST(:area_code AS TEXT) IS NULL OR area_code = CAST(:area_code AS TEXT))
      AND (CAST(:priority_band AS TEXT) IS NULL OR priority_band = CAST(:priority_band AS TEXT))
    ORDER BY
        is_active DESC,
        active_priority_rank ASC NULLS LAST,
        priority_score DESC,
        estimated_days ASC,
        project_name ASC,
        demand_id ASC
    """
)

_WORKLOAD_QUERY = text(
    """
    SELECT
        owner_id,
        owner_name,
        area_code,
        area_name,
        total_demands,
        active_demands,
        completed_demands,
        cancelled_demands,
        active_estimated_days,
        critical_active_demands,
        active_exclusive_demands,
        owner_total_active_exclusive_demands,
        has_exclusive_conflict
    FROM analytics.vw_workload_by_owner_and_area
    WHERE (CAST(:only_conflicts AS BOOLEAN) IS NOT TRUE OR has_exclusive_conflict IS TRUE)
      AND (CAST(:area_code AS TEXT) IS NULL OR area_code = CAST(:area_code AS TEXT))
    ORDER BY
        has_exclusive_conflict DESC,
        active_demands DESC,
        active_estimated_days DESC,
        owner_name ASC,
        area_code ASC,
        owner_id ASC
    """
)

_SCHEDULE_RISK_QUERY = text(
    """
    SELECT
        demand_id,
        external_item_code,
        project_name,
        area_code,
        area_name,
        owner_name,
        status,
        start_date,
        end_date,
        estimated_days,
        progress_pct,
        schedule_risk_status,
        days_overdue,
        calendar_duration_days,
        schedule_overrun_days
    FROM analytics.vw_schedule_and_delivery_risk
    WHERE (
        CAST(:risk_status AS TEXT) IS NULL
        OR schedule_risk_status = CAST(:risk_status AS TEXT)
    )
      AND (CAST(:area_code AS TEXT) IS NULL OR area_code = CAST(:area_code AS TEXT))
    ORDER BY
        CASE schedule_risk_status
            WHEN 'ATRASADA' THEN 1
            WHEN 'VENCE_EM_7_DIAS' THEN 2
            WHEN 'SEM_DATA_FINAL' THEN 3
            WHEN 'NO_PRAZO' THEN 4
            WHEN 'CONCLUIDA' THEN 5
            WHEN 'CANCELADA' THEN 6
            ELSE 7
        END ASC,
        days_overdue DESC,
        end_date ASC NULLS LAST,
        project_name ASC,
        demand_id ASC
    """
)

_ANOMALIES_QUERY = text(
    """
    SELECT
        demand_id,
        external_item_code,
        project_name,
        area_code,
        area_name,
        owner_name,
        status,
        end_date,
        progress_pct,
        observation,
        completed_below_100_pct,
        completed_without_end_date,
        planning_with_progress,
        active_without_end_date,
        observation_blocker_detected,
        anomaly_count,
        has_anomaly,
        anomaly_summary
    FROM analytics.vw_data_quality_and_anomalies
    WHERE (CAST(:only_anomalies AS BOOLEAN) IS NOT TRUE OR has_anomaly IS TRUE)
      AND (CAST(:area_code AS TEXT) IS NULL OR area_code = CAST(:area_code AS TEXT))
    ORDER BY
        has_anomaly DESC,
        anomaly_count DESC,
        project_name ASC,
        demand_id ASC
    """
)


def get_priority_insights(
    db: Session,
    only_active: bool | None = None,
    area_code: AreaCode | None = None,
    priority_band: PriorityBand | None = None,
) -> PriorityInsightListResponse:
    rows = (
        db.execute(
            _PRIORITY_QUERY,
            {
                "only_active": only_active,
                "area_code": area_code,
                "priority_band": priority_band,
            },
        )
        .mappings()
        .all()
    )
    items = [PriorityInsightItem.model_validate(dict(row)) for row in rows]
    return PriorityInsightListResponse(items=items, total=len(items))


def get_workload_insights(
    db: Session,
    only_conflicts: bool | None = None,
    area_code: AreaCode | None = None,
) -> WorkloadInsightListResponse:
    rows = (
        db.execute(
            _WORKLOAD_QUERY,
            {
                "only_conflicts": only_conflicts,
                "area_code": area_code,
            },
        )
        .mappings()
        .all()
    )
    items = [WorkloadInsightItem.model_validate(dict(row)) for row in rows]
    return WorkloadInsightListResponse(items=items, total=len(items))


def get_schedule_risk_insights(
    db: Session,
    risk_status: ScheduleRiskStatus | None = None,
    area_code: AreaCode | None = None,
) -> ScheduleRiskInsightListResponse:
    rows = (
        db.execute(
            _SCHEDULE_RISK_QUERY,
            {
                "risk_status": risk_status,
                "area_code": area_code,
            },
        )
        .mappings()
        .all()
    )
    items = [ScheduleRiskInsightItem.model_validate(dict(row)) for row in rows]
    return ScheduleRiskInsightListResponse(items=items, total=len(items))


def get_anomalies_insights(
    db: Session,
    only_anomalies: bool | None = None,
    area_code: AreaCode | None = None,
) -> AnomalyInsightListResponse:
    rows = (
        db.execute(
            _ANOMALIES_QUERY,
            {
                "only_anomalies": only_anomalies,
                "area_code": area_code,
            },
        )
        .mappings()
        .all()
    )
    items = [AnomalyInsightItem.model_validate(dict(row)) for row in rows]
    return AnomalyInsightListResponse(items=items, total=len(items))
