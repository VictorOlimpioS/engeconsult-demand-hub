"""analytics schema and BI-ready SQL views

Revision ID: 002_analytics_views
Revises: 001_initial_schema
Create Date: 2026-12-24
"""

from collections.abc import Sequence

from alembic import op

revision: str = "002_analytics_views"
down_revision: str | None = "001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_VW_PRIORITY_AND_PORTFOLIO_RANKING = """
CREATE OR REPLACE VIEW analytics.vw_priority_and_portfolio_ranking AS
SELECT
    d.id AS demand_id,
    d.external_item_code,
    d.project_name,
    d.objective,
    a.code AS area_code,
    a.name AS area_name,
    req.full_name AS requester_name,
    own.full_name AS owner_name,
    d.status,
    (d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')) AS is_active,
    d.impact,
    d.urgency,
    d.effort,
    d.priority_score,
    CASE
        WHEN d.priority_score >= 85.00 THEN 'P1 - Crítica'
        WHEN d.priority_score >= 65.00 THEN 'P2 - Alta'
        WHEN d.priority_score >= 45.00 THEN 'P3 - Média'
        ELSE 'P4 - Baixa'
    END AS priority_band,
    CASE
        WHEN d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED') THEN
            DENSE_RANK() OVER (
                PARTITION BY (d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED'))
                ORDER BY d.priority_score DESC, d.estimated_days ASC
            )
        ELSE NULL
    END AS active_priority_rank,
    d.requires_exclusive_dedication,
    d.estimated_days,
    d.progress_pct,
    COUNT(*) OVER (PARTITION BY d.project_name) AS project_demand_count,
    COUNT(*) FILTER (WHERE d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED'))
        OVER (PARTITION BY d.project_name) AS project_active_demand_count,
    ROUND(
        AVG(d.priority_score) OVER (PARTITION BY d.project_name),
        2
    ) AS project_avg_priority_score
FROM public.demands AS d
JOIN public.areas AS a ON a.id = d.area_id
JOIN public.people AS req ON req.id = d.requester_id
JOIN public.people AS own ON own.id = d.owner_id;
"""

_VW_WORKLOAD_BY_OWNER_AND_AREA = """
CREATE OR REPLACE VIEW analytics.vw_workload_by_owner_and_area AS
WITH grouped AS (
    SELECT
        d.owner_id,
        own.full_name AS owner_name,
        a.code AS area_code,
        a.name AS area_name,
        COUNT(*) AS total_demands,
        COUNT(*) FILTER (
            WHERE d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')
        ) AS active_demands,
        COUNT(*) FILTER (WHERE d.status = 'COMPLETED') AS completed_demands,
        COUNT(*) FILTER (WHERE d.status = 'CANCELLED') AS cancelled_demands,
        COALESCE(
            SUM(d.estimated_days) FILTER (
                WHERE d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')
            ),
            0
        ) AS active_estimated_days,
        COUNT(*) FILTER (
            WHERE d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')
              AND (d.impact = 'CRITICAL' OR d.urgency = 'CRITICAL')
        ) AS critical_active_demands,
        COUNT(*) FILTER (
            WHERE d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')
              AND d.requires_exclusive_dedication = TRUE
        ) AS active_exclusive_demands
    FROM public.demands AS d
    JOIN public.areas AS a ON a.id = d.area_id
    JOIN public.people AS own ON own.id = d.owner_id
    GROUP BY d.owner_id, own.full_name, d.area_id, a.code, a.name
),
with_owner_totals AS (
    SELECT
        g.*,
        SUM(g.active_exclusive_demands)
            OVER (PARTITION BY g.owner_id)::BIGINT AS owner_total_active_exclusive_demands
    FROM grouped AS g
)
SELECT
    w.owner_id,
    w.owner_name,
    w.area_code,
    w.area_name,
    w.total_demands,
    w.active_demands,
    w.completed_demands,
    w.cancelled_demands,
    w.active_estimated_days,
    w.critical_active_demands,
    w.active_exclusive_demands,
    w.owner_total_active_exclusive_demands,
    (w.owner_total_active_exclusive_demands >= 2) AS has_exclusive_conflict
FROM with_owner_totals AS w;
"""

_VW_SCHEDULE_AND_DELIVERY_RISK = """
CREATE OR REPLACE VIEW analytics.vw_schedule_and_delivery_risk AS
SELECT
    d.id AS demand_id,
    d.external_item_code,
    d.project_name,
    a.code AS area_code,
    a.name AS area_name,
    own.full_name AS owner_name,
    d.status,
    d.start_date,
    d.end_date,
    d.estimated_days,
    d.progress_pct,
    CASE
        WHEN d.status = 'COMPLETED' THEN 'CONCLUIDA'
        WHEN d.status = 'CANCELLED' THEN 'CANCELADA'
        WHEN d.end_date IS NULL THEN 'SEM_DATA_FINAL'
        WHEN d.end_date < CURRENT_DATE THEN 'ATRASADA'
        WHEN d.end_date <= CURRENT_DATE + 7 THEN 'VENCE_EM_7_DIAS'
        ELSE 'NO_PRAZO'
    END AS schedule_risk_status,
    CASE
        WHEN d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')
             AND d.end_date IS NOT NULL
             AND d.end_date < CURRENT_DATE
        THEN (CURRENT_DATE - d.end_date)::INTEGER
        ELSE 0
    END AS days_overdue,
    CASE
        WHEN d.end_date IS NOT NULL
        THEN (d.end_date - d.start_date)::INTEGER
        ELSE NULL
    END AS calendar_duration_days,
    CASE
        WHEN d.end_date IS NOT NULL
        THEN ((d.end_date - d.start_date) - d.estimated_days)::INTEGER
        ELSE NULL
    END AS schedule_overrun_days
FROM public.demands AS d
JOIN public.areas AS a ON a.id = d.area_id
JOIN public.people AS own ON own.id = d.owner_id;
"""

_BLOCKER_REGEX = (
    r"(bloquead|empecilh|pend[eê]n|aguardand|imped|"
    r"paralisad|atras|travad|problema|falha|erro)"
)
_NEGATION_REGEX = (
    r"(sem|nenhum[a]?)\s+"
    r"(bloquei|empecilh|pend[eê]n|imped|problem|atras)"
)

_VW_DATA_QUALITY_AND_ANOMALIES = f"""
CREATE OR REPLACE VIEW analytics.vw_data_quality_and_anomalies AS
WITH flagged AS (
    SELECT
        d.id AS demand_id,
        d.external_item_code,
        d.project_name,
        a.code AS area_code,
        a.name AS area_name,
        own.full_name AS owner_name,
        d.status,
        d.end_date,
        d.progress_pct,
        d.observation,
        (d.status = 'COMPLETED' AND d.progress_pct < 100) AS completed_below_100_pct,
        (d.status = 'COMPLETED' AND d.end_date IS NULL) AS completed_without_end_date,
        (d.status = 'PLANNING' AND d.progress_pct > 0) AS planning_with_progress,
        (
            d.status IN ('PLANNING', 'IN_PROGRESS', 'PAUSED')
            AND d.end_date IS NULL
        ) AS active_without_end_date,
        (
            d.observation IS NOT NULL
            AND d.observation ~* '{_BLOCKER_REGEX}'
            AND NOT (d.observation ~* '{_NEGATION_REGEX}')
        ) AS observation_blocker_detected
    FROM public.demands AS d
    JOIN public.areas AS a ON a.id = d.area_id
    JOIN public.people AS own ON own.id = d.owner_id
),
scored AS (
    SELECT
        f.*,
        (
            f.completed_below_100_pct::INTEGER
            + f.completed_without_end_date::INTEGER
            + f.planning_with_progress::INTEGER
            + f.active_without_end_date::INTEGER
            + f.observation_blocker_detected::INTEGER
        ) AS anomaly_count
    FROM flagged AS f
)
SELECT
    s.demand_id,
    s.external_item_code,
    s.project_name,
    s.area_code,
    s.area_name,
    s.owner_name,
    s.status,
    s.end_date,
    s.progress_pct,
    s.observation,
    s.completed_below_100_pct,
    s.completed_without_end_date,
    s.planning_with_progress,
    s.active_without_end_date,
    s.observation_blocker_detected,
    s.anomaly_count,
    (s.anomaly_count > 0) AS has_anomaly,
    NULLIF(
        CONCAT_WS(
            '; ',
            CASE
                WHEN s.completed_below_100_pct
                THEN 'Concluída com progresso abaixo de 100%'
            END,
            CASE
                WHEN s.completed_without_end_date
                THEN 'Concluída sem data final'
            END,
            CASE
                WHEN s.planning_with_progress
                THEN 'Planejamento com progresso maior que 0%'
            END,
            CASE
                WHEN s.active_without_end_date
                THEN 'Ativa sem data final'
            END,
            CASE
                WHEN s.observation_blocker_detected
                THEN 'Observação indica bloqueio ou risco'
            END
        ),
        ''
    ) AS anomaly_summary
FROM scored AS s;
"""


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS analytics;")
    op.execute(_VW_PRIORITY_AND_PORTFOLIO_RANKING)
    op.execute(_VW_WORKLOAD_BY_OWNER_AND_AREA)
    op.execute(_VW_SCHEDULE_AND_DELIVERY_RISK)
    op.execute(_VW_DATA_QUALITY_AND_ANOMALIES)


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS analytics.vw_data_quality_and_anomalies;")
    op.execute("DROP VIEW IF EXISTS analytics.vw_schedule_and_delivery_risk;")
    op.execute("DROP VIEW IF EXISTS analytics.vw_workload_by_owner_and_area;")
    op.execute("DROP VIEW IF EXISTS analytics.vw_priority_and_portfolio_ranking;")
    op.execute("DROP SCHEMA IF EXISTS analytics;")
