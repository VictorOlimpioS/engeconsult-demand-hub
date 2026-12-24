from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator

AreaCode = Literal[
    "TI",
    "SEGURANCA",
    "BANCO_DE_DADOS",
    "DESENVOLVIMENTO",
    "INFRAESTRUTURA",
]
DemandStatus = Literal["PLANNING", "IN_PROGRESS", "PAUSED", "COMPLETED", "CANCELLED"]
DemandImpact = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
DemandUrgency = Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"]
DemandEffort = Literal["LOW", "MEDIUM", "HIGH", "VERY_HIGH"]
DemandSortBy = Literal[
    "priority_score",
    "created_at",
    "start_date",
    "project_name",
    "progress_pct",
    "estimated_days",
]
SortOrder = Literal["asc", "desc"]

_MAX_PG_INT = 2_147_483_647

_TEXT_MAX_LENGTHS: dict[str, int] = {
    "project_name": 255,
    "objective": 1000,
    "requester_name": 200,
    "owner_name": 200,
}

_PATCH_NON_NULLABLE_FIELDS: tuple[str, ...] = (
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
    "progress_pct",
)


def _clean_required_text(value: str, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Campo obrigatorio nao pode ficar em branco.")
    max_length = _TEXT_MAX_LENGTHS[field_name]
    if len(cleaned) > max_length:
        raise ValueError(f"Campo deve ter no maximo {max_length} caracteres.")
    return cleaned


def _clean_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


class _DemandWriteBase(BaseModel):
    model_config = ConfigDict(extra="ignore")

    project_name: str
    objective: str
    area_code: AreaCode
    requester_name: str
    owner_name: str
    status: DemandStatus
    impact: DemandImpact
    urgency: DemandUrgency
    effort: DemandEffort
    requires_exclusive_dedication: bool
    estimated_days: int = Field(gt=0, le=_MAX_PG_INT)
    start_date: date
    end_date: date | None = None
    progress_pct: Decimal = Field(
        ge=Decimal("0"),
        le=Decimal("100"),
        max_digits=5,
        decimal_places=2,
    )
    observation: str | None = None
    external_item_code: int | None = Field(default=None, gt=0, le=_MAX_PG_INT)

    @field_validator("project_name", "objective", "requester_name", "owner_name", mode="after")
    @classmethod
    def _validate_non_blank(cls, value: str, info: ValidationInfo) -> str:
        assert info.field_name is not None
        return _clean_required_text(value, info.field_name)

    @field_validator("observation", mode="after")
    @classmethod
    def _validate_observation(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @model_validator(mode="after")
    def _validate_date_range(self) -> "_DemandWriteBase":
        if self.end_date is not None and self.end_date < self.start_date:
            raise ValueError("A data final deve ser maior ou igual a data de inicio.")
        return self


class DemandCreate(_DemandWriteBase):
    """Payload for creating a demand (forged audit/score fields are ignored)."""


class DemandUpdate(_DemandWriteBase):
    """Payload for full replacement (PUT) of a demand."""


class DemandPatch(BaseModel):
    """Payload for partial update (PATCH) of a demand."""

    model_config = ConfigDict(extra="ignore")

    project_name: str | None = None
    objective: str | None = None
    area_code: AreaCode | None = None
    requester_name: str | None = None
    owner_name: str | None = None
    status: DemandStatus | None = None
    impact: DemandImpact | None = None
    urgency: DemandUrgency | None = None
    effort: DemandEffort | None = None
    requires_exclusive_dedication: bool | None = None
    estimated_days: int | None = Field(default=None, gt=0, le=_MAX_PG_INT)
    start_date: date | None = None
    end_date: date | None = None
    progress_pct: Decimal | None = Field(
        default=None,
        ge=Decimal("0"),
        le=Decimal("100"),
        max_digits=5,
        decimal_places=2,
    )
    observation: str | None = None
    external_item_code: int | None = Field(default=None, gt=0, le=_MAX_PG_INT)

    @field_validator("project_name", "objective", "requester_name", "owner_name", mode="after")
    @classmethod
    def _validate_non_blank_if_present(
        cls, value: str | None, info: ValidationInfo
    ) -> str | None:
        if value is None:
            return None
        assert info.field_name is not None
        return _clean_required_text(value, info.field_name)

    @field_validator("observation", mode="after")
    @classmethod
    def _validate_observation(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @model_validator(mode="after")
    def _validate_patch_rules(self) -> "DemandPatch":
        for field_name in _PATCH_NON_NULLABLE_FIELDS:
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"O campo '{field_name}' nao pode ser nulo.")
        if (
            self.start_date is not None
            and self.end_date is not None
            and self.end_date < self.start_date
        ):
            raise ValueError("A data final deve ser maior ou igual a data de inicio.")
        return self


class DemandResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    external_item_code: int | None
    project_name: str
    objective: str
    area_code: str
    area_name: str
    requester_name: str
    owner_name: str
    status: DemandStatus
    impact: DemandImpact
    urgency: DemandUrgency
    effort: DemandEffort
    priority_score: Decimal
    requires_exclusive_dedication: bool
    estimated_days: int
    start_date: date
    end_date: date | None
    progress_pct: Decimal
    observation: str | None
    created_at: datetime
    updated_at: datetime
    created_by: UUID | None
    updated_by: UUID | None


class DemandListResponse(BaseModel):
    items: list[DemandResponse]
    total: int
    page: int
    page_size: int
    total_pages: int
