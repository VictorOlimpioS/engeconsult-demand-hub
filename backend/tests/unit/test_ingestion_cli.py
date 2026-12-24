from pathlib import Path

import pytest

from app.ingestion import cli


def test_web_source_is_not_implemented_yet(capsys: pytest.CaptureFixture[str]) -> None:
    exit_code = cli.main(["--source", "web"])

    assert exit_code == cli.EXIT_NOT_IMPLEMENTED
    assert exit_code != 0
    assert "US-06" in capsys.readouterr().err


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
