from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import uuid4

import jwt
import pytest
from alembic import command
from alembic.config import Config
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_roles
from app.core.config import Settings, get_settings
from app.core.database import get_db, get_engine
from app.core.security import create_access_token, hash_password
from app.models import User
from app.schemas.auth import LoginRequest, UserResponse
from app.services.auth import authenticate_user

TEST_JWT_SECRET = "integration-test-jwt-secret-key-at-least-32-bytes"


@pytest.fixture(scope="module", autouse=True)
def migrated_schema() -> None:
    command.upgrade(Config("alembic.ini"), "head")


@pytest.fixture
def db_session() -> Iterator[Session]:
    """Transactional PostgreSQL session rolled back after each test."""
    with get_engine().connect() as conn:
        transaction = conn.begin()
        session = Session(bind=conn, join_transaction_mode="create_savepoint")
        try:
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


def _create_user(
    db_session: Session,
    *,
    role: str = "viewer",
    password: str = "S3nha-Segura!",
    is_active: bool = True,
) -> User:
    user = User(
        username=f"test_{role}_{uuid4().hex[:10]}",
        password_hash=hash_password(password),
        role=role,
        is_active=is_active,
    )
    db_session.add(user)
    db_session.flush()
    db_session.refresh(user)
    return user


def _build_test_app(db_session: Session, settings: Settings) -> FastAPI:
    app = FastAPI()

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_settings] = lambda: settings

    @app.get("/me", response_model=UserResponse)
    def read_me(current_user: Annotated[User, Depends(get_current_user)]) -> User:
        return current_user

    @app.get("/admin-only")
    def admin_only(
        current_user: Annotated[User, Depends(require_roles("admin"))],
    ) -> dict[str, str]:
        return {"username": current_user.username, "role": current_user.role}

    return app


def test_login_request_preserves_password_whitespace() -> None:
    payload = LoginRequest(username="alice", password="  secret with spaces  ")

    assert payload.password == "  secret with spaces  "


def test_authenticate_user_accepts_valid_admin_and_viewer(db_session: Session) -> None:
    admin = _create_user(db_session, role="admin", password="admin-password-123")
    viewer = _create_user(db_session, role="viewer", password="viewer-password-456")

    authenticated_admin = authenticate_user(db_session, admin.username, "admin-password-123")
    authenticated_viewer = authenticate_user(db_session, viewer.username, "viewer-password-456")

    assert authenticated_admin is not None
    assert authenticated_admin.id == admin.id
    assert authenticated_admin.role == "admin"
    assert authenticated_viewer is not None
    assert authenticated_viewer.id == viewer.id
    assert authenticated_viewer.role == "viewer"


def test_authenticate_user_rejects_wrong_password_missing_user_and_inactive_user(
    db_session: Session,
) -> None:
    active_user = _create_user(db_session, role="viewer", password="correct-password")
    inactive_user = _create_user(
        db_session, role="admin", password="correct-password", is_active=False
    )

    assert authenticate_user(db_session, active_user.username, "wrong-password") is None
    assert authenticate_user(db_session, f"missing_{uuid4().hex}", "any-password") is None
    assert authenticate_user(db_session, inactive_user.username, "correct-password") is None


def test_user_response_omits_password_hash(db_session: Session) -> None:
    user = _create_user(db_session, role="admin")

    dumped = UserResponse.model_validate(user).model_dump()

    assert "password_hash" not in dumped
    assert set(dumped.keys()) == {"id", "username", "role", "is_active", "created_at"}
    assert dumped["id"] == user.id
    assert dumped["username"] == user.username
    assert dumped["role"] == "admin"
    assert dumped["is_active"] is True


def test_get_current_user_accepts_valid_bearer_token(
    db_session: Session, auth_settings: Settings
) -> None:
    user = _create_user(db_session, role="viewer")
    token, _ = create_access_token(user_id=user.id, role=user.role, settings=auth_settings)
    client = TestClient(_build_test_app(db_session, auth_settings))

    response = client.get("/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 200
    body = response.json()
    assert body["id"] == str(user.id)
    assert body["username"] == user.username
    assert body["role"] == "viewer"
    assert "password_hash" not in body


def test_get_current_user_rejects_missing_or_non_bearer_header(
    db_session: Session, auth_settings: Settings
) -> None:
    client = TestClient(_build_test_app(db_session, auth_settings))

    missing_response = client.get("/me")
    basic_response = client.get("/me", headers={"Authorization": "Basic dXNlcjpwYXNz"})

    assert missing_response.status_code == 401
    assert missing_response.headers["www-authenticate"] == "Bearer"
    assert basic_response.status_code == 401
    assert basic_response.headers["www-authenticate"] == "Bearer"


def test_get_current_user_rejects_invalid_expired_and_non_uuid_sub_tokens(
    db_session: Session, auth_settings: Settings
) -> None:
    client = TestClient(_build_test_app(db_session, auth_settings))
    now = datetime.now(UTC)

    expired_token = jwt.encode(
        {
            "sub": str(uuid4()),
            "role": "admin",
            "iat": now - timedelta(minutes=10),
            "exp": now - timedelta(seconds=1),
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )
    non_uuid_sub_token = jwt.encode(
        {
            "sub": "not-a-valid-uuid",
            "role": "admin",
            "iat": now,
            "exp": now + timedelta(minutes=10),
        },
        TEST_JWT_SECRET,
        algorithm="HS256",
    )

    for token in ("invalid.jwt.token", expired_token, non_uuid_sub_token):
        response = client.get("/me", headers={"Authorization": f"Bearer {token}"})
        assert response.status_code == 401
        assert response.headers["www-authenticate"] == "Bearer"


def test_get_current_user_rejects_deactivated_or_deleted_user_after_token_issue(
    db_session: Session, auth_settings: Settings
) -> None:
    deactivated = _create_user(db_session, role="admin")
    deleted = _create_user(db_session, role="viewer")
    deactivated_token, _ = create_access_token(
        user_id=deactivated.id, role=deactivated.role, settings=auth_settings
    )
    deleted_token, _ = create_access_token(
        user_id=deleted.id, role=deleted.role, settings=auth_settings
    )

    deactivated.is_active = False
    db_session.delete(deleted)
    db_session.flush()

    client = TestClient(_build_test_app(db_session, auth_settings))

    deactivated_response = client.get(
        "/me", headers={"Authorization": f"Bearer {deactivated_token}"}
    )
    deleted_response = client.get("/me", headers={"Authorization": f"Bearer {deleted_token}"})

    assert deactivated_response.status_code == 401
    assert deleted_response.status_code == 401


def test_get_current_user_does_not_mask_missing_server_jwt_secret_as_401(
    db_session: Session, auth_settings: Settings
) -> None:
    user = _create_user(db_session, role="admin")
    token, _ = create_access_token(user_id=user.id, role=user.role, settings=auth_settings)
    misconfigured_settings = Settings(
        database_url=get_settings().database_url,
        jwt_secret_key=None,
    )
    client = TestClient(
        _build_test_app(db_session, misconfigured_settings),
        raise_server_exceptions=False,
    )

    response = client.get("/me", headers={"Authorization": f"Bearer {token}"})

    assert response.status_code == 500


def test_require_roles_enforces_database_role_and_rejects_empty_roles(
    db_session: Session, auth_settings: Settings
) -> None:
    with pytest.raises(ValueError, match="require_roles"):
        require_roles()

    admin = _create_user(db_session, role="admin")
    viewer = _create_user(db_session, role="viewer")
    admin_token, _ = create_access_token(user_id=admin.id, role="admin", settings=auth_settings)
    viewer_token, _ = create_access_token(user_id=viewer.id, role="viewer", settings=auth_settings)
    client = TestClient(_build_test_app(db_session, auth_settings))

    assert client.get("/admin-only").status_code == 401
    assert (
        client.get("/admin-only", headers={"Authorization": f"Bearer {viewer_token}"}).status_code
        == 403
    )

    allowed = client.get("/admin-only", headers={"Authorization": f"Bearer {admin_token}"})
    assert allowed.status_code == 200
    assert allowed.json() == {"username": admin.username, "role": "admin"}

    # Demoting the user in PostgreSQL must revoke admin access even with an active JWT.
    admin.role = "viewer"
    db_session.flush()

    demoted = client.get("/admin-only", headers={"Authorization": f"Bearer {admin_token}"})
    assert demoted.status_code == 403
