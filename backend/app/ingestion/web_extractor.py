"""Authenticated web extractor for the portal `.xlsx` spreadsheet.

Uses ``httpx.Client`` with explicit timeouts, active TLS verification, cookie-based
session login (``POST /login``), spreadsheet download (``GET /download``), exponential
backoff retries on transient failures only, and ZIP/XLSX signature validation.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass

import httpx
from pydantic import SecretStr

from app.core.config import Settings

logger = logging.getLogger(__name__)

XLSX_ZIP_MAGIC = b"PK\x03\x04"
_RETRYABLE_STATUS_CODES = frozenset({429})


class PortalConfigError(ValueError):
    """Raised when required PORTAL_* settings are missing or invalid for ``--source web``."""


class WebExtractionError(RuntimeError):
    """Controlled error raised when portal authentication, download, or validation fails."""


@dataclass(frozen=True, slots=True)
class PortalConfig:
    base_url: str
    username: str
    password: SecretStr
    timeout_seconds: float = 15.0
    max_retries: int = 3
    backoff_base_seconds: float = 1.0

    @classmethod
    def from_settings(cls, settings: Settings) -> PortalConfig:
        missing: list[str] = []
        base_url = (settings.portal_base_url or "").strip().rstrip("/")
        if not base_url:
            missing.append("PORTAL_BASE_URL")
        username = (settings.portal_username or "").strip()
        if not username:
            missing.append("PORTAL_USERNAME")
        password = settings.portal_password
        if password is None or not password.get_secret_value().strip():
            missing.append("PORTAL_PASSWORD")

        if missing:
            raise PortalConfigError(
                "Variaveis obrigatorias ausentes para --source web: " + ", ".join(missing)
            )
        if settings.portal_timeout_seconds <= 0:
            raise PortalConfigError("PORTAL_TIMEOUT_SECONDS deve ser maior que zero.")
        if settings.portal_max_retries < 0:
            raise PortalConfigError("PORTAL_MAX_RETRIES deve ser maior ou igual a zero.")
        if settings.portal_backoff_base_seconds < 0:
            raise PortalConfigError("PORTAL_BACKOFF_BASE_SECONDS deve ser maior ou igual a zero.")

        assert password is not None
        return cls(
            base_url=base_url,
            username=username,
            password=password,
            timeout_seconds=settings.portal_timeout_seconds,
            max_retries=settings.portal_max_retries,
            backoff_base_seconds=settings.portal_backoff_base_seconds,
        )


def _is_retryable_status(status_code: int) -> bool:
    return status_code in _RETRYABLE_STATUS_CODES or 500 <= status_code <= 599


def _request_with_retry(
    client: httpx.Client,
    method: str,
    endpoint: str,
    url: str,
    *,
    max_retries: int,
    backoff_base_seconds: float,
    sleep_fn: Callable[[float], None],
    data: dict[str, str] | None = None,
) -> httpx.Response:
    for attempt in range(1, max_retries + 2):
        try:
            response = client.request(method, url, data=data)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            error_kind = type(exc).__name__
            if attempt > max_retries:
                logger.error(
                    "Portal request %s %s failed after %d retries (%s)",
                    method,
                    endpoint,
                    max_retries,
                    error_kind,
                )
                raise WebExtractionError(
                    f"Falha transitoria ao acessar {endpoint} apos {max_retries} retries "
                    f"({error_kind})."
                ) from exc
            delay = backoff_base_seconds * (2 ** (attempt - 1))
            logger.warning(
                "Portal request %s %s transient error (%s); retrying in %.2fs (attempt %d/%d)",
                method,
                endpoint,
                error_kind,
                delay,
                attempt,
                max_retries,
            )
            sleep_fn(delay)
            continue

        status_code = response.status_code
        if 200 <= status_code < 300:
            return response

        if _is_retryable_status(status_code):
            if attempt > max_retries:
                logger.error(
                    "Portal request %s %s failed after %d retries (HTTP %d)",
                    method,
                    endpoint,
                    max_retries,
                    status_code,
                )
                raise WebExtractionError(
                    f"Falha transitoria ao acessar {endpoint} apos {max_retries} retries "
                    f"(HTTP {status_code})."
                )
            delay = backoff_base_seconds * (2 ** (attempt - 1))
            logger.warning(
                "Portal request %s %s returned HTTP %d; retrying in %.2fs (attempt %d/%d)",
                method,
                endpoint,
                status_code,
                delay,
                attempt,
                max_retries,
            )
            sleep_fn(delay)
            continue

        logger.error("Portal request %s %s rejected with HTTP %d", method, endpoint, status_code)
        raise WebExtractionError(
            f"Portal rejeitou requisicao {endpoint} com HTTP {status_code} (sem retry)."
        )

    raise WebExtractionError(f"Falha ao acessar {endpoint}.")  # pragma: no cover


def _validate_xlsx_bytes(content: bytes) -> None:
    if not content:
        raise WebExtractionError("Download do portal retornou arquivo vazio.")
    if not content.startswith(XLSX_ZIP_MAGIC):
        raise WebExtractionError(
            "Resposta de /download nao e um arquivo .xlsx valido "
            "(assinatura ZIP ausente; possivel pagina HTML de login ou erro)."
        )


def download_portal_spreadsheet(
    config: PortalConfig,
    *,
    sleep_fn: Callable[[float], None] = time.sleep,
    transport: httpx.BaseTransport | None = None,
) -> bytes:
    """Authenticate via ``POST /login`` and download the `.xlsx` bytes from ``GET /download``."""
    timeout = httpx.Timeout(
        connect=config.timeout_seconds,
        read=config.timeout_seconds,
        write=config.timeout_seconds,
        pool=config.timeout_seconds,
    )
    login_url = f"{config.base_url}/login"
    download_url = f"{config.base_url}/download"

    with httpx.Client(
        timeout=timeout,
        verify=True,
        follow_redirects=True,
        transport=transport,
    ) as client:
        logger.info("Authenticating with portal at /login")
        _request_with_retry(
            client,
            "POST",
            "/login",
            login_url,
            max_retries=config.max_retries,
            backoff_base_seconds=config.backoff_base_seconds,
            sleep_fn=sleep_fn,
            data={
                "username": config.username,
                "password": config.password.get_secret_value(),
            },
        )
        logger.info("Downloading spreadsheet from portal at /download")
        response = _request_with_retry(
            client,
            "GET",
            "/download",
            download_url,
            max_retries=config.max_retries,
            backoff_base_seconds=config.backoff_base_seconds,
            sleep_fn=sleep_fn,
        )
        content = response.content

    _validate_xlsx_bytes(content)
    logger.info("Portal spreadsheet downloaded successfully (%d bytes)", len(content))
    return content
