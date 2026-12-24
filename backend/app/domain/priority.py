"""Deterministic priority scoring for demands (pure domain logic, no I/O)."""

from decimal import ROUND_HALF_UP, Decimal
from types import MappingProxyType

IMPACT_WEIGHTS = MappingProxyType({"LOW": 1, "MEDIUM": 2, "HIGH": 3, "CRITICAL": 4})
URGENCY_WEIGHTS = MappingProxyType({"LOW": 1, "MEDIUM": 2, "HIGH": 3, "CRITICAL": 4})
EFFORT_WEIGHTS = MappingProxyType({"LOW": 1, "MEDIUM": 2, "HIGH": 3, "VERY_HIGH": 4})

IMPACT_FACTOR = Decimal("0.45")
URGENCY_FACTOR = Decimal("0.40")
EFFORT_FACTOR = Decimal("0.15")
MAX_WEIGHT = Decimal(4)
SCORE_QUANTUM = Decimal("0.01")


def _weight(weights: MappingProxyType[str, int], value: str, field: str) -> int:
    try:
        return weights[value]
    except KeyError:
        allowed = ", ".join(weights)
        raise ValueError(f"Invalid {field} '{value}'; expected one of: {allowed}") from None


def calculate_priority_score(impact: str, urgency: str, effort: str) -> Decimal:
    """Return the normalized 0..100 priority score quantized to 2 decimals (ROUND_HALF_UP).

    score = ((impact_w * 0.45) + (urgency_w * 0.40) + ((5 - effort_w) * 0.15)) / 4 * 100
    """
    impact_w = _weight(IMPACT_WEIGHTS, impact, "impact")
    urgency_w = _weight(URGENCY_WEIGHTS, urgency, "urgency")
    effort_w = _weight(EFFORT_WEIGHTS, effort, "effort")

    raw = (
        impact_w * IMPACT_FACTOR + urgency_w * URGENCY_FACTOR + (5 - effort_w) * EFFORT_FACTOR
    ) / MAX_WEIGHT * 100
    return raw.quantize(SCORE_QUANTUM, rounding=ROUND_HALF_UP)
