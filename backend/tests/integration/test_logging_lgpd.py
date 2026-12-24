import asyncio
import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db, get_engine
from app.core.logging import (
    HTTP_LOGGER_NAME,
    REDACTED_VALUE,
    JsonLogFormatter,
    configure_logging,
    redact_sensitive_data,
)
from app.core.security import create_access_token, hash_password
from app.db.seed import CANONICAL_AREAS
from app.main import app as main_app
from app.main import sanitize_request_id
from app.models import Area, User

TEST_JWT_SECRET = "integration-test-logging-jwt-secret-key-at-least-32b"
SENTINEL_PASSWORD = "S3nha-Sentinela-Log-LGPD-987654!"
SENTINEL_COOKIE = "sessionid=cookie-sentinela-nunca-logar-999"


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


def _create_user(db_session: Session, *, role: str, password: str = SENTINEL_PASSWORD) -> User:
    user = User(
        username=f"lgpd_{role}_{uuid4().hex[:10]}",
        password_hash=hash_password(password),
        role=role,
        is_active=True,
    )
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user


def _format_http_records(records: list[logging.LogRecord]) -> list[tuple[str, dict[str, Any]]]:
    formatter = JsonLogFormatter()
    formatted: list[tuple[str, dict[str, Any]]] = []
    for record in records:
        if record.name != HTTP_LOGGER_NAME:
            continue
        raw_line = formatter.format(record)
        assert "\n" not in raw_line
        parsed = json.loads(raw_line)
        formatted.append((raw_line, parsed))
    return formatted


def _assert_utc_iso_timestamp(value: object) -> None:
    assert isinstance(value, str)
    parsed = datetime.fromisoformat(value)
    assert parsed.tzinfo is not None
    assert parsed.utcoffset() == UTC.utcoffset(parsed)


def _call_asgi_health_with_raw_request_id(raw_header_value: bytes) -> tuple[int, dict[str, str]]:
    """Invoke the ASGI app directly so raw headers containing CRLF hit the middleware."""
    captured_status = 0
    captured_headers: dict[str, str] = {}

    async def _run() -> None:
        nonlocal captured_status
        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "GET",
            "scheme": "http",
            "path": "/health",
            "raw_path": b"/health",
            "query_string": b"",
            "headers": [(b"x-request-id", raw_header_value)],
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }

        async def receive() -> dict[str, Any]:
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(message: dict[str, Any]) -> None:
            nonlocal captured_status
            if message["type"] == "http.response.start":
                captured_status = int(message["status"])
                for name, value in message.get("headers", ()):
                    captured_headers[name.decode("latin-1").lower()] = value.decode("latin-1")

        await main_app(scope, receive, send)

    asyncio.run(_run())
    return captured_status, captured_headers


def test_redact_sensitive_data_masks_nested_structures_case_insensitively() -> None:
    original: dict[str, Any] = {
        "safe_field": "visible-value",
        "Authorization": "Bearer secret-jwt-token",
        "PASSWORD": "plain-password",
        "nested": {
            "Password_Hash": "$argon2id$v=19$hash",
            "token": "raw-token",
            "Access_Token": "raw-access-token",
            "SECRET": "top-secret",
            "JWT_SECRET_KEY": "jwt-key",
            "Cookie": SENTINEL_COOKIE,
            "Set-Cookie": "sid=abc; HttpOnly",
            "X-API-Key": "api-key-123",
            "kept": 42,
        },
        "items": [
            {"token": "list-token", "label": "ok"},
            ({"authorization": "Bearer nested-tuple", "count": 1},),
        ],
    }

    redacted = redact_sensitive_data(original)

    # Input dict must not be mutated.
    assert original["Authorization"] == "Bearer secret-jwt-token"
    assert original["nested"]["Password_Hash"] == "$argon2id$v=19$hash"

    assert redacted["safe_field"] == "visible-value"
    assert redacted["Authorization"] == REDACTED_VALUE
    assert redacted["PASSWORD"] == REDACTED_VALUE
    assert redacted["nested"] == {
        "Password_Hash": REDACTED_VALUE,
        "token": REDACTED_VALUE,
        "Access_Token": REDACTED_VALUE,
        "SECRET": REDACTED_VALUE,
        "JWT_SECRET_KEY": REDACTED_VALUE,
        "Cookie": REDACTED_VALUE,
        "Set-Cookie": REDACTED_VALUE,
        "X-API-Key": REDACTED_VALUE,
        "kept": 42,
    }
    assert redacted["items"][0] == {"token": REDACTED_VALUE, "label": "ok"}
    assert redacted["items"][1] == ({"authorization": REDACTED_VALUE, "count": 1},)


def test_configure_logging_is_idempotent_and_formatter_redacts_extra_secrets() -> None:
    root_logger = logging.getLogger()
    before_count = sum(
        isinstance(handler.formatter, JsonLogFormatter) for handler in root_logger.handlers
    )

    configure_logging()
    configure_logging()

    after_count = sum(
        isinstance(handler.formatter, JsonLogFormatter) for handler in root_logger.handlers
    )
    assert after_count == max(before_count, 1)

    record = logging.LogRecord(
        name=HTTP_LOGGER_NAME,
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg="custom_event",
        args=(),
        exc_info=None,
    )
    record.event = "custom_event"
    record.authorization = "Bearer should-not-leak"
    record.details = {"password": SENTINEL_PASSWORD, "ok": True}

    formatted = JsonLogFormatter().format(record)
    assert "\n" not in formatted
    assert SENTINEL_PASSWORD not in formatted
    assert "should-not-leak" not in formatted

    parsed = json.loads(formatted)
    assert parsed["event"] == "custom_event"
    assert parsed["authorization"] == REDACTED_VALUE
    assert parsed["details"] == {"password": REDACTED_VALUE, "ok": True}


def test_x_request_id_sanitization_and_propagation_four_scenarios(
    api_client: TestClient,
    caplog: pytest.LogCaptureFixture,
) -> None:
    # 1. Valid X-Request-ID is propagated verbatim to response header and JSON log.
    valid_id = "req-client_01:abc.99"
    with caplog.at_level(logging.INFO, logger=HTTP_LOGGER_NAME):
        caplog.clear()
        response_valid = api_client.get("/health", headers={"X-Request-ID": valid_id})
    assert response_valid.status_code == 200
    assert response_valid.headers["x-request-id"] == valid_id
    valid_logs = _format_http_records(caplog.records)
    assert len(valid_logs) == 1
    assert valid_logs[0][1]["request_id"] == valid_id

    # 2. Blank string falls back to a generated UUID v4 in header and log.
    with caplog.at_level(logging.INFO, logger=HTTP_LOGGER_NAME):
        caplog.clear()
        response_blank = api_client.get("/health", headers={"X-Request-ID": "   "})
    assert response_blank.status_code == 200
    blank_id = response_blank.headers["x-request-id"]
    assert UUID(blank_id).version == 4
    blank_logs = _format_http_records(caplog.records)
    assert len(blank_logs) == 1
    assert blank_logs[0][1]["request_id"] == blank_id

    # 3. Forbidden characters ("bad/id with spaces\r\n") fall back to UUID v4.
    forbidden_raw = "bad/id with spaces\r\n"
    assert UUID(sanitize_request_id(forbidden_raw)).version == 4
    with caplog.at_level(logging.INFO, logger=HTTP_LOGGER_NAME):
        caplog.clear()
        status_code, raw_headers = _call_asgi_health_with_raw_request_id(
            forbidden_raw.encode("latin-1")
        )
    assert status_code == 200
    forbidden_id = raw_headers["x-request-id"]
    assert UUID(forbidden_id).version == 4
    assert forbidden_id != forbidden_raw
    forbidden_logs = _format_http_records(caplog.records)
    assert len(forbidden_logs) == 1
    assert forbidden_logs[0][1]["request_id"] == forbidden_id

    # 4. Length > 128 characters falls back to UUID v4 in header and log.
    too_long_id = "a" * 129
    with caplog.at_level(logging.INFO, logger=HTTP_LOGGER_NAME):
        caplog.clear()
        response_long = api_client.get("/health", headers={"X-Request-ID": too_long_id})
    assert response_long.status_code == 200
    long_id = response_long.headers["x-request-id"]
    assert UUID(long_id).version == 4
    assert long_id != too_long_id
    long_logs = _format_http_records(caplog.records)
    assert len(long_logs) == 1
    assert long_logs[0][1]["request_id"] == long_id


def test_http_json_logs_cover_login_demands_and_insights_without_leaking_secrets(
    api_client: TestClient,
    db_session: Session,
    caplog: pytest.LogCaptureFixture,
) -> None:
    admin = _create_user(db_session, role="admin", password=SENTINEL_PASSWORD)
    query_secret = "query-secret-never-log-777"

    with caplog.at_level(logging.INFO, logger=HTTP_LOGGER_NAME):
        caplog.clear()

        login_response = api_client.post(
            "/api/v1/auth/login",
            json={"username": admin.username, "password": SENTINEL_PASSWORD},
            headers={"Cookie": SENTINEL_COOKIE, "X-Request-ID": "req-login-01"},
        )
        assert login_response.status_code == 200
        access_token = login_response.json()["access_token"]
        auth_header = f"Bearer {access_token}"

        demands_response = api_client.get(
            f"/api/v1/demands?search={query_secret}",
            headers={
                "Authorization": auth_header,
                "Cookie": SENTINEL_COOKIE,
                "X-Request-ID": "req-demands-02",
            },
        )
        assert demands_response.status_code == 200
        assert demands_response.headers["x-request-id"] == "req-demands-02"

        insights_response = api_client.get(
            "/api/v1/insights/priority",
            headers={
                "Authorization": auth_header,
                "Cookie": SENTINEL_COOKIE,
                "X-Request-ID": "req-insights-03",
            },
        )
        assert insights_response.status_code == 200
        assert insights_response.headers["x-request-id"] == "req-insights-03"

    formatted_logs = _format_http_records(caplog.records)
    assert len(formatted_logs) == 3

    expected_requests = [
        ("req-login-01", "POST", "/api/v1/auth/login", 200, None, None),
        ("req-demands-02", "GET", "/api/v1/demands", 200, str(admin.id), "admin"),
        ("req-insights-03", "GET", "/api/v1/insights/priority", 200, str(admin.id), "admin"),
    ]

    forbidden_everywhere = (
        SENTINEL_PASSWORD,
        access_token,
        auth_header,
        SENTINEL_COOKIE,
        admin.username,
        "Authorization",
        "Cookie",
    )
    forbidden_in_app_logs = (*forbidden_everywhere, query_secret)

    for (raw_line, payload), expected in zip(formatted_logs, expected_requests, strict=True):
        req_id, method, path, status_code, user_id, user_role = expected
        _assert_utc_iso_timestamp(payload["timestamp"])
        assert payload["level"] == "INFO"
        assert payload["event"] == "http_request"
        assert payload["request_id"] == req_id
        assert payload["method"] == method
        assert payload["path"] == path
        assert payload["status_code"] == status_code
        assert isinstance(payload["duration_ms"], (int, float))
        assert payload["duration_ms"] >= 0
        assert payload["user_id"] == user_id
        assert payload["user_role"] == user_role

        for forbidden in forbidden_in_app_logs:
            assert forbidden not in raw_line

    # Every non-httpx-client record emitted by the server must omit query strings and secrets.
    formatter = JsonLogFormatter()
    server_records = [
        record for record in caplog.records if not record.name.startswith("httpx")
    ]
    assert len(server_records) >= 3
    for record in server_records:
        serialized = formatter.format(record)
        for forbidden in forbidden_in_app_logs:
            assert forbidden not in serialized
            assert forbidden not in record.getMessage()

    for forbidden in forbidden_everywhere:
        assert forbidden not in caplog.text


def test_global_500_handler_returns_safe_contract_without_leaking_internals(
    db_session: Session,
    auth_settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    viewer = _create_user(db_session, role="viewer", password=SENTINEL_PASSWORD)
    token, _ = create_access_token(user_id=viewer.id, role=viewer.role, settings=auth_settings)
    internal_sql_secret = "SELECT password_hash FROM public.users WHERE secret='LEAK_500_SENTINEL'"

    def _explode(*_args: object, **_kwargs: object) -> object:
        raise RuntimeError(internal_sql_secret)

    monkeypatch.setattr("app.api.routes.demands.list_demands", _explode)

    def _override_get_db() -> Iterator[Session]:
        yield db_session

    previous_overrides = dict(main_app.dependency_overrides)
    main_app.dependency_overrides[get_db] = _override_get_db
    main_app.dependency_overrides[get_settings] = lambda: auth_settings

    try:
        with (
            caplog.at_level(logging.INFO, logger=HTTP_LOGGER_NAME),
            TestClient(main_app, raise_server_exceptions=False) as client,
        ):
            caplog.clear()
            response = client.get(
                "/api/v1/demands",
                headers={
                    "Authorization": f"Bearer {token}",
                    "X-Request-ID": "req-boom-500",
                },
            )
    finally:
        main_app.dependency_overrides.clear()
        main_app.dependency_overrides.update(previous_overrides)

    assert response.status_code == 500
    assert response.headers["x-request-id"] == "req-boom-500"
    assert response.json() == {
        "code": "INTERNAL_SERVER_ERROR",
        "message": "Erro interno no servidor.",
        "details": None,
        "request_id": "req-boom-500",
    }

    leaked_markers = (
        internal_sql_secret,
        "LEAK_500_SENTINEL",
        "password_hash",
        "Traceback",
        "RuntimeError",
    )
    for leaked in leaked_markers:
        assert leaked not in response.text

    formatted_logs = _format_http_records(caplog.records)
    events = {payload["event"]: (raw_line, payload) for raw_line, payload in formatted_logs}
    assert set(events.keys()) == {"http_request", "unhandled_exception"}

    http_raw, http_payload = events["http_request"]
    assert http_payload["request_id"] == "req-boom-500"
    assert http_payload["method"] == "GET"
    assert http_payload["path"] == "/api/v1/demands"
    assert http_payload["status_code"] == 500
    assert http_payload["user_id"] == str(viewer.id)
    assert http_payload["user_role"] == "viewer"

    err_raw, err_payload = events["unhandled_exception"]
    assert err_payload["level"] == "ERROR"
    assert err_payload["request_id"] == "req-boom-500"
    assert err_payload["method"] == "GET"
    assert err_payload["path"] == "/api/v1/demands"
    assert err_payload["exception_type"] == "RuntimeError"
    assert err_payload["user_id"] == str(viewer.id)
    assert err_payload["user_role"] == "viewer"

    for raw_line in (http_raw, err_raw, caplog.text):
        assert internal_sql_secret not in raw_line
        assert "LEAK_500_SENTINEL" not in raw_line
        assert token not in raw_line
        assert viewer.username not in raw_line
