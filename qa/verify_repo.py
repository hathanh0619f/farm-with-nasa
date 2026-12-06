"""End-to-end repository QA verification: data integrity, Python tests, and Python-vs-JS parity."""

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "farm-nav"))

from farmnav.climate import classify_climate_group, tile_area_ha  # noqa: E402
from farmnav.engine import SeasonConfig, WeekDecision, simulate_season  # noqa: E402


def verify_data_files() -> tuple[dict, dict]:
    profiles = json.loads((ROOT / "frontend" / "data" / "profiles.json").read_text(encoding="utf-8"))
    regions = json.loads((ROOT / "frontend" / "data" / "regions.json").read_text(encoding="utf-8"))
    daily = json.loads((ROOT / "frontend" / "data" / "daily_2006_2025.json").read_text(encoding="utf-8"))

    assert len(profiles["crops"]) >= 8, "Expected at least 8 crops"
    assert len(profiles["flowers"]) >= 3, "Expected at least 3 ecological flowers"
    assert len(profiles["livestock"]) >= 6, "Expected at least 6 livestock profiles"
    assert len(regions["regions"]) >= 10, f"Expected at least 10 global stations, got {len(regions['regions'])}"
    for r in regions["regions"]:
        assert len(r["seasons_by_year"]) == 10, f"Expected 10 years for {r['id']}"
        assert len(daily["stations"][r["id"]]) == 7305, f"Expected 7305 daily records (2006-2025) for {r['id']}"
        assert len(daily["stations"][r["id"]][0]) >= 10, f"Expected 10-tuple (incl. WS2M & Solar) for {r['id']}"
        shard_path = ROOT / "frontend" / "data" / "stations" / f"{r['id']}.json"
        assert shard_path.exists(), f"Missing per-station shard: {shard_path}"
        shard = json.loads(shard_path.read_text(encoding="utf-8"))
        assert len(shard["rows"]) == 7305, f"Expected 7305 rows in shard {shard_path.name}"
        for yr, weeks in r["seasons_by_year"].items():
            assert len(weeks) == 12, f"Expected 12 weeks for {r['id']} {yr}"
    print(f"[OK] JSON data integrity verified ({len(regions['regions'])} global stations + 10 on-demand shards x 7,305 daily NASA POWER records incl. WS2M & Solar).")
    return profiles, regions


def verify_python_js_parity(profiles: dict, regions: dict) -> None:
    mekong = next(r for r in regions["regions"] if r["id"] == "asia_mekong")
    rice = next(c for c in profiles["crops"] if c["id"] == "rice")
    duck = next(l for l in profiles["livestock"] if l["id"] == "duck")
    weeks = mekong["seasons_by_year"]["2022"]

    decisions = [WeekDecision(irrigate=(i == 4), fertilizer=("organic" if i % 4 == 0 else "none")) for i in range(12)]
    py_res = simulate_season(weeks, rice, duck, decisions, SeasonConfig("smallholder", has_drainage=True))
    py_group = classify_climate_group(
        mekong["climatology"]["t2m_min_month"],
        mekong["climatology"]["t2m_max_month"],
        mekong["climatology"]["rain_annual_mm"],
    )["group"]
    py_total_ha = sum(tile_area_ha(k) for k in range(1, 26))

    js_script = f"""
    import {{ classifyClimateGroup, tileAreaHa, stepWeek, finalizeSeason }} from './frontend/sim-core.js';
    const weeks = {json.dumps(weeks)};
    const crop = {json.dumps(rice)};
    const livestock = {json.dumps(duck)};
    const clim = {json.dumps(mekong["climatology"])};
    const config = {{ scaleMode: 'smallholder', hasDrainage: true, hasDrip: false, hasMulch: false, hasShelter: false }};
    let st = {{ soilMoisture: 55, soilHealth: 82, pollution: 0, waterEfficiency: 90, gdd: 0, yieldFactor: 1, livestockFactor: 1, cashUsd: 1200, events: [] }};
    weeks.forEach((w, i) => {{
      const dec = {{ irrigate: i === 4, drain: false, fertilizer: i % 4 === 0 ? 'organic' : 'none', coolLivestock: false }};
      st = stepWeek(st, w, i, dec, crop, livestock, config);
    }});
    const fin = finalizeSeason(st, crop, livestock, config);
    const grp = classifyClimateGroup(clim.t2m_min_month, clim.t2m_max_month, clim.rain_annual_mm).group;
    let totalHa = 0;
    for (let k = 1; k <= 25; k++) totalHa += tileAreaHa(k);
    console.log(JSON.stringify({{ cropKg: fin.cropKg, finalReward: fin.finalReward, grp, totalHa }}));
    """
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_script],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    js_res = json.loads(proc.stdout.strip())
    assert abs(py_res["crop_kg"] - js_res["cropKg"]) < 0.2, f"Mismatch cropKg: {py_res['crop_kg']} vs {js_res['cropKg']}"
    assert abs(py_res["final_reward_usd"] - js_res["finalReward"]) < 1.0, f"Mismatch reward: {py_res['final_reward_usd']} vs {js_res['finalReward']}"
    assert py_group == js_res["grp"]
    assert py_total_ha == js_res["totalHa"] == 57
    print(f"[OK] Python vs JS parity verified (crop_kg={py_res['crop_kg']}, reward=${py_res['final_reward_usd']}, group={py_group}, grid={py_total_ha}ha).")


def verify_v2_modules() -> None:
    js_test = """
    import { TutorialEngine } from './frontend/tutorial-engine.js';
    import { CAMPAIGN_STAGES } from './frontend/campaign-config.js';
    import { buildClimatePassport } from './frontend/climate-passport.js';
    const tut = new TutorialEngine();
    const wrong = tut.submitAction('KEEP_MODIS');
    if (wrong.ok) throw new Error('Expected wrong action to fail');
    for (const act of ['SOI_HLS_30M', 'THAM_DONG', 'TUOI_0MM', 'VE_CHUONG', 'HOAN_THANH']) {
      const r = tut.submitAction(act);
      if (!r.ok) throw new Error('Expected action ' + act + ' to succeed');
    }
    if (!tut.completed || tut.resources.coins !== 430) throw new Error('Tutorial state mismatch');
    if (CAMPAIGN_STAGES.length !== 5) throw new Error('Expected 5 campaign stages');
    const pp = buildClimatePassport({ t2m_annual: 27.5, rain_annual_mm: 1900, ws2m_annual_ms: 3.6, rh_monthly: [80] }, 5, 0.5, { crops: [] });
    if (pp.hazards.length < 2) throw new Error('Expected multiple hazards detected');
    console.log('V2_MODULES_OK');
    """
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_test],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    assert "V2_MODULES_OK" in proc.stdout, proc.stdout
    print("[OK] Edition 2 JS modules verified (TutorialEngine 5 steps, 5-Continent Campaign, Climate Passport).")


def main() -> None:
    profiles, regions = verify_data_files()
    subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "farm-nav/tests", "-v"], cwd=ROOT, check=True)
    verify_python_js_parity(profiles, regions)
    verify_v2_modules()
    subprocess.run([sys.executable, "farm-nav/scripts/validate_scoring.py"], cwd=ROOT, check=True)
    for js_file in sorted((ROOT / "frontend").glob("*.js")):
        subprocess.run(["node", "--check", str(js_file)], cwd=ROOT, check=True)
    print("[OK] All frontend ES modules passed Node syntax checks.")
    print("[PASS] All QA checks passed.")


if __name__ == "__main__":
    main()
