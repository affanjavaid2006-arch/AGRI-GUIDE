"""Pydantic models: the request/response contract shared with the frontend."""
from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

RootLayer = Literal["soil_moisture_3_to_9cm", "soil_moisture_9_to_27cm"]
Sensitivity = Literal["low", "medium", "high"]
HintLevel = Literal["Hold", "Light", "Standard", "Deep"]
MoistureStatus = Literal["Dry", "Optimal", "Wet"]
SoilSource = Literal["soilgrids_live", "regional_fallback"]
Language = Literal["en", "ur"]

#wjniefiejf-------------------------------------------

# --------------------------------------------------------------------------- crops
class CropOut(BaseModel):
    id: str
    name_en: str
    name_ur: str
    root_layer: RootLayer
    optimal_min: float
    optimal_max: float
    wilting_point: float
    water_sensitivity: Sensitivity

    @model_validator(mode="after")
    def _check_thresholds(self) -> "CropOut":
        if not (0 < self.wilting_point < self.optimal_min < self.optimal_max < 1):
            raise ValueError(
                f"crop '{self.id}': need 0 < wilting_point < optimal_min < optimal_max < 1"
            )
        return self


# --------------------------------------------------------------------- analyze-farm
class AnalyzeFarmRequest(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    crop_id: str = Field(min_length=1, max_length=50)
    session_id: str = Field(min_length=1, max_length=128)

    @field_validator("crop_id")
    @classmethod
    def _normalise_crop_id(cls, v: str) -> str:
        return v.strip().lower()


class Guidance(BaseModel):
    likelihood_pct: int
    hint_level: HintLevel
    summary_en: str
    summary_ur: str


class SoilInfo(BaseModel):
    moisture_pct: float
    status: MoistureStatus
    temp_c: Optional[float] = None
    ph: float
    texture: str
    source: SoilSource


class ForecastDay(BaseModel):
    date: str
    rain_prob: int
    rain_mm: float
    et0_mm: float
    temp_max_c: float


class AnalyzeFarmResponse(BaseModel):
    analysis_id: str
    guidance: Guidance
    soil: SoilInfo
    forecast_7d: list[ForecastDay]


# ------------------------------------------------------------------------------ chat
class ChatRequest(BaseModel):
    analysis_id: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=500)
    language: Language = "en"
    # Optional: if supplied it must match the session that created the analysis.
    session_id: Optional[str] = Field(default=None, max_length=128)

    @field_validator("question")
    @classmethod
    def _strip_question(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("question must not be blank")
        return v


class ChatResponse(BaseModel):
    analysis_id: str
    language: Language
    answer: str
    source: Literal["gemini", "fallback"]


# ---------------------------------------------------------------------------- health
class HealthResponse(BaseModel):
    status: Literal["ok"]
    gemini_configured: bool
    database: Literal["supabase", "memory"]


# ----------------------------------------------- Gemini structured-output schema
class GeminiSummary(BaseModel):
    summary_en: str = Field(description="Exactly two plain English sentences for a farmer.")
    summary_ur: str = Field(
        description="Exactly two plain Urdu sentences (Urdu script) for a farmer."
    )
