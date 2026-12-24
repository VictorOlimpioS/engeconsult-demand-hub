from __future__ import annotations

import logging
from urllib.parse import parse_qs

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.ingestion.web_extractor import (
    XLSX_ZIP_MAGIC,
    PortalConfig,
    PortalConfigError,
    WebExtractionError,
    download_portal_spreadsheet,
)

FAKE_XLSX_BYTES = XLSX_ZIP_MAGIC + b"\x14\x00\x00\x00fake-xlsx-payload"
TEST_PASSWORD = "super-secret-portal-password-9876"
TEST_COOKIE = "sessionid=secret-session-cookie-xyz123"
TEST_TOKEN = "Bearer secret-auth-token-abc456"


def _make_config(
    *,
    max_retries: int = 3,
    backoff_base_seconds: float = 1.0,
    timeout_seconds: float = 10.0,
) -> PortalConfig:
    return PortalConfig(
        base_url="https://portal.example.test",
        username="collector@example.test",
        password=SecretStr(TEST_PASSWORD),
        timeout_seconds=timeout_seconds,
        max_retries=max_retries,
        backoff_base_seconds=backoff_base_seconds,
    )


def test_succeeds_after_transient_503_and_timeout_with_exponential_backoff() -> None:
    download_attempts = 0
    observed_login_content_type = ""
    observed_login_form: dict[str, list[str]] = {}
    observed_download_cookies: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal download_attempts, observed_login_content_type, observed_login_form
        if request.url.path == "/login":
            assert request.method == "POST"
            observed_login_content_type = request.headers.get("content-type", "")
            observed_login_form = parse_qs(request.content.decode("utf-8"))
            return httpx.Response(
                200,
                headers={"Set-Cookie": f"{TEST_COOKIE}; Path=/; HttpOnly"},
                text="ok",
            )
        if request.url.path == "/download":
            assert request.method == "GET"
            observed_download_cookies.append(request.headers.get("cookie", ""))
            download_attempts += 1
            if download_attempts == 1:
                return httpx.Response(503, text="Service Unavailable")
            if download_attempts == 2:
                raise httpx.ReadTimeout("timed out", request=request)
            return httpx.Response(
                200,
                headers={
                    "Content-Type": (
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    )
                },
                content=FAKE_XLSX_BYTES,
            )
        raise AssertionError(f"Unexpected path: {request.url.path}")

    recorded_sleeps: list[float] = []
    content = download_portal_spreadsheet(
        _make_config(max_retries=3, backoff_base_seconds=1.0),
        sleep_fn=recorded_sleeps.append,
        transport=httpx.MockTransport(handler),
    )

    assert content == FAKE_XLSX_BYTES
    assert "application/x-www-form-urlencoded" in observed_login_content_type
    assert observed_login_form == {
        "username": ["collector@example.test"],
        "password": [TEST_PASSWORD],
    }
    assert download_attempts == 3
    assert all("sessionid=secret-session-cookie-xyz123" in c for c in observed_download_cookies)
    assert recorded_sleeps == [1.0, 2.0]


def test_exhausted_retries_raises_controlled_error() -> None:
    download_attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal download_attempts
        if request.url.path == "/login":
            return httpx.Response(200, text="ok")
        if request.url.path == "/download":
            download_attempts += 1
            return httpx.Response(503, text="temporarily down")
        raise AssertionError(f"Unexpected path: {request.url.path}")

    recorded_sleeps: list[float] = []
    with pytest.raises(WebExtractionError, match="HTTP 503"):
        download_portal_spreadsheet(
            _make_config(max_retries=3, backoff_base_seconds=0.5),
            sleep_fn=recorded_sleeps.append,
            transport=httpx.MockTransport(handler),
        )

    assert download_attempts == 4
    assert recorded_sleeps == [0.5, 1.0, 2.0]


@pytest.mark.parametrize("status_code", [401, 403])
def test_client_auth_errors_fail_fast_without_retry(status_code: int) -> None:
    login_attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal login_attempts
        login_attempts += 1
        return httpx.Response(status_code, text="Unauthorized")

    recorded_sleeps: list[float] = []
    with pytest.raises(WebExtractionError, match=f"HTTP {status_code}"):
        download_portal_spreadsheet(
            _make_config(max_retries=3, backoff_base_seconds=1.0),
            sleep_fn=recorded_sleeps.append,
            transport=httpx.MockTransport(handler),
        )

    assert login_attempts == 1
    assert recorded_sleeps == []


def test_rejects_html_disguised_as_200_on_download() -> None:
    download_attempts = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal download_attempts
        if request.url.path == "/login":
            return httpx.Response(200, text="ok")
        if request.url.path == "/download":
            download_attempts += 1
            return httpx.Response(
                200,
                headers={"Content-Type": "text/html; charset=utf-8"},
                text="<html><body><h1>Login</h1></body></html>",
            )
        raise AssertionError(f"Unexpected path: {request.url.path}")

    recorded_sleeps: list[float] = []
    with pytest.raises(WebExtractionError, match="assinatura ZIP ausente"):
        download_portal_spreadsheet(
            _make_config(max_retries=3, backoff_base_seconds=1.0),
            sleep_fn=recorded_sleeps.append,
            transport=httpx.MockTransport(handler),
        )

    assert download_attempts == 1
    assert recorded_sleeps == []


def test_logs_and_errors_never_leak_password_cookie_or_token(
    caplog: pytest.LogCaptureFixture,
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/login":
            return httpx.Response(
                200,
                headers={
                    "Set-Cookie": f"{TEST_COOKIE}; Path=/; HttpOnly",
                    "Authorization": TEST_TOKEN,
                },
                text="ok",
            )
        if request.url.path == "/download":
            return httpx.Response(
                403,
                headers={
                    "Set-Cookie": f"{TEST_COOKIE}; Path=/",
                    "Authorization": TEST_TOKEN,
                },
                text=f"denied {TEST_PASSWORD} {TEST_TOKEN}",
            )
        raise AssertionError(f"Unexpected path: {request.url.path}")

    with caplog.at_level(logging.DEBUG):
        with pytest.raises(WebExtractionError) as exc_info:
            download_portal_spreadsheet(
                _make_config(max_retries=2, backoff_base_seconds=0.1),
                sleep_fn=lambda _: None,
                transport=httpx.MockTransport(handler),
            )

    combined_output = caplog.text + "\n" + str(exc_info.value)
    assert TEST_PASSWORD not in combined_output
    assert "secret-session-cookie-xyz123" not in combined_output
    assert "secret-auth-token-abc456" not in combined_output
    assert "Set-Cookie" not in combined_output
    assert "Authorization" not in combined_output


def test_portal_config_validates_required_env_settings() -> None:
    settings = Settings(
        database_url="postgresql+psycopg://u:p@localhost:5432/db",
        portal_base_url=None,
        portal_username=None,
        portal_password=None,
    )

    with pytest.raises(PortalConfigError) as exc_info:
        PortalConfig.from_settings(settings)

    message = str(exc_info.value)
    assert "PORTAL_BASE_URL" in message
    assert "PORTAL_USERNAME" in message
    assert "PORTAL_PASSWORD" in message
