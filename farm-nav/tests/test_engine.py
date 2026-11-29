"""Automated unit tests for TerraPulse farm simulation engine and NASA data handling."""

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "farm-nav"))

from farmnav import (  # noqa: E402
    climate_twin,
    compute_thi,
    compute_uncertainty_band,
    detect_data_traps,
    evaluate_suitability,
    resolution_meters_for_level,
    run_ten_year_stress_test,
    simulate_season,
)
from farmnav.engine import SeasonConfig, WeekDecision  # noqa: E402


class TerraPulseEngineTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.profiles = json.loads((ROOT / "frontend" / "data" / "profiles.json").read_text(encoding="utf-8"))
        cls.regions = json.loads((ROOT / "frontend" / "data" / "regions.json").read_text(encoding="utf-8"))["regions"]
        cls.crops = {c["id"]: c for c in cls.profiles["crops"]}
        cls.livestock = {l["id"]: l for l in cls.profiles["livestock"]}
        cls.reg_map = {r["id"]: r for r in cls.regions}

    def test_regions_have_10_years_real_power_data(self) -> None:
        self.assertEqual(len(self.regions), 5)
        for reg in self.regions:
            self.assertEqual(len(reg["climatology"]["t2m_monthly"]), 12)
            self.assertEqual(len(reg["seasons_by_year"]), 10)
            self.assertEqual(len(reg["seasons_by_year"]["2022"]), 12)

    def test_thi_calculation(self) -> None:
        # 32 C at 80% RH produces severe heat stress (> 84)
        thi = compute_thi(32.0, 80.0)
        self.assertGreater(thi, 84.0)
        # Cool dry air is comfortable (< 72)
        self.assertLess(compute_thi(18.0, 50.0), 72.0)

    def test_uncertainty_decreases_with_finer_resolution_and_larger_farm(self) -> None:
        u_50km_small = compute_uncertainty_band(1.0, resolution_meters_for_level(1))
        u_375m_small = compute_uncertainty_band(1.0, resolution_meters_for_level(2))
        u_30m_small = compute_uncertainty_band(1.0, resolution_meters_for_level(3))
        u_50km_large = compute_uncertainty_band(50.0, resolution_meters_for_level(1))
        self.assertGreater(u_50km_small, u_375m_small)
        self.assertGreater(u_375m_small, u_30m_small)
        self.assertGreater(u_50km_small, u_50km_large)

    def test_urea_before_heavy_rain_triggers_pollution_and_lower_multiplier(self) -> None:
        mekong = self.reg_map["asia_mekong"]
        weeks = mekong["seasons_by_year"]["2022"]
        # Find a rainy week >= 60 mm or force one for deterministic check
        rainy_weeks = [dict(w) for w in weeks]
        rainy_weeks[5]["rain_mm"] = 95.0

        bad_decisions = [WeekDecision(fertilizer="urea") if i == 5 else WeekDecision() for i in range(12)]
        good_decisions = [WeekDecision(fertilizer="organic") if i == 5 else WeekDecision() for i in range(12)]

        bad_res = simulate_season(rainy_weeks, self.crops["rice"], self.livestock["duck"], bad_decisions, SeasonConfig("commercial"))
        good_res = simulate_season(rainy_weeks, self.crops["rice"], self.livestock["duck"], good_decisions, SeasonConfig("commercial"))

        self.assertGreater(bad_res["final_pollution"], good_res["final_pollution"])
        self.assertGreater(good_res["sustainability_multiplier"], bad_res["sustainability_multiplier"])

    def test_data_traps_fire_on_smap_and_leaching(self) -> None:
        traps = detect_data_traps(
            week_obs={"t2m_c": 33.0, "rh_pct": 82.0},
            next_week_forecast_rain_mm=85.0,
            decision=WeekDecision(drain=True, fertilizer="urea"),
            crop=self.crops["maize"],
            livestock=self.livestock["dairy_cow"],
            soil_moisture=40.0,
            resolution_m=50000,
        )
        ids = {t["id"] for t in traps}
        self.assertIn("nitrogen_leaching", ids)
        self.assertIn("smap_surface_depth", ids)
        self.assertIn("t2m_vs_barn_thi", ids)
        self.assertIn("coarse_resolution", ids)

    def test_suitability_prefers_cacao_in_west_africa_over_temperate_dairy(self) -> None:
        kumasi = self.reg_map["africa_kumasi"]["climatology"]
        s_cacao = evaluate_suitability(kumasi, self.crops["cacao"], self.livestock["goat"])
        s_dairy = evaluate_suitability(kumasi, self.crops["wheat"], self.livestock["dairy_cow"])
        self.assertGreater(s_cacao["crop_score"], s_dairy["crop_score"])
        self.assertGreater(s_cacao["livestock_score"], s_dairy["livestock_score"])

    def test_climate_twin_and_ten_year_stress_test(self) -> None:
        mekong = self.reg_map["asia_mekong"]
        twin = climate_twin(mekong["climatology"], self.regions, exclude_id="asia_mekong")
        self.assertIsNotNone(twin)
        self.assertEqual(twin["region"]["id"], "africa_kumasi")

        decisions = [WeekDecision(fertilizer="organic") if i % 3 == 0 else WeekDecision() for i in range(12)]
        stress = run_ten_year_stress_test(
            mekong["seasons_by_year"],
            self.crops["rice"],
            self.livestock["duck"],
            decisions,
            SeasonConfig("smallholder", has_drainage=True),
        )
        self.assertEqual(stress["years_tested"], 10)
        self.assertGreaterEqual(stress["survival_rate_pct"], 80.0)


if __name__ == "__main__":
    unittest.main()
