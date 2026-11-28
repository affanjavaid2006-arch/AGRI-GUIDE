"""Deterministic irrigation metrics: watering need likelihood, depth hint, moisture status."""
from __future__ import annotations

from dataclasses import dataclass

from models.schemas import CropOut, HintLevel, MoistureStatus

LIKELIHOOD_MIN = 5
LIKELIHOOD_MAX = 98


@dataclass(frozen=True)
class EngineResult:
    likelihood_pct: int
    hint_level: HintLevel
    status: MoistureStatus
    base_score: float  # 0-100 before the water-balance adjustment
    adjustment: float  # points added by the 48 h water balance


def base_score(moisture: float, crop: CropOut) -> float:
    """0 at optimal_max (comfortably wet) -> 100 at the wilting point."""
    span = crop.optimal_max - crop.wilting_point
    score = (crop.optimal_max - moisture) / span * 100.0
    return max(0.0, min(100.0, score))


def water_balance_adjustment(rain_mm: float, rain_prob_pct: float, et0_mm_per_day: float) -> float:
    """Points to add (+) or remove (-) based on the next 48 h."""
    if rain_mm > 8 and rain_prob_pct > 60:
        # 15 points at 8 mm, rising to the 25-point cap at 28 mm or more.
        return -(15.0 + min(10.0, (rain_mm - 8.0) * 0.5))
    if et0_mm_per_day > 5 and rain_mm < 1.0:
        return 10.0
    return 0.0


def depth_hint(likelihood: int, sand_pct: float, clay_pct: float) -> HintLevel:
    if likelihood < 30:
        return "Hold"
    if sand_pct > 55:
        return "Light"  # sandy soil drains fast
    if likelihood >= 75 and clay_pct >= 30:
        return "Deep"
    return "Standard"


def moisture_status(moisture: float, crop: CropOut) -> MoistureStatus:
    if moisture < crop.optimal_min:
        return "Dry"
    if moisture > crop.optimal_max:
        return "Wet"
    return "Optimal"


def evaluate(
    crop: CropOut,
    root_moisture: float,
    rain_48h_mm: float,
    rain_prob_48h_max: float,
    et0_mm_per_day: float,
    sand_pct: float,
    clay_pct: float,
) -> EngineResult:
    base = base_score(root_moisture, crop)
    adj = water_balance_adjustment(rain_48h_mm, rain_prob_48h_max, et0_mm_per_day)
    likelihood = int(round(max(LIKELIHOOD_MIN, min(LIKELIHOOD_MAX, base + adj))))
    return EngineResult(
        likelihood_pct=likelihood,
        hint_level=depth_hint(likelihood, sand_pct, clay_pct),
        status=moisture_status(root_moisture, crop),
        base_score=round(base, 1),
        adjustment=adj,
    )
