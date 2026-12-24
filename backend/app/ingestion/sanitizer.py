"""Pure sanitization of the `Projetos` sheet (no database access and no network I/O).

The only I/O performed here is reading the workbook handed in by the caller. Every
field parser is a pure function that either returns a canonical value or raises
`FieldValidationError` with a reason that never echoes personal data.
"""

import hashlib
import json
import logging
import math
import re
import unicodedata
import zipfile
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from typing import Any, BinaryIO

from openpyxl import load_workbook
from openpyxl.utils.exceptions import InvalidFileException
from openpyxl.worksheet.worksheet import Worksheet

from app.domain.priority import calculate_priority_score

logger = logging.getLogger(__name__)

type JsonScalar = str | int | float | bool | None

SHEET_NAME = "Projetos"
HEADER_SCAN_LIMIT = 10
PROGRESS_QUANTUM = Decimal("0.01")
MAX_PREVIEW_LENGTH = 40

PROJECT_NAME_MAX_LENGTH = 255
OBJECTIVE_MAX_LENGTH = 1000
PERSON_NAME_MAX_LENGTH = 200

# Normalized header (see `normalize_token`) -> canonical field name.
HEADER_ALIASES: Mapping[str, str] = {
    "ITEM": "external_item_code",
    "N ITEM": "external_item_code",
    "CODIGO": "external_item_code",
    "PROJETO": "project_name",
    "NOME DO PROJETO": "project_name",
    "NOME PROJETO": "project_name",
    "OBJETIVO": "objective",
    "AREA": "area_code",
    "SOLICITANTE": "requester_name",
    "RESPONSAVEL": "owner_name",
    "STATUS": "status",
    "SITUACAO": "status",
    "IMPACTO": "impact",
    "URGENCIA": "urgency",
    "ESFORCO": "effort",
    "PRIORIDADE": "priority",
    "EXIGE DEDICACAO EXCLUSIVA": "requires_exclusive_dedication",
    "DEDICACAO EXCLUSIVA": "requires_exclusive_dedication",
    "PRAZO ESTIMADO": "estimated_days",
    "PRAZO ESTIMADO DIAS": "estimated_days",
    "PRAZO": "estimated_days",
    "DATA INICIO": "start_date",
    "DATA DE INICIO": "start_date",
    "INICIO": "start_date",
    "DATA FIM": "end_date",
    "DATA DE FIM": "end_date",
    "DATA FINAL": "end_date",
    "FIM": "end_date",
    "PROGRESSO": "progress_pct",
    "OBSERVACAO": "observation",
    "OBSERVACOES": "observation",
    "OBS": "observation",
}

REQUIRED_FIELDS: tuple[str, ...] = (
    "external_item_code",
    "project_name",
    "objective",
    "area_code",
    "requester_name",
    "owner_name",
    "status",
    "impact",
    "urgency",
    "effort",
    "requires_exclusive_dedication",
    "estimated_days",
    "start_date",
    "end_date",
    "progress_pct",
)

_BASE_LEVELS: Mapping[str, str] = {
    "BAIXO": "LOW",
    "BAIXA": "LOW",
    "LOW": "LOW",
    "MEDIO": "MEDIUM",
    "MEDIA": "MEDIUM",
    "MEDIUM": "MEDIUM",
    "ALTO": "HIGH",
    "ALTA": "HIGH",
    "HIGH": "HIGH",
}
IMPACT_URGENCY_LEVELS: Mapping[str, str] = {
    **_BASE_LEVELS,
    "CRITICO": "CRITICAL",
    "CRITICA": "CRITICAL",
    "CRITICAL": "CRITICAL",
}
EFFORT_LEVELS: Mapping[str, str] = {
    **_BASE_LEVELS,
    "MUITO ALTO": "VERY_HIGH",
    "MUITO ALTA": "VERY_HIGH",
    "VERY HIGH": "VERY_HIGH",
}

STATUS_ALIASES: Mapping[str, str] = {
    "PLANEJAMENTO": "PLANNING",
    "PLANEJADO": "PLANNING",
    "PLANEJADA": "PLANNING",
    "NAO INICIADO": "PLANNING",
    "A INICIAR": "PLANNING",
    "PLANNING": "PLANNING",
    "EM ANDAMENTO": "IN_PROGRESS",
    "ANDAMENTO": "IN_PROGRESS",
    "EM EXECUCAO": "IN_PROGRESS",
    "EM PROGRESSO": "IN_PROGRESS",
    "IN PROGRESS": "IN_PROGRESS",
    "PAUSADO": "PAUSED",
    "PAUSADA": "PAUSED",
    "PARALISADO": "PAUSED",
    "PARALISADA": "PAUSED",
    "SUSPENSO": "PAUSED",
    "SUSPENSA": "PAUSED",
    "EM ESPERA": "PAUSED",
    "PAUSED": "PAUSED",
    "CONCLUIDO": "COMPLETED",
    "CONCLUIDA": "COMPLETED",
    "FINALIZADO": "COMPLETED",
    "FINALIZADA": "COMPLETED",
    "COMPLETED": "COMPLETED",
    "CANCELADO": "CANCELLED",
    "CANCELADA": "CANCELLED",
    "CANCELLED": "CANCELLED",
    "CANCELED": "CANCELLED",
}

AREA_ALIASES: Mapping[str, str] = {
    "TI": "TI",
    "TIC": "TI",
    "SEGURANCA": "SEGURANCA",
    "BANCO DE DADOS": "BANCO_DE_DADOS",
    "DESENVOLVIMENTO": "DESENVOLVIMENTO",
    "INFRAESTRUTURA": "INFRAESTRUTURA",
}

_TRUE_TOKENS = frozenset({"SIM", "S", "TRUE", "VERDADEIRO", "YES", "Y"})
_FALSE_TOKENS = frozenset({"NAO", "N", "FALSE", "FALSO", "NO"})
_NO_END_DATE_TOKENS = frozenset({"", "SEM DATA FINAL CADASTRADA", "SEM DATA FINAL", "SEM DATA"})

_DATE_FORMATS = ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y")
_DAYS_PATTERN = re.compile(r"^([+-]?\d+)\s*(?:DIAS?|D)?(?:\s+UTEIS)?$")
_INTEGER_PATTERN = re.compile(r"^[+-]?\d+$")


class SpreadsheetFormatError(ValueError):
    """The workbook cannot be processed at all (invalid file, missing sheet or columns)."""


class FieldValidationError(ValueError):
    """A single field could not be converted to its canonical value."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(f"{field}: {message}")
        self.field = field
        self.message = message


class RowValidationError(ValueError):
    """A row was rejected; aggregates every field error found in it."""

    def __init__(self, reasons: Sequence[str]) -> None:
        super().__init__("; ".join(reasons))
        self.reasons = tuple(reasons)


@dataclass(frozen=True, slots=True)
class RawRow:
    row_number: int
    values: Mapping[str, Any]
    raw_payload: Mapping[str, JsonScalar]


@dataclass(frozen=True, slots=True)
class SanitizedDemand:
    row_number: int
    external_item_code: int
    project_name: str
    objective: str
    area_code: str
    requester_name: str
    owner_name: str
    status: str
    impact: str
    urgency: str
    effort: str
    priority_score: Decimal
    requires_exclusive_dedication: bool
    estimated_days: int
    start_date: date
    end_date: date | None
    progress_pct: Decimal
    observation: str | None
    source_hash: str


@dataclass(frozen=True, slots=True)
class RowError:
    row_number: int
    raw_payload: Mapping[str, JsonScalar]
    error_reason: str


@dataclass(frozen=True, slots=True)
class SanitizationResult:
    rows_read: int
    valid: tuple[SanitizedDemand, ...]
    errors: tuple[RowError, ...]
    duplicates_discarded: int


# --------------------------------------------------------------------------- helpers


def strip_accents(value: str) -> str:
    decomposed = unicodedata.normalize("NFKD", value)
    return "".join(char for char in decomposed if not unicodedata.combining(char))


def normalize_token(value: str) -> str:
    """Accent-free uppercase token with dots dropped and other punctuation collapsed.

    Examples: ``"T.I"`` -> ``"TI"``, ``"DATA: INÍCIO"`` -> ``"DATA INICIO"``,
    ``"banco_de_dados"`` -> ``"BANCO DE DADOS"``.
    """
    text = strip_accents(value).upper().replace(".", "")
    text = re.sub(r"[^A-Z0-9]+", " ", text)
    return " ".join(text.split())


def _preview(value: object) -> str:
    text = " ".join(str(value).split())
    if len(text) > MAX_PREVIEW_LENGTH:
        return text[:MAX_PREVIEW_LENGTH] + "..."
    return text


def _is_blank(value: object) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def _require(value: object, field: str) -> None:
    if _is_blank(value):
        raise FieldValidationError(field, "valor obrigatorio ausente")


def _coerce_integer(value: object) -> int | None:
    """Return an integer for int/integral float/Decimal/digit strings, else None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value) if math.isfinite(value) and value.is_integer() else None
    if isinstance(value, Decimal):
        return int(value) if value.is_finite() and value == value.to_integral_value() else None
    if isinstance(value, str) and _INTEGER_PATTERN.match(value.strip()):
        return int(value.strip())
    return None


# --------------------------------------------------------------------------- field parsers


def _parse_level(value: object, levels: Mapping[str, str], field: str) -> str:
    _require(value, field)
    if not isinstance(value, str):
        raise FieldValidationError(field, f"valor '{_preview(value)}' nao reconhecido")
    try:
        return levels[normalize_token(value)]
    except KeyError:
        raise FieldValidationError(field, f"valor '{_preview(value)}' nao reconhecido") from None


def parse_impact(value: object) -> str:
    """Rule 1: closed enum LOW | MEDIUM | HIGH | CRITICAL (case, accent and gender tolerant)."""
    return _parse_level(value, IMPACT_URGENCY_LEVELS, "impact")


def parse_urgency(value: object) -> str:
    """Rule 1: closed enum LOW | MEDIUM | HIGH | CRITICAL (accepts e.g. ``MÉDIO``)."""
    return _parse_level(value, IMPACT_URGENCY_LEVELS, "urgency")


def parse_effort(value: object) -> str:
    """Rule 1: closed enum LOW | MEDIUM | HIGH | VERY_HIGH."""
    return _parse_level(value, EFFORT_LEVELS, "effort")


def parse_exclusive_dedication(value: object) -> bool:
    """Rule 2: Sim/Nao spellings (any case, with or without accent) or booleans -> bool."""
    field = "requires_exclusive_dedication"
    if isinstance(value, bool):
        return value
    _require(value, field)
    if isinstance(value, str):
        token = normalize_token(value)
        if token in _TRUE_TOKENS:
            return True
        if token in _FALSE_TOKENS:
            return False
    raise FieldValidationError(field, f"valor '{_preview(value)}' nao reconhecido (use Sim/Nao)")


def parse_area_code(value: object) -> str:
    """Rule 3: unify spellings (``TI``, ``ti``, ``T.I``, ``t.i.c`` ...) into 5 canonical codes."""
    field = "area_code"
    _require(value, field)
    token = normalize_token(str(value))
    try:
        return AREA_ALIASES[token]
    except KeyError:
        raise FieldValidationError(field, f"area '{_preview(value)}' nao reconhecida") from None


def parse_estimated_days(value: object) -> int:
    """Rule 4: positive integer from ``10``, ``10.0`` or ``"10 dias"``; rejects ``<= 0``."""
    field = "estimated_days"
    _require(value, field)
    days = _coerce_integer(value)
    if days is None and isinstance(value, str):
        match = _DAYS_PATTERN.match(" ".join(strip_accents(value).upper().split()))
        if match:
            days = int(match.group(1))
    if days is None:
        raise FieldValidationError(field, f"valor '{_preview(value)}' nao e um inteiro de dias")
    if days <= 0:
        raise FieldValidationError(field, "deve ser maior que zero")
    return days


def parse_progress_pct(value: object) -> Decimal:
    """Rule 5: strip ``%``, swap ``,`` for ``.`` (``"66,7"`` -> 66.70), require 0..100."""
    field = "progress_pct"
    _require(value, field)
    number: Decimal
    if isinstance(value, bool):
        raise FieldValidationError(field, "valor booleano nao e um percentual")
    if isinstance(value, Decimal):
        number = value
    elif isinstance(value, int):
        number = Decimal(value)
    elif isinstance(value, float):
        number = Decimal(str(value))
    elif isinstance(value, str):
        text = value.strip().replace("%", "").replace(" ", "").replace(",", ".")
        try:
            number = Decimal(text)
        except InvalidOperation:
            raise FieldValidationError(
                field, f"valor '{_preview(value)}' nao e um percentual"
            ) from None
    else:
        raise FieldValidationError(field, f"valor '{_preview(value)}' nao e um percentual")
    if not number.is_finite():
        raise FieldValidationError(field, f"valor '{_preview(value)}' nao e um percentual")
    quantized = number.quantize(PROGRESS_QUANTUM, rounding=ROUND_HALF_UP)
    if quantized < 0 or quantized > 100:
        raise FieldValidationError(field, "deve estar entre 0 e 100")
    return quantized


def _parse_date(value: object, field: str) -> date | None:
    """Return a date, None for blank input, or raise for unparseable values."""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if _is_blank(value):
        return None
    if isinstance(value, str):
        text = value.strip()
        for date_format in _DATE_FORMATS:
            try:
                return datetime.strptime(text, date_format).date()
            except ValueError:
                continue
        try:
            return datetime.fromisoformat(text).date()
        except ValueError:
            pass
    raise FieldValidationError(field, f"valor '{_preview(value)}' nao e uma data valida")


def parse_start_date(value: object) -> date:
    """Rule 6: Excel date/datetime, ``dd/mm/yyyy`` or ISO; missing/invalid rejects the row."""
    parsed = _parse_date(value, "start_date")
    if parsed is None:
        raise FieldValidationError("start_date", "valor obrigatorio ausente")
    return parsed


def parse_end_date(value: object) -> date | None:
    """Rule 6: like start_date, but ``"SEM DATA FINAL CADASTRADA"`` or blank -> None."""
    if isinstance(value, str) and normalize_token(value) in _NO_END_DATE_TOKENS:
        return None
    return _parse_date(value, "end_date")


def parse_status(value: object) -> str:
    """Normalize status into PLANNING | IN_PROGRESS | PAUSED | COMPLETED | CANCELLED."""
    field = "status"
    _require(value, field)
    token = normalize_token(str(value))
    try:
        return STATUS_ALIASES[token]
    except KeyError:
        raise FieldValidationError(field, f"status '{_preview(value)}' nao reconhecido") from None


def parse_external_item_code(value: object) -> int:
    field = "external_item_code"
    _require(value, field)
    code = _coerce_integer(value)
    if code is None:
        raise FieldValidationError(field, f"valor '{_preview(value)}' nao e um inteiro")
    if code <= 0:
        raise FieldValidationError(field, "deve ser maior que zero")
    return code


def normalize_required_text(value: object, field: str, max_length: int) -> str:
    """Strip and collapse inner whitespace; reject blanks and overlong values."""
    text = "" if value is None else " ".join(str(value).split())
    if not text:
        raise FieldValidationError(field, "valor obrigatorio ausente")
    if len(text) > max_length:
        raise FieldValidationError(field, f"excede {max_length} caracteres")
    return text


def normalize_optional_text(value: object) -> str | None:
    """Strip surrounding whitespace; blank -> None."""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def compute_source_hash(fields: Mapping[str, Any]) -> str:
    """SHA-256 hex digest of the canonical JSON (sorted keys) of the sanitized fields."""

    def _default(obj: object) -> str:
        if isinstance(obj, date):
            return obj.isoformat()
        if isinstance(obj, Decimal):
            return str(obj)
        raise TypeError(f"Unsupported type for source hash: {type(obj).__name__}")

    canonical = json.dumps(
        dict(fields), sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=_default
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


# --------------------------------------------------------------------------- row sanitization

_FIELD_PARSERS: tuple[tuple[str, Callable[[Any], Any]], ...] = (
    ("external_item_code", parse_external_item_code),
    (
        "project_name",
        lambda v: normalize_required_text(v, "project_name", PROJECT_NAME_MAX_LENGTH),
    ),
    ("objective", lambda v: normalize_required_text(v, "objective", OBJECTIVE_MAX_LENGTH)),
    ("area_code", parse_area_code),
    (
        "requester_name",
        lambda v: normalize_required_text(v, "requester_name", PERSON_NAME_MAX_LENGTH),
    ),
    ("owner_name", lambda v: normalize_required_text(v, "owner_name", PERSON_NAME_MAX_LENGTH)),
    ("status", parse_status),
    ("impact", parse_impact),
    ("urgency", parse_urgency),
    ("effort", parse_effort),
    ("requires_exclusive_dedication", parse_exclusive_dedication),
    ("estimated_days", parse_estimated_days),
    ("start_date", parse_start_date),
    ("end_date", parse_end_date),
    ("progress_pct", parse_progress_pct),
    ("observation", normalize_optional_text),
)


def sanitize_row(row: RawRow) -> SanitizedDemand:
    """Apply every sanitization rule to one row or raise `RowValidationError`."""
    parsed: dict[str, Any] = {}
    reasons: list[str] = []
    for field, parser in _FIELD_PARSERS:
        try:
            parsed[field] = parser(row.values.get(field))
        except FieldValidationError as exc:
            reasons.append(str(exc))
    if reasons:
        raise RowValidationError(reasons)

    # Rule 7: the spreadsheet "Prioridade" column (always 0) is ignored on purpose.
    parsed["priority_score"] = calculate_priority_score(
        parsed["impact"], parsed["urgency"], parsed["effort"]
    )
    source_hash = compute_source_hash(parsed)
    return SanitizedDemand(row_number=row.row_number, source_hash=source_hash, **parsed)


def sanitize_rows(rows: Iterable[RawRow]) -> SanitizationResult:
    """Sanitize rows, isolate rejections and keep the last valid occurrence of each ITEM."""
    rows_read = 0
    duplicates = 0
    by_code: dict[int, SanitizedDemand] = {}
    errors: list[RowError] = []

    for row in rows:
        rows_read += 1
        try:
            demand = sanitize_row(row)
        except RowValidationError as exc:
            errors.append(RowError(row.row_number, dict(row.raw_payload), str(exc)))
            continue

        previous = by_code.pop(demand.external_item_code, None)
        if previous is not None:
            duplicates += 1
            logger.warning(
                "Duplicate external_item_code=%s in batch: row %s superseded by row %s",
                demand.external_item_code,
                previous.row_number,
                demand.row_number,
            )
        by_code[demand.external_item_code] = demand

    valid = tuple(sorted(by_code.values(), key=lambda item: item.row_number))
    return SanitizationResult(
        rows_read=rows_read,
        valid=valid,
        errors=tuple(errors),
        duplicates_discarded=duplicates,
    )


# --------------------------------------------------------------------------- workbook reading


@dataclass(frozen=True, slots=True)
class _Header:
    field_columns: Mapping[str, int]
    labels: tuple[str, ...]


def _to_json_scalar(value: object) -> JsonScalar:
    if value is None or isinstance(value, (bool, int, str)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return str(value)


def _map_header(values: Sequence[object]) -> _Header:
    field_columns: dict[str, int] = {}
    labels: list[str] = []
    for index, value in enumerate(values):
        label = str(value).strip() if value is not None else ""
        labels.append(label or f"COLUNA_{index + 1}")
        field = HEADER_ALIASES.get(normalize_token(label)) if label else None
        if field is not None and field not in field_columns:
            field_columns[field] = index
    return _Header(field_columns=field_columns, labels=tuple(labels))


def _cell_value(cell: Any, field: str) -> object:
    value = cell.value
    number_format = getattr(cell, "number_format", None) or ""
    is_number = isinstance(value, (int, float)) and not isinstance(value, bool)
    if field == "progress_pct" and is_number and "%" in number_format:
        # Percent-formatted cells are stored as fractions (0.667 -> 66.7%).
        return Decimal(str(value)) * 100
    return value


def _build_raw_row(row_number: int, cells: Sequence[Any], header: _Header) -> RawRow | None:
    if all(_is_blank(cell.value) for cell in cells):
        return None
    payload: dict[str, JsonScalar] = {}
    for index, cell in enumerate(cells):
        label = header.labels[index] if index < len(header.labels) else f"COLUNA_{index + 1}"
        if index >= len(header.labels) and _is_blank(cell.value):
            continue
        key = label if label not in payload else f"{label}_{index + 1}"
        payload[key] = _to_json_scalar(cell.value)
    values = {
        field: _cell_value(cells[index], field) if index < len(cells) else None
        for field, index in header.field_columns.items()
    }
    return RawRow(row_number=row_number, values=values, raw_payload=payload)


def _find_projects_sheet(sheet_names: Sequence[str]) -> str:
    expected = normalize_token(SHEET_NAME)
    for name in sheet_names:
        if normalize_token(name) == expected:
            return name
    raise SpreadsheetFormatError(
        f"aba '{SHEET_NAME}' nao encontrada (abas disponiveis: {', '.join(sheet_names)})"
    )


def _iter_raw_rows(sheet: Worksheet) -> Iterator[RawRow]:
    header: _Header | None = None
    best_missing: tuple[str, ...] = REQUIRED_FIELDS
    for row_number, cells in enumerate(sheet.iter_rows(min_row=1), start=1):
        if header is None:
            if row_number > HEADER_SCAN_LIMIT:
                break
            candidate = _map_header([cell.value for cell in cells])
            missing = tuple(f for f in REQUIRED_FIELDS if f not in candidate.field_columns)
            if not missing:
                header = candidate
            elif len(missing) < len(best_missing):
                best_missing = missing
            continue
        raw = _build_raw_row(row_number, cells, header)
        if raw is not None:
            yield raw
    if header is None:
        raise SpreadsheetFormatError(
            "cabecalho invalido; colunas obrigatorias ausentes: " + ", ".join(best_missing)
        )


def read_projects_sheet(source: str | Path | BinaryIO) -> list[RawRow]:
    """Read the `Projetos` sheet with cached values (``data_only=True``) into raw rows."""
    try:
        workbook = load_workbook(source, data_only=True)
    except (InvalidFileException, zipfile.BadZipFile) as exc:
        raise SpreadsheetFormatError("arquivo nao e uma planilha .xlsx valida") from exc
    try:
        sheet = workbook[_find_projects_sheet(workbook.sheetnames)]
        return list(_iter_raw_rows(sheet))
    finally:
        workbook.close()


def sanitize_workbook(source: str | Path | BinaryIO) -> SanitizationResult:
    """Read and sanitize the `Projetos` sheet of an `.xlsx` workbook."""
    return sanitize_rows(read_projects_sheet(source))
