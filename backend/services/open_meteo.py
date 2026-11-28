"""Async Open-Meteo client: root-zone soil moisture, soil temperature, ET0, rain, 7-day forecast."""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

import httpx

from models.schemas import ForecastDay

logger = logging.getLogger(__name__)

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY_VARS = [
    "soil_moisture_3_to_9cm",
    "soil_moisture_9_to_27cm",
    "soil_temperature_6cm",
    "et0_fao_evapotranspiration",
    "precipitation_probability",
    "precipitation",
]
DAILY_VARS = [
    "precipitation_sum",
    "precipitation_probability_max",
    "et0_fao_evapotranspiration",
    "temperature_2m_max",
]
TIMEOUT = httpx.Timeout(10.0, connect=5.0)
RETRIES = 2  # extra attempts after the first one
WINDOW_HOURS = 48


class WeatherUnavailableError(Exception):
    """Open-Meteo could not provide usable data for this location."""


@dataclass(frozen=True)
class WeatherSnapshot:
    root_moisture: float  # m3/m3 for the crop's root layer, current hour
    soil_temp_c: Optional[float]
    rain_48h_mm: float
    rain_prob_48h_max: int  # percent
    et0_mm_per_day: float  # mean over the next 48 h
    forecast_7d: list[ForecastDay]


# ------------------------------------------------------------------ parsing helpers
def _at(series: list, i: int):
    return series[i] if 0 <= i < len(series) else None


def _nearest_value(series: list, idx: int, spread: int = 6) -> Optional[float]:
    """Value at idx, or the closest non-null hour within +/- `spread` hours."""
    for d in range(spread + 1):
        for i in (idx - d, idx + d):
            v = _at(series, i)
            if v is not None:
                return float(v)
    return None


def _current_index(times: list[str], utc_offset_seconds: int) -> int:
    """Index of the current local hour in Open-Meteo's local-time hourly axis."""
    local_now = datetime.now(timezone.utc) + timedelta(seconds=utc_offset_seconds)
    key = local_now.strftime("%Y-%m-%dT%H:00")
    try:
        return times.index(key)
    except ValueError:
        idx = 0
        for i, t in enumerate(times):  # ISO strings sort chronologically
            if t <= key:
                idx = i
            else:
                break
        return idx


def parse_weather(payload: dict, root_layer: str) -> WeatherSnapshot:
    hourly = payload.get("hourly") or {}
    daily = payload.get("daily") or {}
    times = hourly.get("time") or []
    if not times:
        raise WeatherUnavailableError("Open-Meteo returned no hourly data")

    idx = _current_index(times, int(payload.get("utc_offset_seconds") or 0))

    moisture = _nearest_value(hourly.get(root_layer) or [], idx)
    if moisture is None:
        raise WeatherUnavailableError("No soil moisture data available for this location")
    soil_temp = _nearest_value(hourly.get("soil_temperature_6cm") or [], idx)

    window = range(idx, min(idx + WINDOW_HOURS, len(times)))
    precip = hourly.get("precipitation") or []
    prob = hourly.get("precipitation_probability") or []
    et0_h = hourly.get("et0_fao_evapotranspiration") or []

    rain_mm = sum(_at(precip, i) or 0.0 for i in window)
    probs = [p for p in (_at(prob, i) for i in window) if p is not None]
    et0_vals = [e for e in (_at(et0_h, i) for i in window) if e is not None]

    if et0_vals:
        et0_per_day = sum(et0_vals) / (len(et0_vals) / 24.0)
    else:  # fall back to today's daily figure
        et0_per_day = float(_at(daily.get("et0_fao_evapotranspiration") or [], 0) or 0.0)

    d_prob = daily.get("precipitation_probability_max") or []
    d_rain = daily.get("precipitation_sum") or []
    d_et0 = daily.get("et0_fao_evapotranspiration") or []
    d_tmax = daily.get("temperature_2m_max") or []
    forecast = [
        ForecastDay(
            date=day,
            rain_prob=int(round(_at(d_prob, i) or 0)),
            rain_mm=round(float(_at(d_rain, i) or 0.0), 1),
            et0_mm=round(float(_at(d_et0, i) or 0.0), 1),
            temp_max_c=round(float(_at(d_tmax, i) or 0.0), 1),
        )
        for i, day in enumerate((daily.get("time") or [])[:7])
    ]

    return WeatherSnapshot(
        root_moisture=moisture,
        soil_temp_c=round(soil_temp, 1) if soil_temp is not None else None,
        rain_48h_mm=round(rain_mm, 1),
        rain_prob_48h_max=int(round(max(probs))) if probs else 0,
        et0_mm_per_day=round(et0_per_day, 2),
        forecast_7d=forecast,
    )


# ------------------------------------------------------------------------ HTTP call
async def _get_json(params: dict, client: Optional[httpx.AsyncClient]) -> dict:
    own_client = client is None
    client = client or httpx.AsyncClient(timeout=TIMEOUT)
    last_exc: Optional[Exception] = None
    try:
        for attempt in range(RETRIES + 1):
            try:
                resp = await client.get(OPEN_METEO_URL, params=params)
                if resp.status_code == 400:  # bad parameters: retrying will not help
                    reason = ""
                    try:
                        reason = resp.json().get("reason", "")
                    except ValueError:
                        pass
                    raise WeatherUnavailableError(f"Open-Meteo rejected the request: {reason}")
                resp.raise_for_status()
                return resp.json()
            except WeatherUnavailableError:
                raise
            except (httpx.HTTPError, ValueError) as exc:
                last_exc = exc
                status = getattr(getattr(exc, "response", None), "status_code", None)
                if status is not None and status < 500 and status != 429:
                    break
                logger.warning("Open-Meteo attempt %d failed: %r", attempt + 1, exc)
                if attempt < RETRIES:
                    await asyncio.sleep(0.5 * (attempt + 1))
        raise WeatherUnavailableError(f"Open-Meteo is unreachable: {last_exc!r}")
    finally:
        if own_client:
            await client.aclose()


async def fetch_weather(
    lat: float,
    lon: float,
    root_layer: str,
    client: Optional[httpx.AsyncClient] = None,
) -> WeatherSnapshot:
    params = {
        "latitude": lat,
        "longitude": lon,
        "timezone": "auto",
        "forecast_days": 7,
        "hourly": ",".join(HOURLY_VARS),
        "daily": ",".join(DAILY_VARS),
    }
    payload = await _get_json(params, client)
    return parse_weather(payload, root_layer)
