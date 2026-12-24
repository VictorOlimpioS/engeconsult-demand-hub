import json
import uuid
from pathlib import Path

import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.ingestion import cli
from app.ingestion.loader import STATUS_SUCCESS, IngestionSummary
from app.ingestion.web_extractor import XLSX_ZIP_MAGIC, PortalConfig, WebExtractionError


def test_web_source_missing_portal_env_vars_returns_friendly_error(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(
        cli,
        "get_settings",
        lambda: Settings(
            database_url="postgresql+psycopg://u:p@localhost:5432/db",
            portal_base_url=None,
            portal_username=None,
            portal_password=None,
        ),
    )

    exit_code = cli.main(["--source", "web"])

    err = capsys.readouterr().err
    assert exit_code == cli.EXIT_USAGE
    assert "PORTAL_BASE_URL" in err
    assert "PORTAL_USERNAME" in err
    assert "PORTAL_PASSWORD" in err


def test_web_source_downloads_to_tempdir_and_ingests_with_source_web(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    fake_bytes = XLSX_ZIP_MAGIC + b"\x14\x00\x00\x00spreadsheet-data"
    captured_paths: list[Path] = []
    captured_source_names: list[str | None] = []
    captured_bytes: list[bytes] = []

    monkeypatch.setattr(
        cli,
        "get_settings",
        lambda: Settings(
            database_url="postgresql+psycopg://u:p@localhost:5432/db",
            portal_base_url="https://portal.example.test",
            portal_username="collector",
            portal_password=SecretStr("top-secret-password"),
        ),
    )

    def fake_download(config: PortalConfig) -> bytes:
        assert config.base_url == "https://portal.example.test"
        return fake_bytes

    def fake_run_ingestion(path: Path, *, source_name: str | None = None) -> IngestionSummary:
        assert path.is_file()
        captured_paths.append(path)
        captured_source_names.append(source_name)
        captured_bytes.append(path.read_bytes())
        return IngestionSummary(
            run_id=uuid.UUID("11111111-1111-1111-1111-111111111111"),
            source_name=source_name or path.name,
            file_hash="a" * 64,
            status=STATUS_SUCCESS,
            rows_read=30,
            rows_inserted=30,
            rows_updated=0,
            rows_unchanged=0,
            rows_rejected=0,
        )

    monkeypatch.setattr(cli, "download_portal_spreadsheet", fake_download)
    monkeypatch.setattr(cli, "_run_ingestion", fake_run_ingestion)

    exit_code = cli.main(["--source", "web"])

    assert exit_code == cli.EXIT_OK
    assert captured_source_names == ["web"]
    assert captured_bytes == [fake_bytes]
    # Temporary directory and downloaded file must be cleaned up automatically.
    assert not captured_paths[0].exists()
    assert not captured_paths[0].parent.exists()

    payload = json.loads(capsys.readouterr().out)
    assert payload["source_name"] == "web"
    assert payload["status"] == STATUS_SUCCESS
    assert payload["rows_inserted"] == 30


def test_web_source_extraction_error_returns_exit_failed(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(
        cli,
        "get_settings",
        lambda: Settings(
            database_url="postgresql+psycopg://u:p@localhost:5432/db",
            portal_base_url="https://portal.example.test",
            portal_username="collector",
            portal_password=SecretStr("top-secret-password"),
        ),
    )

    def failing_download(_config: PortalConfig) -> bytes:
        raise WebExtractionError("Portal rejeitou requisicao /login com HTTP 401 (sem retry).")

    monkeypatch.setattr(cli, "download_portal_spreadsheet", failing_download)

    exit_code = cli.main(["--source", "web"])

    err = capsys.readouterr().err
    assert exit_code == cli.EXIT_FAILED
    assert "HTTP 401" in err
    assert "top-secret-password" not in err


def test_file_source_requires_path(capsys: pytest.CaptureFixture[str]) -> None:
    assert cli.main(["--source", "file"]) == cli.EXIT_USAGE
    assert "--path" in capsys.readouterr().err


def test_missing_file_is_reported(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    missing = tmp_path / "inexistente.xlsx"

    assert cli.main(["--source", "file", "--path", str(missing)]) == cli.EXIT_USAGE
    assert "arquivo nao encontrado" in capsys.readouterr().err


def test_help_exits_successfully(capsys: pytest.CaptureFixture[str]) -> None:
    with pytest.raises(SystemExit) as exc_info:
        cli.main(["--help"])

    assert exc_info.value.code == 0
    assert "--source" in capsys.readouterr().out
