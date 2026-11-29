"""10-year historical Climate Stress-Test runner using NASA POWER seasonal records."""

from typing import Any

from .engine import SeasonConfig, WeekDecision, simulate_season


def run_ten_year_stress_test(
    seasons_by_year: dict[str, list[dict[str, Any]]],
    crop: dict[str, Any],
    livestock: dict[str, Any],
    decisions: list[WeekDecision],
    config: SeasonConfig,
) -> dict[str, Any]:
    """Replay the same farming strategy across all available historical years (e.g. 2015-2024)."""
    yearly = []
    profitable_years = 0
    baseline_cost = (crop["seed_cost_per_ha_usd"] + 150.0) * (1.0 if config.scale_mode == "smallholder" else 50.0)

    for year in sorted(seasons_by_year.keys()):
        res = simulate_season(seasons_by_year[year], crop, livestock, decisions, config)
        is_profitable = res["final_reward_usd"] > baseline_cost
        if is_profitable:
            profitable_years += 1
        yearly.append({
            "year": year,
            "final_reward_usd": res["final_reward_usd"],
            "sustainability_multiplier": res["sustainability_multiplier"],
            "events_count": len(res["events"]),
            "profitable": is_profitable,
        })

    avg_reward = round(sum(y["final_reward_usd"] for y in yearly) / len(yearly), 2) if yearly else 0.0
    return {
        "years_tested": len(yearly),
        "profitable_years": profitable_years,
        "survival_rate_pct": round(100.0 * profitable_years / len(yearly), 1) if yearly else 0.0,
        "average_reward_usd": avg_reward,
        "yearly": yearly,
    }
