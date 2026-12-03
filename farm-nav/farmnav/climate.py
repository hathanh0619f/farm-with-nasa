"""Climate passport helpers, 5-group decision tree, 5x5 Fog-of-War geometry, and climate twin matching."""

import math
from typing import Any


def classify_climate_group(t_min_c: float, t_max_c: float, rain_annual_mm: float) -> dict[str, Any]:
    """Classify any coordinate into 1 non-overlapping Climate Group (Step 0 + Groups 1..5)."""
    if t_max_c < 10.0 or rain_annual_mm < 150.0:
        return {"group": 0, "code": "unsuitable", "en": "Step 0 · Unsuitable for Farming", "vi": "Bước 0 · Không canh tác được"}
    if t_min_c >= 18.0:
        if rain_annual_mm >= 1500.0:
            return {"group": 1, "code": "tropical_wet", "en": "Group 1 · Tropical Wet", "vi": "Nhóm 1 · Nhiệt đới ẩm"}
        return {"group": 2, "code": "savanna_semiarid", "en": "Group 2 · Savanna & Hot Semi-Arid", "vi": "Nhóm 2 · Xavan & Nóng bán khô"}
    if rain_annual_mm < 500.0:
        return {"group": 3, "code": "temperate_dryland", "en": "Group 3 · Temperate/Subtropical Dryland", "vi": "Nhóm 3 · Khô hạn ôn hòa & Cận nhiệt khô"}
    if t_min_c >= 0.0:
        return {"group": 4, "code": "temperate_med", "en": "Group 4 · Temperate & Mediterranean", "vi": "Nhóm 4 · Ôn đới & Địa Trung Hải"}
    return {"group": 5, "code": "cold_continental", "en": "Group 5 · Cold Continental & Highland", "vi": "Nhóm 5 · Lục địa lạnh & Núi cao"}


def tile_area_ha(tile_num: int) -> int:
    """Center #1 = 1 ha, Ring 1 (#2..#9) = 1 ha each (9 ha), Ring 2 (#10..#25) = 3 ha each (57 ha total)."""
    if not 1 <= tile_num <= 25:
        raise ValueError(f"Tile number must be 1..25, got {tile_num}")
    return 1 if tile_num <= 9 else 3


def tile_unlock_cost(tile_num: int) -> int:
    """Standardized Coin cost to unlock tile k (1..25)."""
    if tile_num == 1:
        return 0
    if 2 <= tile_num <= 9:
        return 400 + 50 * (tile_num - 2)
    if 10 <= tile_num <= 25:
        return 1200 + 150 * (tile_num - 10)
    raise ValueError(f"Tile number must be 1..25, got {tile_num}")


def resolution_meters_for_level(level: int) -> int:
    """Map UI Resolution Lens level (1..3) to spatial pixel size in meters."""
    mapping = {1: 50000, 2: 375, 3: 30}
    if level not in mapping:
        raise ValueError(f"Unsupported resolution level: {level}")
    return mapping[level]


def compute_uncertainty_band(farm_area_ha: float, resolution_m: int) -> float:
    """Estimate relative uncertainty (%) from scale mismatch between pixel size and farm size."""
    if farm_area_ha <= 0 or resolution_m <= 0:
        raise ValueError("farm_area_ha and resolution_m must be positive")
    pixel_ha = (resolution_m * resolution_m) / 10000.0
    ratio = max(1.0, pixel_ha / farm_area_ha)
    band = min(24.0, 2.0 + 2.2 * math.log10(ratio))
    return round(band, 1)


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = math.sqrt(sum(x * x for x in a))
    norm_b = math.sqrt(sum(y * y for y in b))
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (norm_a * norm_b)


def climate_twin(
    target_clim: dict[str, Any],
    candidates: list[dict[str, Any]],
    exclude_id: str | None = None,
) -> dict[str, Any] | None:
    """Find the closest climate twin among candidate stations using monthly T2M and rain vectors."""
    t_vec = target_clim["t2m_monthly"] + [r * 3.0 for r in target_clim["rain_monthly_mm_day"]]
    best = None
    best_sim = -1.0
    for cand in candidates:
        if exclude_id and cand["id"] == exclude_id:
            continue
        c_clim = cand["climatology"]
        c_vec = c_clim["t2m_monthly"] + [r * 3.0 for r in c_clim["rain_monthly_mm_day"]]
        sim = _cosine_similarity(t_vec, c_vec)
        if sim > best_sim:
            best_sim = sim
            best = {"region": cand, "similarity": round(sim, 4)}
    return best
