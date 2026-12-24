"""Shared fixtures: in-memory `.xlsx` builders (spreadsheets are never committed)."""

from collections.abc import Callable, Mapping, Sequence
from io import BytesIO
from pathlib import Path

import pytest
from openpyxl import Workbook

PROJECT_HEADERS: tuple[str, ...] = (
    "ITEM",
    "PROJETO",
    "OBJETIVO",
    "ÁREA",
    "SOLICITANTE",
    "RESPONSÁVEL",
    "STATUS",
    "IMPACTO",
    "URGÊNCIA",
    "ESFORÇO",
    "PRIORIDADE",
    "EXIGE DEDICAÇÃO EXCLUSIVA?",
    "PRAZO ESTIMADO",
    "DATA: INÍCIO",
    "DATA: FIM",
    "PROGRESSO %",
    "OBSERVAÇÃO",
)

type SheetRow = Mapping[str, object]


def build_workbook_bytes(
    rows: Sequence[SheetRow],
    headers: Sequence[str] = PROJECT_HEADERS,
    sheet_name: str = "Projetos",
    leading_rows: Sequence[Sequence[object]] = (),
    number_formats: Mapping[str, str] | None = None,
) -> bytes:
    """Build an `.xlsx` in memory; each row maps header -> cell value."""
    workbook = Workbook()
    sheet = workbook.active
    assert sheet is not None
    sheet.title = sheet_name
    for leading in leading_rows:
        sheet.append(list(leading))
    sheet.append(list(headers))
    for row in rows:
        sheet.append([row.get(header) for header in headers])
        if number_formats:
            for header, number_format in number_formats.items():
                column = headers.index(header) + 1
                sheet.cell(row=sheet.max_row, column=column).number_format = number_format
    buffer = BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@pytest.fixture
def project_headers() -> tuple[str, ...]:
    return PROJECT_HEADERS


@pytest.fixture
def make_workbook() -> Callable[..., bytes]:
    return build_workbook_bytes


@pytest.fixture
def write_workbook(tmp_path: Path) -> Callable[..., Path]:
    def _write(rows: Sequence[SheetRow], name: str = "projetos.xlsx", **kwargs: object) -> Path:
        path = tmp_path / name
        path.write_bytes(build_workbook_bytes(rows, **kwargs))  # type: ignore[arg-type]
        return path

    return _write
