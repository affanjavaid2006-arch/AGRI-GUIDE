"""Loaders for the static JSON config files (validated once, cached)."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Optional

from models.schemas import CropOut

_DIR = Path(__file__).parent


@lru_cache(maxsize=1)
def load_crops() -> list[CropOut]:
    raw = json.loads((_DIR / "crops.json").read_text(encoding="utf-8"))
    return [CropOut(**c) for c in raw["crops"]]


def get_crop(crop_id: str) -> Optional[CropOut]:
    for crop in load_crops():
        if crop.id == crop_id:
            return crop
    return None


@lru_cache(maxsize=1)
def load_regions() -> list[dict]:
    raw = json.loads((_DIR / "regional_soil_fallback.json").read_text(encoding="utf-8"))
    return raw["zones"]
