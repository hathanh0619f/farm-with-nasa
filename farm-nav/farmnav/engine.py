"""Deterministic 12-week seasonal simulation for TerraPulse: Farm Navigators."""

from dataclasses import dataclass, field
from typing import Any


def compute_thi(temp_c: float, rh_pct: float) -> float:
    """Compute Temperature-Humidity Index (Thom, 1959) for livestock heat stress."""
    return round((1.8 * temp_c + 32.0) - (0.55 - 0.0055 * rh_pct) * (1.8 * temp_c - 26.0), 1)


def evaluate_suitability(
    climatology: dict[str, Any],
    crop: dict[str, Any],
    livestock: dict[str, Any],
) -> dict[str, Any]:
    """Score crop and livestock climate suitability against FAO EcoCrop-inspired thresholds."""
    t_ann = climatology["t2m_annual"]
    rain_ann = climatology["rain_annual_mm"]
    opt_lo, opt_hi = crop["temp_opt_c"]
    if opt_lo <= t_ann <= opt_hi:
        temp_score = 100.0
    else:
        dist = min(abs(t_ann - opt_lo), abs(t_ann - opt_hi))
        temp_score = max(15.0, 100.0 - dist * 9.0)

    r_lo, r_hi = crop["rain_season_mm"]
    season_est_rain = rain_ann * 0.45
    if r_lo <= season_est_rain <= r_hi:
        rain_score = 100.0
    else:
        r_dist = (r_lo - season_est_rain) if season_est_rain < r_lo else (season_est_rain - r_hi)
        rain_score = max(20.0, 100.0 - (r_dist / 15.0))

    crop_score = round(0.6 * temp_score + 0.4 * rain_score)

    hot_months = sum(
        1 for t, rh in zip(climatology["t2m_monthly"], climatology["rh_monthly"])
        if compute_thi(t, rh) > livestock["thi_comfort_max"]
    )
    livestock_score = max(25, round(100 - hot_months * 6.5))
    return {"crop_score": crop_score, "livestock_score": livestock_score}


@dataclass
class SeasonConfig:
    scale_mode: str  # "smallholder" (1 ha) or "commercial" (50 ha)
    has_drainage: bool = False
    has_drip: bool = False
    has_mulch: bool = False
    has_shelter: bool = False


@dataclass
class WeekDecision:
    irrigate: bool = False
    drain: bool = False
    fertilizer: str = "none"  # "none" | "urea" | "organic"
    cool_livestock: bool = False


@dataclass
class SeasonState:
    week: int = 1
    soil_moisture: float = 55.0
    soil_health: float = 82.0
    pollution: float = 0.0
    water_efficiency: float = 90.0
    gdd_accumulated: float = 0.0
    yield_factor: float = 1.0
    livestock_factor: float = 1.0
    cash_usd: float = 1200.0
    events: list[str] = field(default_factory=list)


def simulate_season(
    weekly_weather: list[dict[str, Any]],
    crop: dict[str, Any],
    livestock: dict[str, Any],
    decisions: list[WeekDecision],
    config: SeasonConfig,
) -> dict[str, Any]:
    """Run a deterministic 12-week seasonal simulation from NASA POWER weekly records."""
    area_ha = 1.0 if config.scale_mode == "smallholder" else 50.0
    penalty_mult = 1.0 if config.scale_mode == "smallholder" else 1.6
    state = SeasonState(cash_usd=1200.0 if config.scale_mode == "smallholder" else 18000.0)
    state.cash_usd -= crop["seed_cost_per_ha_usd"] * area_ha

    weekly_logs = []
    for idx, w in enumerate(weekly_weather):
        dec = decisions[idx] if idx < len(decisions) else WeekDecision()
        week_num = w["week"]

        # 1. Growing Degree Days (GDD)
        daily_gdd = max(0.0, w["t2m_c"] - crop["gdd_base_c"]) * 7.0
        state.gdd_accumulated += daily_gdd

        # 2. Soil moisture water balance
        evap_mm = max(8.0, (w["solar_mj_m2"] * 1.15) + max(0.0, w["t2m_c"] - 18.0) * 0.7)
        if config.has_mulch:
            evap_mm *= 0.80

        irrig_mm = 0.0
        if dec.irrigate:
            irrig_mm = 32.0 if config.has_drip else 45.0
            cost = (15.0 if config.has_drip else 25.0) * area_ha
            state.cash_usd -= cost
            if state.soil_moisture > 68.0:
                state.water_efficiency = max(20.0, state.water_efficiency - 10.0 * penalty_mult)

        drain_mm = 28.0 if dec.drain else 0.0
        if dec.drain:
            state.cash_usd -= 15.0 * area_ha

        rain_eff = w["rain_mm"] * (0.78 if config.has_drainage and w["rain_mm"] > 60.0 else 1.0)
        delta_m = (rain_eff + irrig_mm - evap_mm - drain_mm) * 0.45
        state.soil_moisture = max(12.0, min(98.0, state.soil_moisture + delta_m))
        # Pull gently toward observed NASA GWETROOT baseline
        state.soil_moisture = round(0.8 * state.soil_moisture + 0.2 * (w["gwetroot"] * 100.0), 1)

        # 3. Crop drought & flood response weighted by growth stage sensitivity
        sens_list = crop["drought_sensitivity_by_week"]
        sens = sens_list[min(idx, len(sens_list) - 1)]
        if state.soil_moisture < 35.0:
            loss = (35.0 - state.soil_moisture) * 0.008 * sens
            state.yield_factor = max(0.25, state.yield_factor - loss)
            state.events.append(f"W{week_num}: Drought stress at sensitivity {sens}")
        elif state.soil_moisture > 85.0 and not crop["flood_tolerant"]:
            flood_loss = 0.04 if config.has_drainage else 0.09
            state.yield_factor = max(0.25, state.yield_factor - flood_loss)
            state.events.append(f"W{week_num}: Waterlogging reduced root oxygen")

        # 4. Fertilization, leaching & circular organic loop
        if dec.fertilizer == "urea":
            state.cash_usd -= 40.0 * area_ha
            if w["rain_mm"] >= 60.0:
                leach = (18.0 if not config.has_drainage else 9.0) * penalty_mult
                state.pollution = min(100.0, state.pollution + leach)
                state.soil_health = max(20.0, state.soil_health - 3.5)
                state.events.append(f"W{week_num}: Heavy rain ({w['rain_mm']} mm) leached urea runoff")
            else:
                state.yield_factor = min(1.30, state.yield_factor + 0.05)
                state.soil_health = max(20.0, state.soil_health - 1.0)
        elif dec.fertilizer == "organic":
            state.soil_health = min(100.0, state.soil_health + livestock["organic_manure_bonus"] * 0.6)
            state.yield_factor = min(1.28, state.yield_factor + 0.025)

        if crop.get("soil_n_bonus"):
            state.soil_health = min(100.0, state.soil_health + crop["soil_n_bonus"] * 0.15)

        # 5. Livestock THI heat stress
        thi = compute_thi(w["t2m_c"], w["rh_pct"])
        if thi > livestock["thi_comfort_max"]:
            if dec.cool_livestock:
                state.cash_usd -= 12.0 * area_ha
                state.water_efficiency = max(25.0, state.water_efficiency - 2.0)
            else:
                sev = 0.06 if config.has_shelter else 0.11
                if thi >= livestock["thi_severe"]:
                    sev *= 1.5
                state.livestock_factor = max(0.35, state.livestock_factor - sev)
                state.events.append(f"W{week_num}: Livestock heat stress THI={thi}")

        weekly_logs.append({
            "week": week_num,
            "soil_moisture": state.soil_moisture,
            "soil_health": round(state.soil_health, 1),
            "pollution": round(state.pollution, 1),
            "thi": thi,
            "gdd": round(state.gdd_accumulated, 0),
        })

    maturity_ratio = min(1.05, max(0.6, state.gdd_accumulated / crop["gdd_maturity"]))
    crop_kg = round(crop["base_yield_kg_per_ha"] * area_ha * state.yield_factor * maturity_ratio, 1)
    crop_rev = crop_kg * crop["price_per_kg_usd"]
    livestock_rev = livestock["base_output_usd_per_ha"] * area_ha * state.livestock_factor
    gross_revenue = round(crop_rev + livestock_rev, 2)

    clean_water_score = max(0.0, 100.0 - state.pollution)
    sust_score = 0.35 * state.water_efficiency + 0.35 * state.soil_health + 0.30 * clean_water_score
    sust_multiplier = round(0.5 + (sust_score / 100.0), 3)
    sust_multiplier = max(0.5, min(1.5, sust_multiplier))

    final_reward = round(gross_revenue * sust_multiplier, 2)
    return {
        "area_ha": area_ha,
        "crop_kg": crop_kg,
        "gross_revenue_usd": gross_revenue,
        "sustainability_score": round(sust_score, 1),
        "sustainability_multiplier": sust_multiplier,
        "final_reward_usd": final_reward,
        "final_soil_health": round(state.soil_health, 1),
        "final_pollution": round(state.pollution, 1),
        "water_efficiency": round(state.water_efficiency, 1),
        "events": state.events,
        "weekly_logs": weekly_logs,
    }
