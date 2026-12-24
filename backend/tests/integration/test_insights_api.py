from collections.abc import Iterator
from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db, get_engine
from app.core.security import create_access_token, hash_password
from app.db.seed import CANONICAL_AREAS
from app.domain.priority import calculate_priority_score
from app.main import app as main_app
from app.models import Area, Demand, Person, User

TEST_JWT_SECRET = "integration-test-insights-jwt-secret-key-at-least-32b"

INSIGHT_ENDPOINTS: tuple[str, ...] = (
    "/api/v1/insights/priority",
    "/api/v1/insights/workload",
    "/api/v1/insights/schedule-risk",
    "/api/v1/insights/anomalies",
)

FORBIDDEN_USER_FIELDS: set[str] = {
    "password_hash",
    "username",
    "role",
    "is_active_user",
    "created_by",
    "updated_by",
}

EXPECTED_PRIORITY_KEYS: set[str] = {
    "demand_id",
    "external_item_code",
    "project_name",
    "objective",
    "area_code",
    "area_name",
    "requester_name",
    "owner_name",
    "status",
    "is_active",
    "impact",
    "urgency",
    "effort",
    "priority_score",
    "priority_band",
    "active_priority_rank",
    "requires_exclusive_dedication",
    "estimated_days",
    "progress_pct",
    "project_demand_count",
    "project_active_demand_count",
    "project_avg_priority_score",
}

EXPECTED_WORKLOAD_KEYS: set[str] = {
    "owner_id",
    "owner_name",
    "area_code",
    "area_name",
    "total_demands",
    "active_demands",
    "completed_demands",
    "cancelled_demands",
    "active_estimated_days",
    "critical_active_demands",
    "active_exclusive_demands",
    "owner_total_active_exclusive_demands",
    "has_exclusive_conflict",
}

EXPECTED_SCHEDULE_RISK_KEYS: set[str] = {
    "demand_id",
    "external_item_code",
    "project_name",
    "area_code",
    "area_name",
    "owner_name",
    "status",
    "start_date",
    "end_date",
    "estimated_days",
    "progress_pct",
    "schedule_risk_status",
    "days_overdue",
    "calendar_duration_days",
    "schedule_overrun_days",
}

EXPECTED_ANOMALIES_KEYS: set[str] = {
    "demand_id",
    "external_item_code",
    "project_name",
    "area_code",
    "area_name",
    "owner_name",
    "status",
    "end_date",
    "progress_pct",
    "observation",
    "completed_below_100_pct",
    "completed_without_end_date",
    "planning_with_progress",
    "active_without_end_date",
    "observation_blocker_detected",
    "anomaly_count",
    "has_anomaly",
    "anomaly_summary",
}


@pytest.fixture(scope="module", autouse=True)
def migrated_schema() -> None:
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture
def db_session() -> Iterator[Session]:
    """Isolated PostgreSQL session rolled back after each test with canonical areas seeded."""
    with get_engine().connect() as conn:
        transaction = conn.begin()
        session = Session(bind=conn, join_transaction_mode="create_savepoint")
        try:
            for code, name in CANONICAL_AREAS:
                session.execute(
                    pg_insert(Area)
                    .values(code=code, name=name)
                    .on_conflict_do_nothing(index_elements=["code"])
                )
            session.execute(delete(Demand))
            session.commit()
            yield session
        finally:
            session.close()
            transaction.rollback()


@pytest.fixture
def auth_settings() -> Settings:
    return Settings(
        database_url=get_settings().database_url,
        jwt_secret_key=SecretStr(TEST_JWT_SECRET),
        jwt_algorithm="HS256",
        jwt_expire_minutes=60,
    )


@pytest.fixture
def api_client(db_session: Session, auth_settings: Settings) -> Iterator[TestClient]:
    def _override_get_db() -> Iterator[Session]:
        yield db_session

    previous_overrides = dict(main_app.dependency_overrides)
    main_app.dependency_overrides[get_db] = _override_get_db
    main_app.dependency_overrides[get_settings] = lambda: auth_settings
    try:
        with TestClient(main_app) as client:
            yield client
    finally:
        main_app.dependency_overrides.clear()
        main_app.dependency_overrides.update(previous_overrides)


def _create_user(db_session: Session, *, role: str) -> User:
    user = User(
        username=f"insights_{role}_{uuid4().hex[:10]}",
        password_hash=hash_password("S3nha-Teste-123!"),
        role=role,
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def _auth_headers(user: User, settings: Settings) -> dict[str, str]:
    token, _ = create_access_token(user_id=user.id, role=user.role, settings=settings)
    return {"Authorization": f"Bearer {token}"}


def _get_or_create_person(db_session: Session, full_name: str) -> Person:
    person = db_session.scalar(select(Person).where(Person.full_name == full_name))
    if person is None:
        person = Person(full_name=full_name)
        db_session.add(person)
        db_session.flush()
    return person


def _get_area(db_session: Session, code: str) -> Area:
    area = db_session.scalar(select(Area).where(Area.code == code))
    assert area is not None
    return area


def _add_demand(
    db_session: Session,
    *,
    external_item_code: int | None,
    project_name: str,
    area_code: str,
    requester_name: str,
    owner_name: str,
    status: str,
    impact: str,
    urgency: str,
    effort: str,
    requires_exclusive_dedication: bool,
    estimated_days: int,
    start_date: date,
    end_date: date | None,
    progress_pct: Decimal,
    observation: str | None = None,
) -> Demand:
    area = _get_area(db_session, area_code)
    requester = _get_or_create_person(db_session, requester_name)
    owner = _get_or_create_person(db_session, owner_name)
    demand = Demand(
        external_item_code=external_item_code,
        source_hash=None if external_item_code is None else f"{external_item_code:064x}",
        project_name=project_name,
        objective=f"Objetivo de {project_name}",
        area_id=area.id,
        requester_id=requester.id,
        owner_id=owner.id,
        status=status,
        impact=impact,
        urgency=urgency,
        effort=effort,
        priority_score=calculate_priority_score(impact, urgency, effort),
        requires_exclusive_dedication=requires_exclusive_dedication,
        estimated_days=estimated_days,
        start_date=start_date,
        end_date=end_date,
        progress_pct=progress_pct,
        observation=observation,
    )
    db_session.add(demand)
    db_session.flush()
    return demand


def _seed_synthetic_portfolio(db_session: Session) -> None:
    """Seed deterministic portfolio covering all bands, conflicts, risks, and anomalies."""
    today = date.today()

    # 1. Active P1 (100.00), TI, Alice exclusive #1, overdue by 5 days, blocker observation.
    _add_demand(
        db_session,
        external_item_code=101,
        project_name="ERP Core",
        area_code="TI",
        requester_name="Diretoria TI",
        owner_name="Alice Silveira",
        status="IN_PROGRESS",
        impact="CRITICAL",
        urgency="CRITICAL",
        effort="LOW",
        requires_exclusive_dedication=True,
        estimated_days=10,
        start_date=today - timedelta(days=20),
        end_date=today - timedelta(days=5),
        progress_pct=Decimal("60.00"),
        observation="Aguardando liberacao de firewall",
    )

    # 2. Active P2 (65.00), SEGURANCA, Alice exclusive #2 -> cross-area conflict, due in 3 days.
    _add_demand(
        db_session,
        external_item_code=102,
        project_name="Zero Trust",
        area_code="SEGURANCA",
        requester_name="Diretoria TI",
        owner_name="Alice Silveira",
        status="IN_PROGRESS",
        impact="HIGH",
        urgency="MEDIUM",
        effort="MEDIUM",
        requires_exclusive_dedication=True,
        estimated_days=12,
        start_date=today - timedelta(days=10),
        end_date=today + timedelta(days=3),
        progress_pct=Decimal("40.00"),
        observation="Sem bloqueios no momento",
    )

    # 3. Active P3 (53.75), TI, Bob non-exclusive, missing end_date + planning with progress.
    _add_demand(
        db_session,
        external_item_code=None,
        project_name="ERP Core",
        area_code="TI",
        requester_name="Gestao Projetos",
        owner_name="Bruno Mendes",
        status="PLANNING",
        impact="MEDIUM",
        urgency="MEDIUM",
        effort="MEDIUM",
        requires_exclusive_dedication=False,
        estimated_days=20,
        start_date=today - timedelta(days=2),
        end_date=None,
        progress_pct=Decimal("15.00"),
        observation=None,
    )

    # 4. Completed P1 (100.00), INFRAESTRUTURA, Bob, clean (100% + end_date), no active rank.
    _add_demand(
        db_session,
        external_item_code=104,
        project_name="Backup Cloud",
        area_code="INFRAESTRUTURA",
        requester_name="Operacoes",
        owner_name="Bruno Mendes",
        status="COMPLETED",
        impact="CRITICAL",
        urgency="CRITICAL",
        effort="LOW",
        requires_exclusive_dedication=True,
        estimated_days=8,
        start_date=today - timedelta(days=30),
        end_date=today - timedelta(days=10),
        progress_pct=Decimal("100.00"),
        observation=None,
    )

    # 5. Active P4 (25.00), DESENVOLVIMENTO, Carla, on track (NO_PRAZO), zero anomalies.
    _add_demand(
        db_session,
        external_item_code=105,
        project_name="Portal Interno",
        area_code="DESENVOLVIMENTO",
        requester_name="RH",
        owner_name="Carla Duarte",
        status="IN_PROGRESS",
        impact="LOW",
        urgency="LOW",
        effort="VERY_HIGH",
        requires_exclusive_dedication=False,
        estimated_days=30,
        start_date=today - timedelta(days=5),
        end_date=today + timedelta(days=25),
        progress_pct=Decimal("20.00"),
        observation="Execucao normal conforme cronograma",
    )

    # 6. Cancelled P2 (65.00), TI, Carla, clean anomaly row.
    _add_demand(
        db_session,
        external_item_code=106,
        project_name="Legado Desativado",
        area_code="TI",
        requester_name="Operacoes",
        owner_name="Carla Duarte",
        status="CANCELLED",
        impact="HIGH",
        urgency="MEDIUM",
        effort="MEDIUM",
        requires_exclusive_dedication=False,
        estimated_days=5,
        start_date=today - timedelta(days=15),
        end_date=today - timedelta(days=1),
        progress_pct=Decimal("10.00"),
        observation=None,
    )

    db_session.commit()


def test_insights_endpoints_require_authentication_401(api_client: TestClient) -> None:
    for endpoint in INSIGHT_ENDPOINTS:
        response = api_client.get(endpoint)
        assert response.status_code == 401
        assert response.headers.get("www-authenticate") == "Bearer"
        body = response.json()
        assert body["code"] == "UNAUTHORIZED"
        assert body["request_id"]


@pytest.mark.parametrize("role", ["viewer", "admin"])
def test_insights_endpoints_allow_viewer_and_admin_and_never_expose_users_fields(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
    role: str,
) -> None:
    _seed_synthetic_portfolio(db_session)
    user = _create_user(db_session, role=role)
    headers = _auth_headers(user, auth_settings)

    expected_keys_by_endpoint: dict[str, set[str]] = {
        "/api/v1/insights/priority": EXPECTED_PRIORITY_KEYS,
        "/api/v1/insights/workload": EXPECTED_WORKLOAD_KEYS,
        "/api/v1/insights/schedule-risk": EXPECTED_SCHEDULE_RISK_KEYS,
        "/api/v1/insights/anomalies": EXPECTED_ANOMALIES_KEYS,
    }

    for endpoint, expected_keys in expected_keys_by_endpoint.items():
        response = api_client.get(endpoint, headers=headers)
        assert response.status_code == 200
        body = response.json()
        assert set(body.keys()) == {"items", "total"}
        assert body["total"] == len(body["items"])
        assert body["total"] > 0

        for item in body["items"]:
            assert set(item.keys()) == expected_keys
            assert FORBIDDEN_USER_FIELDS.isdisjoint(item.keys())
            assert user.username not in str(item)


def test_priority_insights_fields_ranking_and_filters(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
) -> None:
    _seed_synthetic_portfolio(db_session)
    viewer = _create_user(db_session, role="viewer")
    headers = _auth_headers(viewer, auth_settings)

    all_response = api_client.get("/api/v1/insights/priority", headers=headers)
    assert all_response.status_code == 200
    all_body = all_response.json()
    assert all_body["total"] == 6

    items = all_body["items"]
    # Active demands come first, ranked 1..4; completed P1 must not displace rank 1.
    assert items[0]["project_name"] == "ERP Core"
    assert items[0]["is_active"] is True
    assert items[0]["priority_band"] == "P1 - Crítica"
    assert items[0]["active_priority_rank"] == 1
    assert items[0]["project_demand_count"] == 2
    assert items[0]["project_active_demand_count"] == 2

    completed_items = [item for item in items if item["status"] == "COMPLETED"]
    assert len(completed_items) == 1
    assert completed_items[0]["is_active"] is False
    assert completed_items[0]["active_priority_rank"] is None

    # Filter: only_active=true
    active_response = api_client.get(
        "/api/v1/insights/priority",
        params={"only_active": "true"},
        headers=headers,
    )
    assert active_response.status_code == 200
    active_body = active_response.json()
    assert active_body["total"] == 4
    assert all(item["is_active"] is True for item in active_body["items"])
    assert [item["active_priority_rank"] for item in active_body["items"]] == [1, 2, 3, 4]

    # Filter: area_code + priority_band
    filtered_response = api_client.get(
        "/api/v1/insights/priority",
        params={"area_code": "TI", "priority_band": "P1 - Crítica"},
        headers=headers,
    )
    assert filtered_response.status_code == 200
    filtered_body = filtered_response.json()
    assert filtered_body["total"] == 1
    assert filtered_body["items"][0]["external_item_code"] == 101
    assert filtered_body["items"][0]["area_code"] == "TI"
    assert filtered_body["items"][0]["priority_band"] == "P1 - Crítica"

    # Filter: only_active=false returns all rows (not restricted to active)
    non_restricted = api_client.get(
        "/api/v1/insights/priority",
        params={"only_active": "false"},
        headers=headers,
    )
    assert non_restricted.status_code == 200
    assert non_restricted.json()["total"] == 6


def test_workload_insights_cross_area_conflict_and_filters(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
) -> None:
    _seed_synthetic_portfolio(db_session)
    viewer = _create_user(db_session, role="viewer")
    headers = _auth_headers(viewer, auth_settings)

    all_response = api_client.get("/api/v1/insights/workload", headers=headers)
    assert all_response.status_code == 200
    all_body = all_response.json()
    # Pairs: (Alice, TI), (Alice, SEGURANCA), (Bruno, TI), (Bruno, INFRA), (Carla, DEV), (Carla, TI)
    assert all_body["total"] == 6

    # Filter: only_conflicts=true returns only Alice's 2 area rows
    conflicts_response = api_client.get(
        "/api/v1/insights/workload",
        params={"only_conflicts": "true"},
        headers=headers,
    )
    assert conflicts_response.status_code == 200
    conflicts_body = conflicts_response.json()
    assert conflicts_body["total"] == 2
    assert {item["owner_name"] for item in conflicts_body["items"]} == {"Alice Silveira"}
    assert {item["area_code"] for item in conflicts_body["items"]} == {"TI", "SEGURANCA"}
    for item in conflicts_body["items"]:
        assert item["has_exclusive_conflict"] is True
        assert item["active_exclusive_demands"] == 1
        assert item["owner_total_active_exclusive_demands"] == 2

    # Filter: only_conflicts=true + area_code=SEGURANCA
    area_conflict = api_client.get(
        "/api/v1/insights/workload",
        params={"only_conflicts": "true", "area_code": "SEGURANCA"},
        headers=headers,
    )
    assert area_conflict.status_code == 200
    area_body = area_conflict.json()
    assert area_body["total"] == 1
    assert area_body["items"][0]["area_code"] == "SEGURANCA"
    assert area_body["items"][0]["has_exclusive_conflict"] is True

    # Filter: area_code=INFRAESTRUTURA (only completed exclusive demand -> no conflict)
    infra_response = api_client.get(
        "/api/v1/insights/workload",
        params={"area_code": "INFRAESTRUTURA"},
        headers=headers,
    )
    assert infra_response.status_code == 200
    infra_body = infra_response.json()
    assert infra_body["total"] == 1
    assert infra_body["items"][0]["owner_name"] == "Bruno Mendes"
    assert infra_body["items"][0]["completed_demands"] == 1
    assert infra_body["items"][0]["active_demands"] == 0
    assert infra_body["items"][0]["has_exclusive_conflict"] is False


def test_schedule_risk_insights_statuses_metrics_and_filters(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
) -> None:
    _seed_synthetic_portfolio(db_session)
    admin = _create_user(db_session, role="admin")
    headers = _auth_headers(admin, auth_settings)

    all_response = api_client.get("/api/v1/insights/schedule-risk", headers=headers)
    assert all_response.status_code == 200
    all_body = all_response.json()
    assert all_body["total"] == 6
    assert [item["schedule_risk_status"] for item in all_body["items"]] == [
        "ATRASADA",
        "VENCE_EM_7_DIAS",
        "SEM_DATA_FINAL",
        "NO_PRAZO",
        "CONCLUIDA",
        "CANCELADA",
    ]

    overdue_response = api_client.get(
        "/api/v1/insights/schedule-risk",
        params={"risk_status": "ATRASADA"},
        headers=headers,
    )
    assert overdue_response.status_code == 200
    overdue_body = overdue_response.json()
    assert overdue_body["total"] == 1
    overdue_item = overdue_body["items"][0]
    assert overdue_item["external_item_code"] == 101
    assert overdue_item["schedule_risk_status"] == "ATRASADA"
    assert overdue_item["days_overdue"] == 5
    assert overdue_item["calendar_duration_days"] == 15
    assert overdue_item["schedule_overrun_days"] == 5

    no_end_date = api_client.get(
        "/api/v1/insights/schedule-risk",
        params={"risk_status": "SEM_DATA_FINAL", "area_code": "TI"},
        headers=headers,
    )
    assert no_end_date.status_code == 200
    no_end_body = no_end_date.json()
    assert no_end_body["total"] == 1
    assert no_end_body["items"][0]["end_date"] is None
    assert no_end_body["items"][0]["calendar_duration_days"] is None
    assert no_end_body["items"][0]["schedule_overrun_days"] is None
    assert no_end_body["items"][0]["days_overdue"] == 0


def test_anomalies_insights_flags_summary_and_filters(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
) -> None:
    _seed_synthetic_portfolio(db_session)
    viewer = _create_user(db_session, role="viewer")
    headers = _auth_headers(viewer, auth_settings)

    all_response = api_client.get("/api/v1/insights/anomalies", headers=headers)
    assert all_response.status_code == 200
    all_body = all_response.json()
    assert all_body["total"] == 6

    only_anomalies = api_client.get(
        "/api/v1/insights/anomalies",
        params={"only_anomalies": "true"},
        headers=headers,
    )
    assert only_anomalies.status_code == 200
    anomalies_body = only_anomalies.json()
    assert anomalies_body["total"] == 2
    assert all(item["has_anomaly"] is True for item in anomalies_body["items"])

    # Ordered by anomaly_count DESC: planning_with_progress + active_without_end_date (2) first.
    first, second = anomalies_body["items"]
    assert first["anomaly_count"] == 2
    assert first["planning_with_progress"] is True
    assert first["active_without_end_date"] is True
    assert first["anomaly_summary"] is not None
    assert "Planejamento com progresso maior que 0%" in first["anomaly_summary"]
    assert "Ativa sem data final" in first["anomaly_summary"]

    assert second["external_item_code"] == 101
    assert second["anomaly_count"] == 1
    assert second["observation_blocker_detected"] is True
    assert second["anomaly_summary"] == "Observação indica bloqueio ou risco"

    # Negation phrase ("Sem bloqueios no momento") must remain clean in SEGURANCA.
    seguranca = api_client.get(
        "/api/v1/insights/anomalies",
        params={"area_code": "SEGURANCA"},
        headers=headers,
    )
    assert seguranca.status_code == 200
    seg_body = seguranca.json()
    assert seg_body["total"] == 1
    assert seg_body["items"][0]["has_anomaly"] is False
    assert seg_body["items"][0]["anomaly_count"] == 0
    assert seg_body["items"][0]["anomaly_summary"] is None

    # Empty result when filtering anomalies in a clean area
    clean_only = api_client.get(
        "/api/v1/insights/anomalies",
        params={"only_anomalies": "true", "area_code": "SEGURANCA"},
        headers=headers,
    )
    assert clean_only.status_code == 200
    assert clean_only.json() == {"items": [], "total": 0}


def test_insights_reject_invalid_query_filter_values_with_422(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
) -> None:
    viewer = _create_user(db_session, role="viewer")
    headers = _auth_headers(viewer, auth_settings)

    invalid_calls = [
        ("/api/v1/insights/priority", {"priority_band": "P9 - Invalida"}),
        ("/api/v1/insights/workload", {"area_code": "AREA_INEXISTENTE"}),
        ("/api/v1/insights/schedule-risk", {"risk_status": "DESCONHECIDO"}),
        ("/api/v1/insights/anomalies", {"area_code": "RH"}),
    ]

    for endpoint, params in invalid_calls:
        response = api_client.get(endpoint, params=params, headers=headers)
        assert response.status_code == 422
        body = response.json()
        assert body["code"] == "VALIDATION_ERROR"
        assert body["request_id"]
