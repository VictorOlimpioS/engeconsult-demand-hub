from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import delete
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db, get_engine
from app.core.security import create_access_token, hash_password
from app.db.seed import CANONICAL_AREAS
from app.main import app as main_app
from app.models import Area, Demand, Person, User

TEST_JWT_SECRET = "integration-test-people-jwt-secret-key-at-least-32b"


@pytest.fixture(scope="module", autouse=True)
def migrated_schema() -> None:
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture
def db_session() -> Iterator[Session]:
    """Isolated PostgreSQL session rolled back after each test."""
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
            session.execute(delete(Person))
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
        username=f"people_{role}_{uuid4().hex[:10]}",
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


def _seed_people(db_session: Session, names: list[str]) -> None:
    for name in names:
        db_session.add(Person(full_name=name))
    db_session.commit()


def _sample_demand_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "project_name": "Integracao Cadastro de Pessoas",
        "objective": "Validar persistencia de novas pessoas via POST demands",
        "area_code": "TI",
        "requester_name": "Ada Lovelace",
        "owner_name": "Margaret Hamilton",
        "status": "PLANNING",
        "impact": "HIGH",
        "urgency": "MEDIUM",
        "effort": "LOW",
        "requires_exclusive_dedication": False,
        "estimated_days": 10,
        "start_date": "2025-06-01",
        "end_date": "2025-06-15",
        "progress_pct": "0.00",
        "observation": None,
        "external_item_code": None,
    }
    payload.update(overrides)
    return payload


def test_list_people_requires_authentication_401(api_client: TestClient) -> None:
    response = api_client.get("/api/v1/people")
    assert response.status_code == 401
    assert response.headers.get("WWW-Authenticate") == "Bearer"
    body = response.json()
    assert body["code"] == "UNAUTHORIZED"
    assert body["request_id"]


@pytest.mark.parametrize("role", ["viewer", "admin"])
def test_list_people_returns_alphabetical_list_for_viewer_and_admin(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
    role: str,
) -> None:
    user = _create_user(db_session, role=role)
    _seed_people(db_session, ["Zelia Mendes", "Ana Beatriz", "Carlos Eduardo"])

    response = api_client.get("/api/v1/people", headers=_auth_headers(user, auth_settings))
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 3
    assert [item["full_name"] for item in body["items"]] == [
        "Ana Beatriz",
        "Carlos Eduardo",
        "Zelia Mendes",
    ]
    for item in body["items"]:
        assert set(item.keys()) == {"id", "full_name"}
        assert isinstance(item["id"], int)
        assert user.username not in item["full_name"]


def test_list_people_search_case_insensitive_and_escapes_wildcards(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
) -> None:
    viewer = _create_user(db_session, role="viewer")
    _seed_people(
        db_session,
        [
            "Maria Oliveira",
            "Ana 100% Qualidade",
            "Bruno_Silveira",
            "Carlos\\Infra",
            "Pedro Santos",
        ],
    )
    headers = _auth_headers(viewer, auth_settings)

    case_resp = api_client.get("/api/v1/people", params={"search": "mArIa"}, headers=headers)
    assert case_resp.status_code == 200
    assert case_resp.json()["total"] == 1
    assert [item["full_name"] for item in case_resp.json()["items"]] == ["Maria Oliveira"]

    percent_resp = api_client.get("/api/v1/people", params={"search": "%"}, headers=headers)
    assert percent_resp.status_code == 200
    assert percent_resp.json()["total"] == 1
    assert [item["full_name"] for item in percent_resp.json()["items"]] == ["Ana 100% Qualidade"]

    underscore_resp = api_client.get("/api/v1/people", params={"search": "_"}, headers=headers)
    assert underscore_resp.status_code == 200
    assert underscore_resp.json()["total"] == 1
    assert [item["full_name"] for item in underscore_resp.json()["items"]] == ["Bruno_Silveira"]

    backslash_resp = api_client.get("/api/v1/people", params={"search": "\\"}, headers=headers)
    assert backslash_resp.status_code == 200
    assert backslash_resp.json()["total"] == 1
    assert [item["full_name"] for item in backslash_resp.json()["items"]] == ["Carlos\\Infra"]

    blank_resp = api_client.get("/api/v1/people", params={"search": "   "}, headers=headers)
    assert blank_resp.status_code == 200
    assert blank_resp.json()["total"] == 5


def test_person_created_via_post_demands_appears_in_list_people(
    api_client: TestClient,
    db_session: Session,
    auth_settings: Settings,
) -> None:
    admin = _create_user(db_session, role="admin")
    headers = _auth_headers(admin, auth_settings)

    before_resp = api_client.get("/api/v1/people", headers=headers)
    assert before_resp.status_code == 200
    assert before_resp.json() == {"items": [], "total": 0}

    create_resp = api_client.post(
        "/api/v1/demands",
        json=_sample_demand_payload(
            requester_name="Fernanda Costa",
            owner_name="Ricardo Almeida",
        ),
        headers=headers,
    )
    assert create_resp.status_code == 201

    after_resp = api_client.get("/api/v1/people", headers=headers)
    assert after_resp.status_code == 200
    body = after_resp.json()
    assert body["total"] == 2
    assert [item["full_name"] for item in body["items"]] == [
        "Fernanda Costa",
        "Ricardo Almeida",
    ]
