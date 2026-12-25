from collections.abc import Iterator
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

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
from app.main import app as main_app
from app.models import Area, Demand, Person, User

TEST_JWT_SECRET = "integration-test-jwt-secret-key-at-least-32-bytes"

EXPECTED_DEMAND_RESPONSE_KEYS: set[str] = {
    "id",
    "external_item_code",
    "project_name",
    "objective",
    "area_code",
    "area_name",
    "requester_name",
    "owner_name",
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
    "created_at",
    "updated_at",
    "created_by",
    "updated_by",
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
        username=f"demands_{role}_{uuid4().hex[:10]}",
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


def _sample_payload(**overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "project_name": "Portal de Governanca",
        "objective": "Centralizar demandas estrategicas de TI",
        "area_code": "TI",
        "requester_name": "Grace Hopper",
        "owner_name": "Linus Torvalds",
        "status": "IN_PROGRESS",
        "impact": "HIGH",
        "urgency": "MEDIUM",
        "effort": "MEDIUM",
        "requires_exclusive_dedication": False,
        "estimated_days": 15,
        "start_date": "2025-05-01",
        "end_date": "2025-05-30",
        "progress_pct": "45.50",
        "observation": "Aguardando aprovacao de arquitetura",
        "external_item_code": None,
    }
    payload.update(overrides)
    return payload


def test_demands_endpoints_require_authentication_401(api_client: TestClient) -> None:
    target_id = uuid4()
    responses = [
        api_client.get("/api/v1/demands"),
        api_client.get(f"/api/v1/demands/{target_id}"),
        api_client.post("/api/v1/demands", json=_sample_payload()),
        api_client.put(f"/api/v1/demands/{target_id}", json=_sample_payload()),
        api_client.patch(f"/api/v1/demands/{target_id}", json={"status": "PAUSED"}),
        api_client.delete(f"/api/v1/demands/{target_id}"),
    ]

    for response in responses:
        assert response.status_code == 401
        assert response.headers["www-authenticate"] == "Bearer"
        body = response.json()
        assert set(body.keys()) == {"code", "message", "details", "request_id"}
        assert body["code"] == "UNAUTHORIZED"
        assert UUID(body["request_id"]).version == 4


def test_viewer_can_read_demands_but_gets_403_on_mutations(
    api_client: TestClient, db_session: Session, auth_settings: Settings
) -> None:
    admin = _create_user(db_session, role="admin")
    viewer = _create_user(db_session, role="viewer")
    admin_headers = _auth_headers(admin, auth_settings)
    viewer_headers = _auth_headers(viewer, auth_settings)

    created = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(external_item_code=501),
        headers=admin_headers,
    )
    assert created.status_code == 201
    demand_id = created.json()["id"]

    list_response = api_client.get("/api/v1/demands", headers=viewer_headers)
    assert list_response.status_code == 200
    list_body = list_response.json()
    assert list_body["total"] == 1
    assert list_body["page"] == 1
    assert list_body["page_size"] == 20
    assert list_body["total_pages"] == 1
    assert len(list_body["items"]) == 1
    assert set(list_body["items"][0].keys()) == EXPECTED_DEMAND_RESPONSE_KEYS

    detail_response = api_client.get(f"/api/v1/demands/{demand_id}", headers=viewer_headers)
    assert detail_response.status_code == 200
    detail_body = detail_response.json()
    assert set(detail_body.keys()) == EXPECTED_DEMAND_RESPONSE_KEYS
    assert detail_body["id"] == demand_id
    assert "password_hash" not in detail_body
    assert "source_hash" not in detail_body

    forbidden_responses = [
        api_client.post("/api/v1/demands", json=_sample_payload(), headers=viewer_headers),
        api_client.put(
            f"/api/v1/demands/{demand_id}",
            json=_sample_payload(),
            headers=viewer_headers,
        ),
        api_client.patch(
            f"/api/v1/demands/{demand_id}",
            json={"status": "PAUSED"},
            headers=viewer_headers,
        ),
        api_client.delete(f"/api/v1/demands/{demand_id}", headers=viewer_headers),
    ]
    for response in forbidden_responses:
        assert response.status_code == 403
        body = response.json()
        assert set(body.keys()) == {"code", "message", "details", "request_id"}
        assert body["code"] == "FORBIDDEN"


def test_admin_full_crud_lifecycle(
    api_client: TestClient, db_session: Session, auth_settings: Settings
) -> None:
    admin = _create_user(db_session, role="admin")
    headers = _auth_headers(admin, auth_settings)

    create_response = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(
            project_name="  Modernizacao ERP  ",
            requester_name="  Ada Lovelace  ",
            owner_name="  Margaret Hamilton  ",
            external_item_code=701,
        ),
        headers=headers,
    )
    assert create_response.status_code == 201
    created = create_response.json()
    assert set(created.keys()) == EXPECTED_DEMAND_RESPONSE_KEYS
    demand_id = created["id"]
    assert created["project_name"] == "Modernizacao ERP"
    assert created["requester_name"] == "Ada Lovelace"
    assert created["owner_name"] == "Margaret Hamilton"
    assert created["area_code"] == "TI"
    assert created["area_name"] == "TI"
    assert Decimal(created["priority_score"]) == Decimal("65.00")
    assert created["created_by"] == str(admin.id)
    assert created["updated_by"] == str(admin.id)

    get_response = api_client.get(f"/api/v1/demands/{demand_id}", headers=headers)
    assert get_response.status_code == 200
    assert get_response.json()["id"] == demand_id

    put_response = api_client.put(
        f"/api/v1/demands/{demand_id}",
        json=_sample_payload(
            project_name="Modernizacao ERP v2",
            area_code="SEGURANCA",
            requester_name="Ada Lovelace",
            owner_name="Ken Thompson",
            status="PAUSED",
            impact="CRITICAL",
            urgency="CRITICAL",
            effort="LOW",
            requires_exclusive_dedication=True,
            estimated_days=25,
            start_date="2025-06-01",
            end_date="2025-07-15",
            progress_pct="80.00",
            observation="Revisao de seguranca concluida",
            external_item_code=702,
        ),
        headers=headers,
    )
    assert put_response.status_code == 200
    updated = put_response.json()
    assert updated["project_name"] == "Modernizacao ERP v2"
    assert updated["area_code"] == "SEGURANCA"
    assert updated["area_name"] == "Segurança"
    assert updated["owner_name"] == "Ken Thompson"
    assert updated["status"] == "PAUSED"
    assert Decimal(updated["priority_score"]) == Decimal("100.00")
    assert updated["external_item_code"] == 702

    # Ensure people get_or_create did not duplicate "Ada Lovelace".
    ada_count = len(
        db_session.scalars(select(Person).where(Person.full_name == "Ada Lovelace")).all()
    )
    assert ada_count == 1

    patch_response = api_client.patch(
        f"/api/v1/demands/{demand_id}",
        json={
            "status": "COMPLETED",
            "effort": "VERY_HIGH",
            "progress_pct": "100.00",
            "end_date": None,
            "observation": "   ",
        },
        headers=headers,
    )
    assert patch_response.status_code == 200
    patched = patch_response.json()
    assert patched["status"] == "COMPLETED"
    assert patched["project_name"] == "Modernizacao ERP v2"
    assert patched["end_date"] is None
    assert patched["observation"] is None
    assert Decimal(patched["progress_pct"]) == Decimal("100.00")
    # CRITICAL (4*0.45) + CRITICAL (4*0.40) + VERY_HIGH ((5-4)*0.15) = 3.55 / 4 * 100 = 88.75
    assert Decimal(patched["priority_score"]) == Decimal("88.75")

    delete_response = api_client.delete(f"/api/v1/demands/{demand_id}", headers=headers)
    assert delete_response.status_code == 204
    assert delete_response.content == b""

    missing_get = api_client.get(f"/api/v1/demands/{demand_id}", headers=headers)
    assert missing_get.status_code == 404
    missing_body = missing_get.json()
    assert missing_body["code"] == "DEMAND_NOT_FOUND"
    assert set(missing_body.keys()) == {"code", "message", "details", "request_id"}

    for response in (
        api_client.put(f"/api/v1/demands/{demand_id}", json=_sample_payload(), headers=headers),
        api_client.patch(
            f"/api/v1/demands/{demand_id}",
            json={"status": "PAUSED"},
            headers=headers,
        ),
        api_client.delete(f"/api/v1/demands/{demand_id}", headers=headers),
    ):
        assert response.status_code == 404
        assert response.json()["code"] == "DEMAND_NOT_FOUND"


def test_forged_priority_score_and_audit_fields_are_ignored_and_computed_server_side(
    api_client: TestClient, db_session: Session, auth_settings: Settings
) -> None:
    admin_creator = _create_user(db_session, role="admin")
    admin_editor = _create_user(db_session, role="admin")
    creator_headers = _auth_headers(admin_creator, auth_settings)
    editor_headers = _auth_headers(admin_editor, auth_settings)
    forged_actor = str(uuid4())

    create_payload = _sample_payload(
        impact="LOW",
        urgency="LOW",
        effort="VERY_HIGH",
        priority_score="99.99",
        created_by=forged_actor,
        updated_by=forged_actor,
        created_at="2020-01-01T00:00:00Z",
        updated_at="2020-01-01T00:00:00Z",
        source_hash="a" * 64,
    )
    created_resp = api_client.post("/api/v1/demands", json=create_payload, headers=creator_headers)
    assert created_resp.status_code == 201
    created = created_resp.json()
    demand_id = created["id"]

    assert Decimal(created["priority_score"]) == Decimal("25.00")
    assert created["created_by"] == str(admin_creator.id)
    assert created["updated_by"] == str(admin_creator.id)
    assert not created["created_at"].startswith("2020-01-01")
    assert not created["updated_at"].startswith("2020-01-01")

    persisted = db_session.scalar(select(Demand).where(Demand.id == UUID(demand_id)))
    assert persisted is not None
    assert persisted.source_hash is None

    patch_resp = api_client.patch(
        f"/api/v1/demands/{demand_id}",
        json={
            "impact": "CRITICAL",
            "urgency": "CRITICAL",
            "effort": "LOW",
            "priority_score": "11.11",
            "created_by": str(admin_editor.id),
            "updated_by": forged_actor,
            "created_at": "2020-01-01T00:00:00Z",
            "updated_at": "2020-01-01T00:00:00Z",
            "source_hash": "b" * 64,
        },
        headers=editor_headers,
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert Decimal(patched["priority_score"]) == Decimal("100.00")
    assert patched["created_by"] == str(admin_creator.id)
    assert patched["updated_by"] == str(admin_editor.id)
    assert patched["created_at"] == created["created_at"]

    put_resp = api_client.put(
        f"/api/v1/demands/{demand_id}",
        json=_sample_payload(
            impact="HIGH",
            urgency="MEDIUM",
            effort="MEDIUM",
            priority_score="12.34",
            created_by=forged_actor,
            updated_by=forged_actor,
            source_hash="c" * 64,
        ),
        headers=editor_headers,
    )
    assert put_resp.status_code == 200
    replaced = put_resp.json()
    assert Decimal(replaced["priority_score"]) == Decimal("65.00")
    assert replaced["created_by"] == str(admin_creator.id)
    assert replaced["updated_by"] == str(admin_editor.id)
    assert replaced["created_at"] == created["created_at"]


def test_list_demands_pagination_filters_and_sorting(
    api_client: TestClient, db_session: Session, auth_settings: Settings
) -> None:
    admin = _create_user(db_session, role="admin")
    viewer = _create_user(db_session, role="viewer")
    admin_headers = _auth_headers(admin, auth_settings)
    viewer_headers = _auth_headers(viewer, auth_settings)

    empty_resp = api_client.get("/api/v1/demands", headers=viewer_headers)
    assert empty_resp.status_code == 200
    assert empty_resp.json() == {
        "items": [],
        "total": 0,
        "page": 1,
        "page_size": 20,
        "total_pages": 0,
    }

    fixtures = [
        _sample_payload(
            project_name="Alpha Firewall",
            objective="Blindar perimetro corporativo",
            area_code="SEGURANCA",
            requester_name="Alan Turing",
            owner_name="Linus Torvalds",
            status="IN_PROGRESS",
            impact="CRITICAL",
            urgency="CRITICAL",
            effort="LOW",  # 100.00
            estimated_days=10,
            start_date="2025-03-01",
            end_date="2025-04-01",
            progress_pct="20.00",
            observation="Bloqueio de certificado SSL",
            external_item_code=801,
        ),
        _sample_payload(
            project_name="Beta Data Lake",
            objective="Unificar base de BI",
            area_code="BANCO_DE_DADOS",
            requester_name="Edgar Codd",
            owner_name="Bjarne Stroustrup",
            status="PLANNING",
            impact="HIGH",
            urgency="HIGH",
            effort="MEDIUM",  # 75.00
            estimated_days=30,
            start_date="2025-01-15",
            end_date="2025-03-15",
            progress_pct="10.00",
            observation="Sem pendencias",
            external_item_code=802,
        ),
        _sample_payload(
            project_name="Gamma SSO",
            objective="Integracao SAML para colaboradores",
            area_code="SEGURANCA",
            requester_name="Diffie Hellman",
            owner_name="Linus Torvalds",
            status="COMPLETED",
            impact="MEDIUM",
            urgency="HIGH",
            effort="MEDIUM",  # 63.75
            estimated_days=20,
            start_date="2025-02-10",
            end_date="2025-03-10",
            progress_pct="100.00",
            observation="Entregue em producao",
            external_item_code=803,
        ),
        _sample_payload(
            project_name="Delta Backup",
            objective="Automacao de snapshots",
            area_code="INFRAESTRUTURA",
            requester_name="Grace Hopper",
            owner_name="Bill Gates",
            status="IN_PROGRESS",
            impact="LOW",
            urgency="LOW",
            effort="VERY_HIGH",  # 25.00
            estimated_days=5,
            start_date="2025-04-10",
            end_date=None,
            progress_pct="50.00",
            observation="Aguardando storage",
            external_item_code=804,
        ),
        _sample_payload(
            project_name="Epsilon API",
            objective="Microservico de integracao",
            area_code="DESENVOLVIMENTO",
            requester_name="Guido van Rossum",
            owner_name="Margaret Hamilton",
            status="PAUSED",
            impact="HIGH",
            urgency="MEDIUM",
            effort="MEDIUM",  # 65.00
            estimated_days=12,
            start_date="2025-05-05",
            end_date="2025-05-25",
            progress_pct="75.00",
            observation=None,
            external_item_code=805,
        ),
    ]
    for item in fixtures:
        resp = api_client.post("/api/v1/demands", json=item, headers=admin_headers)
        assert resp.status_code == 201

    # Default sort: priority_score DESC (100.00, 75.00, 65.00, 63.75, 25.00).
    page1 = api_client.get("/api/v1/demands?page=1&page_size=2", headers=viewer_headers)
    assert page1.status_code == 200
    body1 = page1.json()
    assert body1["total"] == 5
    assert body1["page"] == 1
    assert body1["page_size"] == 2
    assert body1["total_pages"] == 3
    assert [i["project_name"] for i in body1["items"]] == ["Alpha Firewall", "Beta Data Lake"]

    page3 = api_client.get("/api/v1/demands?page=3&page_size=2", headers=viewer_headers)
    assert page3.status_code == 200
    body3 = page3.json()
    assert body3["total"] == 5
    assert body3["total_pages"] == 3
    assert [i["project_name"] for i in body3["items"]] == ["Delta Backup"]

    out_of_range = api_client.get("/api/v1/demands?page=4&page_size=2", headers=viewer_headers)
    assert out_of_range.status_code == 200
    assert out_of_range.json()["items"] == []
    assert out_of_range.json()["total"] == 5
    assert out_of_range.json()["total_pages"] == 3

    # Filter by area_code.
    by_area = api_client.get("/api/v1/demands?area_code=SEGURANCA", headers=viewer_headers)
    assert by_area.status_code == 200
    assert [i["project_name"] for i in by_area.json()["items"]] == ["Alpha Firewall", "Gamma SSO"]

    # Filter by status.
    by_status = api_client.get("/api/v1/demands?status=IN_PROGRESS", headers=viewer_headers)
    assert by_status.status_code == 200
    assert [i["project_name"] for i in by_status.json()["items"]] == [
        "Alpha Firewall",
        "Delta Backup",
    ]

    # Filter by owner (case-insensitive partial match).
    by_owner = api_client.get("/api/v1/demands?owner=torvalds", headers=viewer_headers)
    assert by_owner.status_code == 200
    assert [i["project_name"] for i in by_owner.json()["items"]] == ["Alpha Firewall", "Gamma SSO"]

    # Search across project_name, objective, observation, requester_name, and owner_name.
    search_cases = [
        ("firewall", ["Alpha Firewall"]),
        ("saml", ["Gamma SSO"]),
        ("ssl", ["Alpha Firewall"]),
        ("rossum", ["Epsilon API"]),
        ("stroustrup", ["Beta Data Lake"]),
    ]
    for query, expected_names in search_cases:
        resp = api_client.get(f"/api/v1/demands?search={query}", headers=viewer_headers)
        assert resp.status_code == 200
        assert [i["project_name"] for i in resp.json()["items"]] == expected_names

    # Sorting allowlist checks.
    by_name_asc = api_client.get(
        "/api/v1/demands?sort_by=project_name&sort_order=asc", headers=viewer_headers
    )
    assert by_name_asc.status_code == 200
    assert [i["project_name"] for i in by_name_asc.json()["items"]] == [
        "Alpha Firewall",
        "Beta Data Lake",
        "Delta Backup",
        "Epsilon API",
        "Gamma SSO",
    ]

    by_days_desc = api_client.get(
        "/api/v1/demands?sort_by=estimated_days&sort_order=desc", headers=viewer_headers
    )
    assert by_days_desc.status_code == 200
    assert [i["estimated_days"] for i in by_days_desc.json()["items"]] == [30, 20, 12, 10, 5]

    by_start_asc = api_client.get(
        "/api/v1/demands?sort_by=start_date&sort_order=asc", headers=viewer_headers
    )
    assert by_start_asc.status_code == 200
    assert [i["start_date"] for i in by_start_asc.json()["items"]] == [
        "2025-01-15",
        "2025-02-10",
        "2025-03-01",
        "2025-04-10",
        "2025-05-05",
    ]

    by_progress_desc = api_client.get(
        "/api/v1/demands?sort_by=progress_pct&sort_order=desc", headers=viewer_headers
    )
    assert by_progress_desc.status_code == 200
    assert [Decimal(i["progress_pct"]) for i in by_progress_desc.json()["items"]] == [
        Decimal("100.00"),
        Decimal("75.00"),
        Decimal("50.00"),
        Decimal("20.00"),
        Decimal("10.00"),
    ]

    # Disallowed sort_by and invalid pagination params return 422.
    for invalid_query in (
        "sort_by=owner_id",
        "sort_order=random",
        "page=0",
        "page_size=101",
    ):
        resp = api_client.get(f"/api/v1/demands?{invalid_query}", headers=viewer_headers)
        assert resp.status_code == 422
        assert resp.json()["code"] == "VALIDATION_ERROR"


def test_validation_422_for_invalid_dates_fields_and_missing_area(
    api_client: TestClient, db_session: Session, auth_settings: Settings
) -> None:
    admin = _create_user(db_session, role="admin")
    headers = _auth_headers(admin, auth_settings)

    # POST with end_date < start_date -> 422.
    bad_dates_post = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(start_date="2025-05-10", end_date="2025-05-09"),
        headers=headers,
    )
    assert bad_dates_post.status_code == 422
    assert bad_dates_post.json()["code"] == "VALIDATION_ERROR"

    # Invalid input fields -> 422.
    invalid_payloads = [
        _sample_payload(project_name="   "),
        _sample_payload(objective=""),
        _sample_payload(requester_name="  "),
        _sample_payload(owner_name="  "),
        _sample_payload(area_code="MARKETING"),
        _sample_payload(status="UNKNOWN"),
        _sample_payload(estimated_days=0),
        _sample_payload(progress_pct="100.01"),
        _sample_payload(progress_pct="-1"),
        _sample_payload(external_item_code=0),
    ]
    for payload in invalid_payloads:
        resp = api_client.post("/api/v1/demands", json=payload, headers=headers)
        assert resp.status_code == 422
        assert resp.json()["code"] == "VALIDATION_ERROR"

    # Create valid demand to test PUT and PATCH date rules.
    created = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(start_date="2025-06-10", end_date="2025-06-20"),
        headers=headers,
    )
    assert created.status_code == 201
    demand_id = created.json()["id"]

    bad_put = api_client.put(
        f"/api/v1/demands/{demand_id}",
        json=_sample_payload(start_date="2025-06-10", end_date="2025-06-01"),
        headers=headers,
    )
    assert bad_put.status_code == 422
    assert bad_put.json()["code"] == "VALIDATION_ERROR"

    # PATCH setting only end_date before persisted start_date -> 422.
    bad_patch_end = api_client.patch(
        f"/api/v1/demands/{demand_id}",
        json={"end_date": "2025-06-05"},
        headers=headers,
    )
    assert bad_patch_end.status_code == 422
    assert bad_patch_end.json()["code"] == "VALIDATION_ERROR"

    # PATCH setting only start_date after persisted end_date -> 422.
    bad_patch_start = api_client.patch(
        f"/api/v1/demands/{demand_id}",
        json={"start_date": "2025-06-25"},
        headers=headers,
    )
    assert bad_patch_start.status_code == 422
    assert bad_patch_start.json()["code"] == "VALIDATION_ERROR"

    # PATCH explicitly setting a non-nullable field to null -> 422.
    bad_patch_null = api_client.patch(
        f"/api/v1/demands/{demand_id}",
        json={"project_name": None},
        headers=headers,
    )
    assert bad_patch_null.status_code == 422
    assert bad_patch_null.json()["code"] == "VALIDATION_ERROR"

    # If a canonical area is absent from public.areas, service returns safe 422 without SQL leak.
    db_session.execute(delete(Area).where(Area.code == "INFRAESTRUTURA"))
    db_session.commit()
    missing_area_resp = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(area_code="INFRAESTRUTURA"),
        headers=headers,
    )
    assert missing_area_resp.status_code == 422
    missing_area_body = missing_area_resp.json()
    assert missing_area_body["code"] == "VALIDATION_ERROR"
    assert "SELECT" not in missing_area_resp.text.upper()


def test_duplicate_external_item_code_returns_409_without_leaking_sql(
    api_client: TestClient, db_session: Session, auth_settings: Settings
) -> None:
    admin = _create_user(db_session, role="admin")
    headers = _auth_headers(admin, auth_settings)

    first = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(project_name="Demanda Original", external_item_code=9001),
        headers=headers,
    )
    assert first.status_code == 201
    first_id = first.json()["id"]

    duplicate_post = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(project_name="Demanda Duplicada", external_item_code=9001),
        headers=headers,
    )
    assert duplicate_post.status_code == 409
    dup_body = duplicate_post.json()
    assert set(dup_body.keys()) == {"code", "message", "details", "request_id"}
    assert dup_body["code"] == "DEMAND_CONFLICT"
    assert UUID(dup_body["request_id"]).version == 4
    for forbidden_fragment in ("INSERT", "SELECT", "uq_demands", "psycopg", "DETAIL:", "Key ("):
        assert forbidden_fragment not in duplicate_post.text

    second = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(project_name="Segunda Demanda", external_item_code=9002),
        headers=headers,
    )
    assert second.status_code == 201
    second_id = second.json()["id"]

    duplicate_patch = api_client.patch(
        f"/api/v1/demands/{second_id}",
        json={"external_item_code": 9001},
        headers=headers,
    )
    assert duplicate_patch.status_code == 409
    assert duplicate_patch.json()["code"] == "DEMAND_CONFLICT"
    for forbidden_fragment in ("UPDATE", "uq_demands", "psycopg", "DETAIL:", "Key ("):
        assert forbidden_fragment not in duplicate_patch.text

    # Confirm session recovered cleanly after rollback and both demands remain intact.
    check_first = api_client.get(f"/api/v1/demands/{first_id}", headers=headers)
    check_second = api_client.get(f"/api/v1/demands/{second_id}", headers=headers)
    assert check_first.status_code == 200
    assert check_first.json()["external_item_code"] == 9001
    assert check_second.status_code == 200
    assert check_second.json()["external_item_code"] == 9002


def test_delete_in_progress_demand_returns_409_and_keeps_record_persisted(
    api_client: TestClient, db_session: Session, auth_settings: Settings
) -> None:
    admin = _create_user(db_session, role="admin")
    headers = _auth_headers(admin, auth_settings)

    created = api_client.post(
        "/api/v1/demands",
        json=_sample_payload(
            project_name="Integracao Critica em Execucao",
            status="IN_PROGRESS",
            external_item_code=9101,
        ),
        headers=headers,
    )
    assert created.status_code == 201
    demand_id = created.json()["id"]

    blocked_delete = api_client.delete(f"/api/v1/demands/{demand_id}", headers=headers)
    assert blocked_delete.status_code == 409
    body = blocked_delete.json()
    assert set(body.keys()) == {"code", "message", "details", "request_id"}
    assert body["code"] == "DEMAND_CONFLICT"
    assert (
        body["message"]
        == "Demandas em andamento não podem ser excluídas. "
        "Pause ou cancele a demanda antes de excluir."
    )
    assert body["details"] is None
    assert UUID(body["request_id"]).version == 4

    persisted = db_session.scalar(select(Demand).where(Demand.id == UUID(demand_id)))
    assert persisted is not None
    assert persisted.status == "IN_PROGRESS"

    get_after_block = api_client.get(f"/api/v1/demands/{demand_id}", headers=headers)
    assert get_after_block.status_code == 200
    assert get_after_block.json()["id"] == demand_id
    assert get_after_block.json()["status"] == "IN_PROGRESS"

    # Pausing the demand unlocks deletion cleanly.
    pause_response = api_client.patch(
        f"/api/v1/demands/{demand_id}",
        json={"status": "PAUSED"},
        headers=headers,
    )
    assert pause_response.status_code == 200
    assert pause_response.json()["status"] == "PAUSED"

    allowed_delete = api_client.delete(f"/api/v1/demands/{demand_id}", headers=headers)
    assert allowed_delete.status_code == 204
    assert allowed_delete.content == b""
    assert db_session.scalar(select(Demand).where(Demand.id == UUID(demand_id))) is None
