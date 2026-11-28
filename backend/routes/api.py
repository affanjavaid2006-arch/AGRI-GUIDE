"""HTTP endpoints. Mounted under /api by main.py."""
from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import datetime, timezone
##sdnsdnsakj
##sjankjasnda
from fastapi import APIRouter, HTTPException

from config import get_crop, load_crops
from db.repository import get_repository
from models.schemas import (
    AnalyzeFarmRequest,
    AnalyzeFarmResponse,
    ChatRequest,
    ChatResponse,
    CropOut,
    Guidance,
    HealthResponse,
    SoilInfo,
)
from services import agronomic_engine, gemini_advisor, open_meteo, soil_grids

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get("/crops", response_model=list[CropOut])
async def list_crops() -> list[CropOut]:
    return load_crops()


@router.post("/analyze-farm", response_model=AnalyzeFarmResponse)
async def analyze_farm(req: AnalyzeFarmRequest) -> AnalyzeFarmResponse:
    crop = get_crop(req.crop_id)
    if crop is None:
        valid = ", ".join(c.id for c in load_crops())
        raise HTTPException(status_code=422, detail=f"Unknown crop_id '{req.crop_id}'. Valid: {valid}")

    # Weather and soil are independent: fetch them concurrently.
    weather, soil = await asyncio.gather(
        open_meteo.fetch_weather(req.lat, req.lon, crop.root_layer),
        soil_grids.fetch_soil(req.lat, req.lon),
        return_exceptions=True,
    )
    if isinstance(weather, open_meteo.WeatherUnavailableError):
        raise HTTPException(status_code=503, detail=f"Weather data unavailable: {weather}")
    if isinstance(weather, BaseException):
        logger.exception("Unexpected weather error", exc_info=weather)
        raise HTTPException(status_code=502, detail="Weather service error")
    if isinstance(soil, BaseException):  # fetch_soil should never raise; belt and braces
        logger.error("Unexpected soil error: %r", soil)
        soil = soil_grids.regional_fallback(req.lat, req.lon)

    result = agronomic_engine.evaluate(
        crop=crop,
        root_moisture=weather.root_moisture,
        rain_48h_mm=weather.rain_48h_mm,
        rain_prob_48h_max=weather.rain_prob_48h_max,
        et0_mm_per_day=weather.et0_mm_per_day,
        sand_pct=soil.sand_pct,
        clay_pct=soil.clay_pct,
    )

    moisture_pct = round(weather.root_moisture * 100, 1)
    ctx = {
        "crop_en": crop.name_en,
        "crop_ur": crop.name_ur,
        "water_sensitivity": crop.water_sensitivity,
        "moisture_pct": moisture_pct,
        "status": result.status,
        "optimal_range_pct": [round(crop.optimal_min * 100), round(crop.optimal_max * 100)],
        "soil_texture": soil.soil_class,
        "soil_ph": soil.ph,
        "soil_temp_c": weather.soil_temp_c,
        "rain_48h_mm": weather.rain_48h_mm,
        "rain_prob_pct": weather.rain_prob_48h_max,
        "et0_mm_per_day": weather.et0_mm_per_day,
        "likelihood_pct": result.likelihood_pct,
        "hint_level": result.hint_level,
    }
    summary_en, summary_ur, summary_source = await gemini_advisor.generate_summaries(ctx)

    response = AnalyzeFarmResponse(
        analysis_id=str(uuid.uuid4()),
        guidance=Guidance(
            likelihood_pct=result.likelihood_pct,
            hint_level=result.hint_level,
            summary_en=summary_en,
            summary_ur=summary_ur,
        ),
        soil=SoilInfo(
            moisture_pct=moisture_pct,
            status=result.status,
            temp_c=weather.soil_temp_c,
            ph=soil.ph,
            texture=soil.soil_class,
            # A cached SoilGrids result is still SoilGrids data, so it reports "soilgrids_live".
            source=soil.source,
        ),
        forecast_7d=weather.forecast_7d,
    )

    # Everything the chat endpoint is allowed to use to answer follow-up questions.
    snapshot = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "crop": crop.model_dump(),
        "guidance": response.guidance.model_dump(),
        "soil": {
            **response.soil.model_dump(),
            "clay_pct": soil.clay_pct,
            "sand_pct": soil.sand_pct,
            "silt_pct": soil.silt_pct,
        },
        "next_48h": {
            "expected_rain_mm": weather.rain_48h_mm,
            "max_rain_probability_pct": weather.rain_prob_48h_max,
            "et0_mm_per_day": weather.et0_mm_per_day,
        },
        "forecast_7d": [d.model_dump() for d in weather.forecast_7d],
        "summary_source": summary_source,
    }
    await get_repository().save_analysis(
        analysis_id=response.analysis_id,
        session_id=req.session_id,
        lat=req.lat,
        lon=req.lon,
        crop_id=crop.id,
        likelihood_pct=result.likelihood_pct,
        hint_level=result.hint_level,
        telemetry_snapshot=snapshot,
    )
    return response


@router.post("/chat", response_model=ChatResponse)
async def chat(req: ChatRequest) -> ChatResponse:
    repo = get_repository()
    record = await repo.get_analysis(req.analysis_id)
    # A mismatched session gets the same 404, so analysis IDs cannot be probed.
    if record is None or (req.session_id and record.get("session_id") != req.session_id):
        raise HTTPException(status_code=404, detail="Analysis not found. Run /api/analyze-farm first.")

    answer, source = await gemini_advisor.answer_question(
        record["telemetry_snapshot"], req.question, req.language
    )
    await repo.save_chat_message(
        analysis_id=req.analysis_id,
        session_id=record["session_id"],
        language=req.language,
        question=req.question,
        answer=answer,
        source=source,
    )
    return ChatResponse(
        analysis_id=req.analysis_id, language=req.language, answer=answer, source=source
    )


@router.get("/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(
        status="ok",
        gemini_configured=gemini_advisor.is_configured(),
        database=get_repository().backend,
    )
