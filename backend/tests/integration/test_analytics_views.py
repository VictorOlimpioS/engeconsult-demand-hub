from collections.abc import Iterator
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import delete, text
from sqlalchemy.orm import Session

from app.core.database import get_engine
from app.domain.priority import calculate_priority_score
from app.models import Area, Demand, Person

EXPECTED_VIEWS: set[str] = {
    "vw_priority_and_portfolio_ranking",
    "vw_workload_by_owner_and_area",
    "vw_schedule_and_delivery_risk",
    "vw_data_quality_and_anomalies",
}


@pytest.fixture(scope="module", autouse=True)
def migrated_schema() -> None:
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture
def db_session() -> Iterator[Session]:
    """Isolated transaction rolled back after each test; starts with empty demands."""
    with get_engine().connect() as conn:
        transaction = conn.begin()
        session = Session(bind=conn)
        try:
            # Clear demands inside the rolled-back transaction so window/aggregate tests
            # are independent of any pre-existing data in the local database.
            session.execute(delete(Demand))
            session.flush()
            yield session
        finally:
            session.close()
            transaction.rollback()


def _create_area(session: Session, code: str, name: str) -> Area:
    area = Area(code=code, name=name)
    session.add(area)
    session.flush()
    return area


def _create_person(session: Session, full_name: str) -> Person:
    person = Person(full_name=full_name)
    session.add(person)
    session.flush()
    return person


def _add_demand(
    session: Session,
    *,
    external_item_code: int,
    project_name: str,
    area: Area,
    requester: Person,
    owner: Person,
    status: str = "IN_PROGRESS",
    impact: str = "HIGH",
    urgency: str = "HIGH",
    effort: str = "MEDIUM",
    priority_score: Decimal | None = None,
    requires_exclusive_dedication: bool = False,
    estimated_days: int = 10,
    start_date: date | None = None,
    end_date: date | None = None,
    progress_pct: Decimal = Decimal("50.00"),
    observation: str | None = None,
) -> Demand:
    score = (
        priority_score
        if priority_score is not None
        else calculate_priority_score(impact, urgency, effort)
    )
    demand = Demand(
        external_item_code=external_item_code,
        source_hash=f"{external_item_code:064x}",
        project_name=project_name,
        objective=f"Objetivo {external_item_code}",
        area_id=area.id,
        requester_id=requester.id,
        owner_id=owner.id,
        status=status,
        impact=impact,
        urgency=urgency,
        effort=effort,
        priority_score=score,
        requires_exclusive_dedication=requires_exclusive_dedication,
        estimated_days=estimated_days,
        start_date=start_date or date.today(),
        end_date=end_date,
        progress_pct=progress_pct,
        observation=observation,
    )
    session.add(demand)
    session.flush()
    return demand


def _query_view(session: Session, view_name: str) -> list[dict[str, Any]]:
    rows = session.execute(text(f"SELECT * FROM analytics.{view_name}")).mappings().all()
    return [dict(row) for row in rows]


def test_analytics_schema_and_views_exist_without_users_reference(db_session: Session) -> None:
    schema_exists = db_session.execute(
        text(
            "SELECT 1 FROM information_schema.schemata WHERE schema_name = 'analytics'"
        )
    ).scalar_one_or_none()
    assert schema_exists == 1

    pg_views = db_session.execute(
        text(
            "SELECT viewname, definition FROM pg_catalog.pg_views "
            "WHERE schemaname = 'analytics'"
        )
    ).mappings().all()
    assert {row["viewname"] for row in pg_views} == EXPECTED_VIEWS
    for row in pg_views:
        assert "users" not in row["definition"].lower()

    used_tables = db_session.execute(
        text(
            "SELECT view_name, table_schema, table_name "
            "FROM information_schema.view_table_usage "
            "WHERE view_schema = 'analytics'"
        )
    ).mappings().all()
    assert {row["view_name"] for row in used_tables} == EXPECTED_VIEWS
    assert all(row["table_name"] != "users" for row in used_tables)
    assert {row["table_name"] for row in used_tables} == {"demands", "areas", "people"}


def test_vw_priority_and_portfolio_ranking_bands_dense_rank_and_project_metrics(
    db_session: Session,
) -> None:
    area = _create_area(db_session, "V1_TI", "TI Analytics")
    requester = _create_person(db_session, "Solicitante V1")
    owner = _create_person(db_session, "Responsavel V1")

    # Critical regression check: COMPLETED and CANCELLED demands with score 100.00
    # must NOT push the top active demand to rank 2.
    _add_demand(
        db_session,
        external_item_code=9001,
        project_name="Projeto Alfa",
        area=area,
        requester=requester,
        owner=owner,
        status="COMPLETED",
        impact="CRITICAL",
        urgency="CRITICAL",
        effort="LOW",
        priority_score=Decimal("100.00"),
        estimated_days=5,
        progress_pct=Decimal("100.00"),
    )
    _add_demand(
        db_session,
        external_item_code=9002,
        project_name="Projeto Alfa",
        area=area,
        requester=requester,
        owner=owner,
        status="CANCELLED",
        impact="CRITICAL",
        urgency="CRITICAL",
        effort="LOW",
        priority_score=Decimal("100.00"),
        estimated_days=5,
    )
    # Active demands covering P1..P4 plus tie and tie-break by estimated_days ASC.
    _add_demand(
        db_session,
        external_item_code=9003,
        project_name="Projeto Alfa",
        area=area,
        requester=requester,
        owner=owner,
        status="IN_PROGRESS",
        priority_score=Decimal("85.00"),
        estimated_days=10,
    )
    _add_demand(
        db_session,
        external_item_code=9004,
        project_name="Projeto Beta",
        area=area,
        requester=requester,
        owner=owner,
        status="PLANNING",
        priority_score=Decimal("85.00"),
        estimated_days=10,
    )
    _add_demand(
        db_session,
        external_item_code=9005,
        project_name="Projeto Beta",
        area=area,
        requester=requester,
        owner=owner,
        status="PAUSED",
        priority_score=Decimal("65.00"),
        estimated_days=8,
    )
    _add_demand(
        db_session,
        external_item_code=9006,
        project_name="Projeto Beta",
        area=area,
        requester=requester,
        owner=owner,
        status="IN_PROGRESS",
        priority_score=Decimal("65.00"),
        estimated_days=20,
    )
    _add_demand(
        db_session,
        external_item_code=9007,
        project_name="Projeto Gama",
        area=area,
        requester=requester,
        owner=owner,
        status="PLANNING",
        priority_score=Decimal("45.00"),
        estimated_days=12,
    )
    _add_demand(
        db_session,
        external_item_code=9008,
        project_name="Projeto Gama",
        area=area,
        requester=requester,
        owner=owner,
        status="IN_PROGRESS",
        priority_score=Decimal("25.00"),
        estimated_days=15,
    )

    by_code = {
        row["external_item_code"]: row
        for row in _query_view(db_session, "vw_priority_and_portfolio_ranking")
    }

    assert by_code[9001]["is_active"] is False
    assert by_code[9001]["active_priority_rank"] is None
    assert by_code[9001]["priority_band"] == "P1 - Crítica"

    assert by_code[9002]["is_active"] is False
    assert by_code[9002]["active_priority_rank"] is None

    # Tied top active demands both get rank 1 (not pushed down by COMPLETED/CANCELLED 100.00).
    assert by_code[9003]["is_active"] is True
    assert by_code[9003]["priority_band"] == "P1 - Crítica"
    assert by_code[9003]["active_priority_rank"] == 1
    assert by_code[9004]["active_priority_rank"] == 1

    # DENSE_RANK next distinct value is 2 (shorter estimated_days wins tie-break), then 3, 4, 5.
    assert by_code[9005]["priority_band"] == "P2 - Alta"
    assert by_code[9005]["active_priority_rank"] == 2
    assert by_code[9006]["priority_band"] == "P2 - Alta"
    assert by_code[9006]["active_priority_rank"] == 3
    assert by_code[9007]["priority_band"] == "P3 - Média"
    assert by_code[9007]["active_priority_rank"] == 4
    assert by_code[9008]["priority_band"] == "P4 - Baixa"
    assert by_code[9008]["active_priority_rank"] == 5

    # Project context window metrics for Projeto Alfa: (100 + 100 + 85) / 3 = 95.00.
    assert by_code[9003]["project_demand_count"] == 3
    assert by_code[9003]["project_active_demand_count"] == 1
    assert by_code[9003]["project_avg_priority_score"] == Decimal("95.00")

    # Project Gama: (45 + 25) / 2 = 35.00.
    assert by_code[9007]["project_demand_count"] == 2
    assert by_code[9007]["project_active_demand_count"] == 2
    assert by_code[9007]["project_avg_priority_score"] == Decimal("35.00")


def test_vw_workload_by_owner_and_area_aggregates_and_cross_area_exclusive_conflict(
    db_session: Session,
) -> None:
    area_ti = _create_area(db_session, "V2_TI", "TI Carga")
    area_sec = _create_area(db_session, "V2_SEC", "Seguranca Carga")
    requester = _create_person(db_session, "Solicitante V2")
    owner_conflict = _create_person(db_session, "Owner Conflito")
    owner_ok = _create_person(db_session, "Owner Sem Conflito")

    # Owner Conflito: 1 active exclusive in TI + 1 active exclusive in SEC -> cross-area conflict.
    _add_demand(
        db_session,
        external_item_code=9101,
        project_name="Carga A",
        area=area_ti,
        requester=requester,
        owner=owner_conflict,
        status="IN_PROGRESS",
        impact="CRITICAL",
        urgency="MEDIUM",
        requires_exclusive_dedication=True,
        estimated_days=12,
    )
    _add_demand(
        db_session,
        external_item_code=9102,
        project_name="Carga B",
        area=area_ti,
        requester=requester,
        owner=owner_conflict,
        status="COMPLETED",
        impact="CRITICAL",
        urgency="CRITICAL",
        requires_exclusive_dedication=True,
        estimated_days=30,
        progress_pct=Decimal("100.00"),
    )
    _add_demand(
        db_session,
        external_item_code=9103,
        project_name="Carga C",
        area=area_sec,
        requester=requester,
        owner=owner_conflict,
        status="PAUSED",
        impact="LOW",
        urgency="CRITICAL",
        requires_exclusive_dedication=True,
        estimated_days=8,
    )

    # Owner Sem Conflito: 1 active exclusive + 1 COMPLETED exclusive + 1 CANCELLED exclusive.
    _add_demand(
        db_session,
        external_item_code=9104,
        project_name="Carga D",
        area=area_ti,
        requester=requester,
        owner=owner_ok,
        status="PLANNING",
        impact="MEDIUM",
        urgency="MEDIUM",
        requires_exclusive_dedication=True,
        estimated_days=5,
    )
    _add_demand(
        db_session,
        external_item_code=9105,
        project_name="Carga E",
        area=area_ti,
        requester=requester,
        owner=owner_ok,
        status="COMPLETED",
        impact="HIGH",
        urgency="HIGH",
        requires_exclusive_dedication=True,
        estimated_days=20,
        progress_pct=Decimal("100.00"),
    )
    _add_demand(
        db_session,
        external_item_code=9106,
        project_name="Carga F",
        area=area_ti,
        requester=requester,
        owner=owner_ok,
        status="CANCELLED",
        impact="HIGH",
        urgency="HIGH",
        requires_exclusive_dedication=True,
        estimated_days=15,
    )

    by_key = {
        (row["owner_name"], row["area_code"]): row
        for row in _query_view(db_session, "vw_workload_by_owner_and_area")
    }

    conflict_ti = by_key[("Owner Conflito", "V2_TI")]
    assert conflict_ti["total_demands"] == 2
    assert conflict_ti["active_demands"] == 1
    assert conflict_ti["completed_demands"] == 1
    assert conflict_ti["cancelled_demands"] == 0
    assert conflict_ti["active_estimated_days"] == 12
    assert conflict_ti["critical_active_demands"] == 1
    assert conflict_ti["active_exclusive_demands"] == 1
    assert conflict_ti["owner_total_active_exclusive_demands"] == 2
    assert conflict_ti["has_exclusive_conflict"] is True

    conflict_sec = by_key[("Owner Conflito", "V2_SEC")]
    assert conflict_sec["active_demands"] == 1
    assert conflict_sec["active_estimated_days"] == 8
    assert conflict_sec["critical_active_demands"] == 1
    assert conflict_sec["active_exclusive_demands"] == 1
    assert conflict_sec["owner_total_active_exclusive_demands"] == 2
    assert conflict_sec["has_exclusive_conflict"] is True

    ok_ti = by_key[("Owner Sem Conflito", "V2_TI")]
    assert ok_ti["total_demands"] == 3
    assert ok_ti["active_demands"] == 1
    assert ok_ti["completed_demands"] == 1
    assert ok_ti["cancelled_demands"] == 1
    assert ok_ti["active_estimated_days"] == 5
    assert ok_ti["critical_active_demands"] == 0
    assert ok_ti["active_exclusive_demands"] == 1
    assert ok_ti["owner_total_active_exclusive_demands"] == 1
    assert ok_ti["has_exclusive_conflict"] is False


def test_vw_schedule_and_delivery_risk_all_statuses_and_durations(db_session: Session) -> None:
    area = _create_area(db_session, "V3_TI", "TI Prazo")
    requester = _create_person(db_session, "Solicitante V3")
    owner = _create_person(db_session, "Responsavel V3")
    today = date.today()

    # 1. CONCLUIDA (even with past end_date -> days_overdue = 0)
    _add_demand(
        db_session,
        external_item_code=9201,
        project_name="Prazo Concluida",
        area=area,
        requester=requester,
        owner=owner,
        status="COMPLETED",
        estimated_days=10,
        start_date=today - timedelta(days=20),
        end_date=today - timedelta(days=5),
        progress_pct=Decimal("100.00"),
    )
    # 2. CANCELADA (even with past end_date -> days_overdue = 0)
    _add_demand(
        db_session,
        external_item_code=9202,
        project_name="Prazo Cancelada",
        area=area,
        requester=requester,
        owner=owner,
        status="CANCELLED",
        estimated_days=10,
        start_date=today - timedelta(days=15),
        end_date=today - timedelta(days=3),
    )
    # 3. SEM_DATA_FINAL (active without end_date -> duration/overrun NULL, overdue 0)
    _add_demand(
        db_session,
        external_item_code=9203,
        project_name="Prazo Sem Fim",
        area=area,
        requester=requester,
        owner=owner,
        status="IN_PROGRESS",
        estimated_days=10,
        start_date=today - timedelta(days=4),
        end_date=None,
    )
    # 4. ATRASADA (active with end_date < today)
    _add_demand(
        db_session,
        external_item_code=9204,
        project_name="Prazo Atrasada",
        area=area,
        requester=requester,
        owner=owner,
        status="IN_PROGRESS",
        estimated_days=10,
        start_date=today - timedelta(days=20),
        end_date=today - timedelta(days=5),
    )
    # 5. VENCE_EM_7_DIAS (active with end_date == today + 7)
    _add_demand(
        db_session,
        external_item_code=9205,
        project_name="Prazo 7 Dias",
        area=area,
        requester=requester,
        owner=owner,
        status="PAUSED",
        estimated_days=15,
        start_date=today - timedelta(days=3),
        end_date=today + timedelta(days=7),
    )
    # 6. NO_PRAZO (active with end_date > today + 7)
    _add_demand(
        db_session,
        external_item_code=9206,
        project_name="Prazo No Prazo",
        area=area,
        requester=requester,
        owner=owner,
        status="PLANNING",
        estimated_days=10,
        start_date=today,
        end_date=today + timedelta(days=15),
    )

    by_code = {
        row["external_item_code"]: row
        for row in _query_view(db_session, "vw_schedule_and_delivery_risk")
    }

    assert by_code[9201]["schedule_risk_status"] == "CONCLUIDA"
    assert by_code[9201]["days_overdue"] == 0
    assert by_code[9201]["calendar_duration_days"] == 15
    assert by_code[9201]["schedule_overrun_days"] == 5

    assert by_code[9202]["schedule_risk_status"] == "CANCELADA"
    assert by_code[9202]["days_overdue"] == 0
    assert by_code[9202]["calendar_duration_days"] == 12
    assert by_code[9202]["schedule_overrun_days"] == 2

    assert by_code[9203]["schedule_risk_status"] == "SEM_DATA_FINAL"
    assert by_code[9203]["days_overdue"] == 0
    assert by_code[9203]["calendar_duration_days"] is None
    assert by_code[9203]["schedule_overrun_days"] is None

    assert by_code[9204]["schedule_risk_status"] == "ATRASADA"
    assert by_code[9204]["days_overdue"] == 5
    assert by_code[9204]["calendar_duration_days"] == 15
    assert by_code[9204]["schedule_overrun_days"] == 5

    assert by_code[9205]["schedule_risk_status"] == "VENCE_EM_7_DIAS"
    assert by_code[9205]["days_overdue"] == 0
    assert by_code[9205]["calendar_duration_days"] == 10
    assert by_code[9205]["schedule_overrun_days"] == -5

    assert by_code[9206]["schedule_risk_status"] == "NO_PRAZO"
    assert by_code[9206]["days_overdue"] == 0
    assert by_code[9206]["calendar_duration_days"] == 15
    assert by_code[9206]["schedule_overrun_days"] == 5


def test_vw_data_quality_and_anomalies_flags_clean_row_and_negation(db_session: Session) -> None:
    area = _create_area(db_session, "V4_TI", "TI Qualidade")
    requester = _create_person(db_session, "Solicitante V4")
    owner = _create_person(db_session, "Responsavel V4")
    today = date.today()

    # Clean row: 0 anomalies, anomaly_summary NULL.
    _add_demand(
        db_session,
        external_item_code=9301,
        project_name="Qualidade Limpa",
        area=area,
        requester=requester,
        owner=owner,
        status="IN_PROGRESS",
        end_date=today + timedelta(days=10),
        progress_pct=Decimal("40.00"),
        observation="Execucao seguindo o cronograma previsto.",
    )
    # Negation cases in observation: must NOT trigger observation_blocker_detected.
    _add_demand(
        db_session,
        external_item_code=9302,
        project_name="Qualidade Negacao 1",
        area=area,
        requester=requester,
        owner=owner,
        status="IN_PROGRESS",
        end_date=today + timedelta(days=10),
        progress_pct=Decimal("20.00"),
        observation="Sem bloqueios previstos",
    )
    _add_demand(
        db_session,
        external_item_code=9303,
        project_name="Qualidade Negacao 2",
        area=area,
        requester=requester,
        owner=owner,
        status="IN_PROGRESS",
        end_date=today + timedelta(days=10),
        progress_pct=Decimal("20.00"),
        observation="Nenhuma pendência ou empecilho no ambiente.",
    )
    # Completed below 100% + completed without end_date + blocker observation (3 flags).
    _add_demand(
        db_session,
        external_item_code=9304,
        project_name="Qualidade Concluida Anomala",
        area=area,
        requester=requester,
        owner=owner,
        status="COMPLETED",
        end_date=None,
        progress_pct=Decimal("80.00"),
        observation="Entrega finalizada com falha pendente em homologacao.",
    )
    # Planning with progress + active without end_date + blocker observation (3 flags).
    _add_demand(
        db_session,
        external_item_code=9305,
        project_name="Qualidade Planejamento Anomalo",
        area=area,
        requester=requester,
        owner=owner,
        status="PLANNING",
        end_date=None,
        progress_pct=Decimal("15.00"),
        observation="Aguardando liberacao de acesso; projeto bloqueado.",
    )

    by_code = {
        row["external_item_code"]: row
        for row in _query_view(db_session, "vw_data_quality_and_anomalies")
    }

    clean = by_code[9301]
    assert clean["anomaly_count"] == 0
    assert clean["has_anomaly"] is False
    assert clean["anomaly_summary"] is None
    assert clean["observation_blocker_detected"] is False

    neg1 = by_code[9302]
    assert neg1["observation_blocker_detected"] is False
    assert neg1["anomaly_count"] == 0
    assert neg1["has_anomaly"] is False
    assert neg1["anomaly_summary"] is None

    neg2 = by_code[9303]
    assert neg2["observation_blocker_detected"] is False
    assert neg2["anomaly_count"] == 0
    assert neg2["has_anomaly"] is False
    assert neg2["anomaly_summary"] is None

    comp = by_code[9304]
    assert comp["completed_below_100_pct"] is True
    assert comp["completed_without_end_date"] is True
    assert comp["planning_with_progress"] is False
    assert comp["active_without_end_date"] is False
    assert comp["observation_blocker_detected"] is True
    assert comp["anomaly_count"] == 3
    assert comp["has_anomaly"] is True
    assert comp["anomaly_summary"] is not None
    assert "progresso abaixo de 100%" in comp["anomaly_summary"]
    assert "sem data final" in comp["anomaly_summary"]
    assert "bloqueio ou risco" in comp["anomaly_summary"]

    plan = by_code[9305]
    assert plan["completed_below_100_pct"] is False
    assert plan["completed_without_end_date"] is False
    assert plan["planning_with_progress"] is True
    assert plan["active_without_end_date"] is True
    assert plan["observation_blocker_detected"] is True
    assert plan["anomaly_count"] == 3
    assert plan["has_anomaly"] is True
    assert plan["anomaly_summary"] is not None
    assert "Planejamento com progresso" in plan["anomaly_summary"]
    assert "Ativa sem data final" in plan["anomaly_summary"]
    assert "bloqueio ou risco" in plan["anomaly_summary"]
