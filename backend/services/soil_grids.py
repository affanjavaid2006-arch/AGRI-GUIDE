"""ISRIC SoilGrids client with a cache, a strict 4 s timeout and a regional fallback.

`fetch_soil` never raises: any failure (timeout, 429, 5xx, bad payload, null values over
water/urban pixels) results in a regional estimate with source "regional_fallback".
"""
from __future__ import annotations

import asyncio
import logging
import math
import re
from dataclasses import dataclass
from typing import Optional

import httpx

from config import load_regions
from models.schemas import SoilSource

logger = logging.getLogger(__name__)

SOILGRIDS_URL = "https://rest.isric.org/soilgrids/v2.0/properties/query"
PROPERTIES = ["clay", "sand", "silt", "phh2o"]
DEPTHS = ["0-5cm", "5-15cm"]
TIMEOUT_S = 4.0
CACHE_MAX = 2000


@dataclass(frozen=True)
class SoilData:
    clay_pct: float
    sand_pct: float
    silt_pct: float
    ph: float
    soil_class: str
    source: SoilSource


# (round(lat, 2), round(lon, 2)) -> SoilData. Only live results are cached, so a
# fallback is retried on the next request.
soil_cache: dict[tuple[float, float], SoilData] = {}


# ------------------------------------------------------------------- classification
def usda_texture(sand: float, silt: float, clay: float) -> str:
    """USDA texture class from sand/silt/clay percentages."""
    if silt + 1.5 * clay < 15:
        return "Sand"
    if silt + 1.5 * clay >= 15 and silt + 2 * clay < 30:
        return "Loamy Sand"
    if (7 <= clay < 20 and sand > 52 and silt + 2 * clay >= 30) or (
        clay < 7 and silt < 50 and silt + 2 * clay >= 30
    ):
        return "Sandy Loam"
    if 7 <= clay < 27 and 28 <= silt < 50 and sand <= 52:
        return "Loam"
    if (silt >= 50 and 12 <= clay < 27) or (50 <= silt < 80 and clay < 12):
        return "Silt Loam"
    if silt >= 80 and clay < 12:
        return "Silt"
    if 20 <= clay < 35 and silt < 28 and sand > 45:
        return "Sandy Clay Loam"
    if 27 <= clay < 40 and 20 < sand <= 45:
        return "Clay Loam"
    if 27 <= clay < 40 and sand <= 20:
        return "Silty Clay Loam"
    if clay >= 35 and sand > 45:
        return "Sandy Clay"
    if clay >= 40 and silt >= 40:
        return "Silty Clay"
    if clay >= 40 and sand <= 45 and silt < 40:
        return "Clay"
    return "Loam"


# ----------------------------------------------------------------- regional fallback
def classify_region(lat: float, lon: float) -> dict:
    """Pick the agro-ecological zone whose nearest anchor city is closest."""
    best_zone: Optional[dict] = None
    best_d = math.inf
    for zone in load_regions():
        for a in zone["anchors"]:
            dlat = lat - a["lat"]
            dlon = (lon - a["lon"]) * math.cos(math.radians((lat + a["lat"]) / 2))
            d = dlat * dlat + dlon * dlon
            if d < best_d:
                best_d, best_zone = d, zone
    assert best_zone is not None
    return best_zone


def regional_fallback(lat: float, lon: float) -> SoilData:
    s = classify_region(lat, lon)["soil"]
    return SoilData(
        clay_pct=float(s["clay_pct"]),
        sand_pct=float(s["sand_pct"]),
        silt_pct=float(s["silt_pct"]),
        ph=float(s["ph"]),
        soil_class=s["soil_class"],
        source="regional_fallback",
    )


# ------------------------------------------------------------------- live SoilGrids
def _depth_thickness(label: str) -> float:
    m = re.match(r"(\d+)-(\d+)cm", label or "")
    return float(int(m.group(2)) - int(m.group(1))) if m else 1.0


def parse_soilgrids(payload: dict) -> dict[str, float]:
    """Thickness-weighted mean per property, converted to % (texture) and pH units."""
    layers = (payload.get("properties") or {}).get("layers") or []
    out: dict[str, float] = {}
    for layer in layers:
        name = layer.get("name")
        if name not in PROPERTIES:
            continue
        factor = float((layer.get("unit_measure") or {}).get("d_factor") or 10)
        total = weight = 0.0
        for depth in layer.get("depths") or []:
            mean = (depth.get("values") or {}).get("mean")
            if mean is None:
                continue
            w = _depth_thickness(depth.get("label", ""))
            total += (float(mean) / factor) * w  # g/kg -> %, pH*10 -> pH
            weight += w
        if weight:
            out[name] = total / weight
    return out


def build_soil_data(values: dict[str, float], lat: float, lon: float) -> SoilData:
    if not all(k in values for k in ("clay", "sand", "silt")):
        raise ValueError("SoilGrids returned no texture values for this pixel")
    clay, sand, silt = values["clay"], values["sand"], values["silt"]
    total = clay + sand + silt
    if not 50 <= total <= 150:
        raise ValueError(f"implausible texture sum {total:.1f}")
    clay, sand, silt = (v * 100.0 / total for v in (clay, sand, silt))
    ph = values.get("phh2o")
    if ph is None:  # texture is live but pH missing: borrow the regional pH
        ph = float(classify_region(lat, lon)["soil"]["ph"])
    return SoilData(
        clay_pct=round(clay, 1),
        sand_pct=round(sand, 1),
        silt_pct=round(silt, 1),
        ph=round(ph, 1),
        soil_class=usda_texture(sand, silt, clay),
        source="soilgrids_live",
    )


async def _query_soilgrids(
    lat: float, lon: float, client: Optional[httpx.AsyncClient]
) -> SoilData:
    params = {
        "lat": lat,
        "lon": lon,
        "property": PROPERTIES,
        "depth": DEPTHS,
        "value": "mean",
    }
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=TIMEOUT_S)
    try:
        resp = await client.get(SOILGRIDS_URL, params=params)
        resp.raise_for_status()
        return build_soil_data(parse_soilgrids(resp.json()), lat, lon)
    finally:
        if own_client:
            await client.aclose()


async def fetch_soil(
    lat: float, lon: float, client: Optional[httpx.AsyncClient] = None
) -> SoilData:
    key = (round(lat, 2), round(lon, 2))
    cached = soil_cache.get(key)
    if cached is not None:
        return cached
    try:
        # wait_for enforces a hard wall-clock limit; httpx's own timeout is per-phase.
        data = await asyncio.wait_for(_query_soilgrids(lat, lon, client), timeout=TIMEOUT_S)
    except Exception as exc:  # noqa: BLE001 - this function must never raise
        logger.warning("SoilGrids unavailable (%r); using regional fallback", exc)
        return regional_fallback(lat, lon)
    if len(soil_cache) >= CACHE_MAX:
        soil_cache.pop(next(iter(soil_cache)))  # drop the oldest entry
    soil_cache[key] = data
    return data
