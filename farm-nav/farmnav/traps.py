"""Rule-based Cues & Prompts to prevent players from misinterpreting NASA datasets."""

from typing import Any

from .engine import WeekDecision, compute_thi


def detect_data_traps(
    week_obs: dict[str, Any],
    next_week_forecast_rain_mm: float,
    decision: WeekDecision,
    crop: dict[str, Any],
    livestock: dict[str, Any],
    soil_moisture: float,
    resolution_m: int,
) -> list[dict[str, str]]:
    """Return active educational cues when a player's decision hits a known data misinterpretation trap."""
    traps = []

    if decision.fertilizer == "urea" and next_week_forecast_rain_mm >= 55.0:
        traps.append({
            "id": "nitrogen_leaching",
            "title": "Fertilizer Leaching Risk",
            "message": (
                f"Forecast indicates ~{next_week_forecast_rain_mm:.0f} mm rain next week. "
                "Applying synthetic urea now risks heavy runoff and water pollution."
            ),
        })

    if decision.drain and crop["root_depth_cm"] >= 60 and soil_moisture < 50.0:
        traps.append({
            "id": "smap_surface_depth",
            "title": "SMAP Surface-Depth Trap (5 cm)",
            "message": (
                "SMAP only senses the top ~5 cm of soil after light rain. "
                f"{crop['name']['en']} has {crop['root_depth_cm']} cm roots that still need water!"
            ),
        })

    if decision.irrigate and soil_moisture > 72.0:
        traps.append({
            "id": "over_irrigation",
            "title": "Over-Irrigation Warning",
            "message": "Root-zone moisture is already above 72%; extra irrigation wastes water and lowers sustainability.",
        })

    thi = compute_thi(week_obs["t2m_c"], week_obs["rh_pct"])
    if thi > livestock["thi_comfort_max"] and not decision.cool_livestock:
        traps.append({
            "id": "t2m_vs_barn_thi",
            "title": "T2M 2m vs Livestock Heat Stress",
            "message": (
                f"NASA T2M ({week_obs['t2m_c']}°C) is measured at 2 m height in open air. "
                f"Combined with {week_obs['rh_pct']}% humidity, THI={thi} stresses livestock inside barns."
            ),
        })

    if resolution_m >= 50000:
        traps.append({
            "id": "coarse_resolution",
            "title": "Coarse 50 km Grid Pixel",
            "message": "A 50 km pixel averages rivers, towns, and farms together. Switch the Resolution Lens before trusting absolute values.",
        })

    return traps
