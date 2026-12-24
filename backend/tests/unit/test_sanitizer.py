import json
import logging
from collections.abc import Callable
from datetime import date, datetime
from decimal import Decimal
from io import BytesIO
from typing import Any

import pytest

from app.domain.priority import calculate_priority_score
from app.ingestion import sanitizer
from app.ingestion.sanitizer import (
    FieldValidationError,
    RawRow,
    RowValidationError,
    SpreadsheetFormatError,
)

BASE_VALUES: dict[str, Any] = {
    "external_item_code": 4,
    "project_name": "  Portal   do Cliente ",
    "objective": "Modernizar o atendimento",
    "area_code": "ti",
    "requester_name": "Pessoa Ficticia A",
    "owner_name": " Pessoa  Ficticia B ",
    "status": "Em andamento",
    "impact": "Alto",
    "urgency": "MÉDIO",
    "effort": "Médio",
    "priority": 0,
    "requires_exclusive_dedication": "Sim",
    "estimated_days": "10 dias",
    "start_date": "10/03/2025",
    "end_date": "SEM DATA FINAL CADASTRADA",
    "progress_pct": "66,7",
    "observation": "   ",
}


def make_row(row_number: int = 2, **overrides: Any) -> RawRow:
    values = {**BASE_VALUES, **overrides}
    payload = {key: sanitizer._to_json_scalar(value) for key, value in values.items()}
    return RawRow(row_number=row_number, values=values, raw_payload=payload)


# --------------------------------------------------------------------------- priority score


@pytest.mark.parametrize(
    ("impact", "urgency", "effort", "expected"),
    [
        ("CRITICAL", "CRITICAL", "LOW", Decimal("100.00")),
        ("LOW", "LOW", "VERY_HIGH", Decimal("25.00")),
        ("HIGH", "MEDIUM", "MEDIUM", Decimal("65.00")),
        ("MEDIUM", "HIGH", "HIGH", Decimal("60.00")),
        ("LOW", "MEDIUM", "LOW", Decimal("46.25")),
        ("HIGH", "LOW", "VERY_HIGH", Decimal("47.50")),
    ],
)
def test_calculate_priority_score(
    impact: str, urgency: str, effort: str, expected: Decimal
) -> None:
    score = calculate_priority_score(impact, urgency, effort)

    assert score == expected
    assert score.as_tuple().exponent == -2


@pytest.mark.parametrize(
    ("impact", "urgency", "effort"),
    [("EXTREME", "LOW", "LOW"), ("LOW", "VERY_HIGH", "LOW"), ("LOW", "LOW", "CRITICAL")],
)
def test_calculate_priority_score_rejects_unknown_levels(
    impact: str, urgency: str, effort: str
) -> None:
    with pytest.raises(ValueError):
        calculate_priority_score(impact, urgency, effort)


# --------------------------------------------------------------------------- rule 1


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("Alto", "HIGH"), (" crítico ", "CRITICAL"), ("BAIXA", "LOW"), ("Média", "MEDIUM")],
)
def test_rule1_impact_is_normalized(raw: str, expected: str) -> None:
    assert sanitizer.parse_impact(raw) == expected


@pytest.mark.parametrize("raw", ["MÉDIO", "Médio", "medio", "MÉDIA", "media"])
def test_rule1_urgency_accepts_gender_and_accent_variants(raw: str) -> None:
    assert sanitizer.parse_urgency(raw) == "MEDIUM"


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("Muito Alto", "VERY_HIGH"), ("muito alta", "VERY_HIGH"), ("baixo", "LOW"), ("ALTO", "HIGH")],
)
def test_rule1_effort_is_normalized(raw: str, expected: str) -> None:
    assert sanitizer.parse_effort(raw) == expected


@pytest.mark.parametrize(
    ("parser", "raw"),
    [
        (sanitizer.parse_impact, "Altissimo"),
        (sanitizer.parse_urgency, None),
        (sanitizer.parse_effort, "Crítico"),
        (sanitizer.parse_impact, 3),
    ],
)
def test_rule1_rejects_unknown_levels(parser: Callable[[object], str], raw: object) -> None:
    with pytest.raises(FieldValidationError):
        parser(raw)


# --------------------------------------------------------------------------- rule 2


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("sim", True),
        ("Sim", True),
        ("SIm", True),
        ("SIM", True),
        ("Nao", False),
        ("nao", False),
        ("Não", False),
        ("não", False),
        ("NÃO", False),
        (True, True),
        (False, False),
    ],
)
def test_rule2_exclusive_dedication_spellings(raw: object, expected: bool) -> None:
    assert sanitizer.parse_exclusive_dedication(raw) is expected


@pytest.mark.parametrize("raw", ["talvez", "", None, 2])
def test_rule2_rejects_unknown_dedication(raw: object) -> None:
    with pytest.raises(FieldValidationError):
        sanitizer.parse_exclusive_dedication(raw)


# --------------------------------------------------------------------------- rule 3


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("TI", "TI"),
        ("ti", "TI"),
        ("T.I", "TI"),
        ("t.i.c", "TI"),
        ("Segurança", "SEGURANCA"),
        ("SEGURANÇA", "SEGURANCA"),
        ("segurança", "SEGURANCA"),
        ("Banco de Dados", "BANCO_DE_DADOS"),
        ("BANCO DE DADOS", "BANCO_DE_DADOS"),
        ("banco de dados", "BANCO_DE_DADOS"),
        ("Desenvolvimento", "DESENVOLVIMENTO"),
        ("desenvolvimento", "DESENVOLVIMENTO"),
        ("Infraestrutura", "INFRAESTRUTURA"),
    ],
)
def test_rule3_area_spellings_are_unified(raw: str, expected: str) -> None:
    assert sanitizer.parse_area_code(raw) == expected


@pytest.mark.parametrize("raw", ["Financeiro", "", None])
def test_rule3_rejects_unknown_area(raw: object) -> None:
    with pytest.raises(FieldValidationError):
        sanitizer.parse_area_code(raw)


# --------------------------------------------------------------------------- rule 4


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("10 dias", 10), ("1 dia", 1), (" 30 DIAS ", 30), ("5", 5), (15, 15), (7.0, 7)],
)
def test_rule4_estimated_days_extracts_positive_integer(raw: object, expected: int) -> None:
    assert sanitizer.parse_estimated_days(raw) == expected


@pytest.mark.parametrize("raw", ["0 dias", 0, -3, "-5 dias", "dez dias", 2.5, None, True])
def test_rule4_rejects_invalid_or_non_positive_days(raw: object) -> None:
    with pytest.raises(FieldValidationError):
        sanitizer.parse_estimated_days(raw)


# --------------------------------------------------------------------------- rule 5


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("66,7", Decimal("66.70")),
        ("96%", Decimal("96.00")),
        ("7 %", Decimal("7.00")),
        ("12,345", Decimal("12.35")),
        (33, Decimal("33.00")),
        (0.5, Decimal("0.50")),
        (Decimal("100"), Decimal("100.00")),
        ("0%", Decimal("0.00")),
    ],
)
def test_rule5_progress_is_normalized(raw: object, expected: Decimal) -> None:
    result = sanitizer.parse_progress_pct(raw)

    assert result == expected
    assert result.as_tuple().exponent == -2


@pytest.mark.parametrize("raw", ["101%", "-1", "abc", None, "", True, "NaN"])
def test_rule5_rejects_invalid_progress(raw: object) -> None:
    with pytest.raises(FieldValidationError):
        sanitizer.parse_progress_pct(raw)


def test_rule5_percent_formatted_cell_is_scaled(make_workbook: Callable[..., bytes]) -> None:
    content = make_workbook(
        [_sheet_row(4, **{"PROGRESSO %": 0.667})], number_formats={"PROGRESSO %": "0.0%"}
    )

    result = sanitizer.sanitize_workbook(BytesIO(content))

    assert result.valid[0].progress_pct == Decimal("66.70")


# --------------------------------------------------------------------------- rule 6


@pytest.mark.parametrize(
    "raw",
    [datetime(2025, 3, 10, 0, 0), date(2025, 3, 10), "10/03/2025", "2025-03-10",
     "2025-03-10 00:00:00"],
)
def test_rule6_start_date_formats(raw: object) -> None:
    assert sanitizer.parse_start_date(raw) == date(2025, 3, 10)


@pytest.mark.parametrize("raw", [None, "", "31/02/2025", "ontem", 45000])
def test_rule6_invalid_or_missing_start_date_is_rejected(raw: object) -> None:
    with pytest.raises(FieldValidationError):
        sanitizer.parse_start_date(raw)


@pytest.mark.parametrize(
    "raw", ["SEM DATA FINAL CADASTRADA", "sem data final cadastrada", "", "   ", None]
)
def test_rule6_end_date_without_value_becomes_none(raw: object) -> None:
    assert sanitizer.parse_end_date(raw) is None


def test_rule6_end_date_parses_dates() -> None:
    assert sanitizer.parse_end_date("15/04/2025") == date(2025, 4, 15)
    assert sanitizer.parse_end_date(datetime(2025, 4, 15, 8, 30)) == date(2025, 4, 15)


def test_rule6_invalid_end_date_is_rejected() -> None:
    with pytest.raises(FieldValidationError):
        sanitizer.parse_end_date("32/01/2025")


# --------------------------------------------------------------------------- rule 7


@pytest.mark.parametrize("spreadsheet_priority", [0, "0", 99, None])
def test_rule7_priority_column_is_ignored_and_recalculated(spreadsheet_priority: object) -> None:
    demand = sanitizer.sanitize_row(make_row(priority=spreadsheet_priority))

    assert demand.priority_score == calculate_priority_score("HIGH", "MEDIUM", "MEDIUM")
    assert demand.priority_score == Decimal("65.00")


# --------------------------------------------------------------------------- status and text


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("Planejamento", "PLANNING"),
        ("Em andamento", "IN_PROGRESS"),
        ("EM ANDAMENTO", "IN_PROGRESS"),
        ("Pausado", "PAUSED"),
        ("Concluído", "COMPLETED"),
        ("concluido", "COMPLETED"),
        ("Cancelado", "CANCELLED"),
    ],
)
def test_status_is_normalized(raw: str, expected: str) -> None:
    assert sanitizer.parse_status(raw) == expected


def test_unknown_status_is_rejected() -> None:
    with pytest.raises(FieldValidationError):
        sanitizer.parse_status("Em revisao")


def test_text_fields_are_collapsed_and_observation_blank_is_none() -> None:
    demand = sanitizer.sanitize_row(make_row())

    assert demand.project_name == "Portal do Cliente"
    assert demand.owner_name == "Pessoa Ficticia B"
    assert demand.observation is None


@pytest.mark.parametrize("field", ["project_name", "objective", "requester_name", "owner_name"])
def test_blank_required_text_is_rejected(field: str) -> None:
    with pytest.raises(RowValidationError, match=field):
        sanitizer.sanitize_row(make_row(**{field: "   "}))


def test_sanitize_row_applies_all_rules() -> None:
    demand = sanitizer.sanitize_row(make_row())

    assert demand.external_item_code == 4
    assert demand.area_code == "TI"
    assert demand.status == "IN_PROGRESS"
    assert (demand.impact, demand.urgency, demand.effort) == ("HIGH", "MEDIUM", "MEDIUM")
    assert demand.requires_exclusive_dedication is True
    assert demand.estimated_days == 10
    assert demand.start_date == date(2025, 3, 10)
    assert demand.end_date is None
    assert demand.progress_pct == Decimal("66.70")


# --------------------------------------------------------------------------- source hash


def test_source_hash_is_deterministic_sha256() -> None:
    first = sanitizer.sanitize_row(make_row())
    second = sanitizer.sanitize_row(make_row(row_number=20))

    assert first.source_hash == second.source_hash
    assert len(first.source_hash) == 64
    assert all(char in "0123456789abcdef" for char in first.source_hash)


def test_source_hash_ignores_cosmetic_variations_and_spreadsheet_priority() -> None:
    reference = sanitizer.sanitize_row(make_row())
    variant = sanitizer.sanitize_row(
        make_row(area_code="T.I", urgency="Média", requires_exclusive_dedication="SIm", priority=7)
    )

    assert variant.source_hash == reference.source_hash


def test_source_hash_changes_when_a_sanitized_field_changes() -> None:
    reference = sanitizer.sanitize_row(make_row())
    changed = sanitizer.sanitize_row(make_row(progress_pct="80%"))

    assert changed.source_hash != reference.source_hash


def test_compute_source_hash_is_independent_of_key_order() -> None:
    fields_a = {"b": Decimal("1.50"), "a": date(2025, 1, 1), "c": None}
    fields_b = {"c": None, "a": date(2025, 1, 1), "b": Decimal("1.50")}

    assert sanitizer.compute_source_hash(fields_a) == sanitizer.compute_source_hash(fields_b)


# --------------------------------------------------------------------------- batch behaviour


def test_rejected_row_keeps_json_payload_and_all_reasons() -> None:
    bad = make_row(row_number=7, impact="Altissimo", estimated_days="0 dias", start_date="")

    result = sanitizer.sanitize_rows([make_row(), bad])

    assert result.rows_read == 2
    assert len(result.valid) == 1
    assert len(result.errors) == 1
    error = result.errors[0]
    assert error.row_number == 7
    assert json.loads(json.dumps(error.raw_payload)) == dict(error.raw_payload)
    assert error.raw_payload["impact"] == "Altissimo"
    for field in ("impact", "estimated_days", "start_date"):
        assert field in error.error_reason


def test_intra_batch_duplicates_keep_last_valid_occurrence(
    caplog: pytest.LogCaptureFixture,
) -> None:
    rows = [
        make_row(row_number=2, progress_pct="10%"),
        make_row(row_number=3, external_item_code=5),
        make_row(row_number=4, progress_pct="20%"),
    ]

    with caplog.at_level(logging.WARNING, logger="app.ingestion.sanitizer"):
        result = sanitizer.sanitize_rows(rows)

    assert result.rows_read == 3
    assert result.duplicates_discarded == 1
    assert [d.external_item_code for d in result.valid] == [5, 4]
    kept = next(d for d in result.valid if d.external_item_code == 4)
    assert (kept.row_number, kept.progress_pct) == (4, Decimal("20.00"))
    assert "external_item_code=4" in caplog.text
    assert "Pessoa Ficticia" not in caplog.text


def test_intra_batch_duplicate_invalid_last_row_does_not_replace_valid_one() -> None:
    rows = [make_row(row_number=2), make_row(row_number=3, impact="???")]

    result = sanitizer.sanitize_rows(rows)

    assert [d.row_number for d in result.valid] == [2]
    assert [e.row_number for e in result.errors] == [3]
    assert result.duplicates_discarded == 0


# --------------------------------------------------------------------------- workbook reading


def _sheet_row(item: int, **overrides: object) -> dict[str, object]:
    row: dict[str, object] = {
        "ITEM": item,
        "PROJETO": "Projeto Teste",
        "OBJETIVO": "Objetivo Teste",
        "ÁREA": "t.i.c",
        "SOLICITANTE": "Pessoa Ficticia A",
        "RESPONSÁVEL": "Pessoa Ficticia B",
        "STATUS": "Planejamento",
        "IMPACTO": "Crítico",
        "URGÊNCIA": "MÉDIO",
        "ESFORÇO": "Baixo",
        "PRIORIDADE": 0,
        "EXIGE DEDICAÇÃO EXCLUSIVA?": "NÃO",
        "PRAZO ESTIMADO": "10 dias",
        "DATA: INÍCIO": datetime(2025, 3, 10),
        "DATA: FIM": "SEM DATA FINAL CADASTRADA",
        "PROGRESSO %": "66,7",
        "OBSERVAÇÃO": None,
    }
    row.update(overrides)
    return row


def test_workbook_headers_are_mapped_resiliently(make_workbook: Callable[..., bytes]) -> None:
    headers = [
        " item ", "Projeto", "objetivo", "area", "Solicitante", "responsavel", "Status",
        "Impacto", "urgencia", "Esforço", "Prioridade", "Exige  dedicação exclusiva ?",
        "Prazo estimado", "Data:Início", "DATA:   FIM", "progresso%", "Observação",
    ]
    original = _sheet_row(9, **{"DATA: FIM": "15/04/2025"})
    row = dict(zip(headers, original.values(), strict=True))

    content = make_workbook([row], headers=headers, leading_rows=[["Relatorio de Projetos"]])
    result = sanitizer.sanitize_workbook(BytesIO(content))

    assert result.rows_read == 1
    assert result.errors == ()
    demand = result.valid[0]
    assert demand.row_number == 3
    assert demand.area_code == "TI"
    assert demand.impact == "CRITICAL"
    assert demand.requires_exclusive_dedication is False
    assert demand.end_date == date(2025, 4, 15)


def test_workbook_blank_rows_are_skipped(make_workbook: Callable[..., bytes]) -> None:
    blank = {header: None for header in _sheet_row(1)}
    content = make_workbook([_sheet_row(4), blank, _sheet_row(6)])

    result = sanitizer.sanitize_workbook(BytesIO(content))

    assert result.rows_read == 2
    assert [d.row_number for d in result.valid] == [2, 4]


def test_workbook_missing_required_column_is_reported(
    make_workbook: Callable[..., bytes], project_headers: tuple[str, ...]
) -> None:
    headers = [h for h in project_headers if h != "URGÊNCIA"]
    content = make_workbook([_sheet_row(4)], headers=headers)

    with pytest.raises(SpreadsheetFormatError, match="urgency"):
        sanitizer.sanitize_workbook(BytesIO(content))


def test_workbook_without_projects_sheet_is_rejected(make_workbook: Callable[..., bytes]) -> None:
    content = make_workbook([_sheet_row(4)], sheet_name="Planilha1")

    with pytest.raises(SpreadsheetFormatError, match="Projetos"):
        sanitizer.sanitize_workbook(BytesIO(content))


def test_invalid_file_is_rejected() -> None:
    with pytest.raises(SpreadsheetFormatError):
        sanitizer.sanitize_workbook(BytesIO(b"not a spreadsheet"))
