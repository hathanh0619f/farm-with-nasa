"""Fetch real NASA POWER climatology and 2015-2024 seasonal series for 5 continent stations."""

import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

STATIONS = [
    {
        "id": "asia_mekong",
        "continent": {"en": "Asia", "vi": "Chau A"},
        "name": {"en": "Mekong Delta, Vietnam", "vi": "Dong bang song Cuu Long, Viet Nam"},
        "lat": 10.03,
        "lon": 105.78,
        "elevation_m": 2,
        "slope_deg": 0.4,
        "focus_datasets": ["NASA POWER", "GPM IMERG", "SMAP", "NASADEM"],
        "season_start_mmdd": "0601",
        "season_weeks": 12,
        "primary_risk": {"en": "Flooding & Nitrogen Leaching", "vi": "Ngap ung & Rua troi dam"},
        "recommended_crops": ["rice", "maize"],
        "recommended_livestock": ["duck", "zebu"],
        "summary": {
            "en": "Tropical monsoon delta with intense wet-season rainfall and flat low-lying terrain.",
            "vi": "Vung chau tho nhiet doi gio mua, mua lon tap trung va dia hinh bang phang thap."
        },
        "target_revenue_small": 1400,
        "target_revenue_large": 52000
    },
    {
        "id": "europe_andalusia",
        "continent": {"en": "Europe", "vi": "Chau Au"},
        "name": {"en": "Andalusia, Spain", "vi": "Andalusia, Tay Ban Nha"},
        "lat": 37.39,
        "lon": -5.98,
        "elevation_m": 18,
        "slope_deg": 2.1,
        "focus_datasets": ["NASA POWER", "SMAP", "ESI / OpenET", "GIBS"],
        "season_start_mmdd": "0401",
        "season_weeks": 12,
        "primary_risk": {"en": "Flash Drought & Evaporative Stress", "vi": "Han han bat thuong & Cang thang bay hoi"},
        "recommended_crops": ["wheat", "grape"],
        "recommended_livestock": ["sheep", "dairy_cow"],
        "summary": {
            "en": "Mediterranean basin where spring-summer evaporative demand spikes rapidly.",
            "vi": "Vung Dia Trung Hai noi nhu cau bay hoi nuoc tang vot vao cuoi xuan dau he."
        },
        "target_revenue_small": 1500,
        "target_revenue_large": 56000
    },
    {
        "id": "africa_kumasi",
        "continent": {"en": "Africa", "vi": "Chau Phi"},
        "name": {"en": "Kumasi, Ghana (West Africa)", "vi": "Kumasi, Ghana (Tay Phi)"},
        "lat": 6.69,
        "lon": -1.62,
        "elevation_m": 250,
        "slope_deg": 3.2,
        "focus_datasets": ["NASA POWER", "MODIS LST", "SMAP", "GIBS"],
        "season_start_mmdd": "0501",
        "season_weeks": 12,
        "primary_risk": {"en": "Heat Stress (THI) & Dry Spells", "vi": "Stress nhiet vat nuoi (THI) & Kho han xen ke"},
        "recommended_crops": ["cacao", "sorghum"],
        "recommended_livestock": ["goat", "zebu"],
        "summary": {
            "en": "Equatorial agroforestry belt suited for shade-grown cacao and heat-tolerant livestock.",
            "vi": "Vanh dai nong lam xich dao phu hop cacao tan che va vat nuoi chiu nong."
        },
        "target_revenue_small": 1450,
        "target_revenue_large": 50000
    },
    {
        "id": "americas_iowa",
        "continent": {"en": "Americas", "vi": "Chau My"},
        "name": {"en": "Central Plains, Iowa, USA", "vi": "Dong bang Trung Tay, Iowa, My"},
        "lat": 42.03,
        "lon": -93.62,
        "elevation_m": 287,
        "slope_deg": 1.5,
        "focus_datasets": ["NASA POWER", "Landsat/MODIS NDVI (30m vs 375m)", "GPM"],
        "season_start_mmdd": "0515",
        "season_weeks": 12,
        "primary_risk": {"en": "Storm Runoff & Monoculture Soil Loss", "vi": "Mua da/dong loc & Suy thoai dat doc canh"},
        "recommended_crops": ["maize", "soybean"],
        "recommended_livestock": ["beef_cattle", "duck"],
        "summary": {
            "en": "Temperate continental plains ideal for comparing 30m field patches vs 375m pixels.",
            "vi": "Dong bang on doi luc dia ly tuong de so sanh anh 30m voi luoi 375m."
        },
        "target_revenue_small": 1650,
        "target_revenue_large": 62000
    },
    {
        "id": "oceania_adelaide",
        "continent": {"en": "Oceania", "vi": "Chau Dai Duong"},
        "name": {"en": "South Australia Basin", "vi": "Luu vuc Nam Uc"},
        "lat": -34.93,
        "lon": 138.60,
        "elevation_m": 45,
        "slope_deg": 2.8,
        "focus_datasets": ["NASA POWER", "ESI / OpenET", "MODIS LST", "SMAP"],
        "season_start_mmdd": "0901",
        "season_weeks": 12,
        "primary_risk": {"en": "Extreme Dry Heat & Soil Erosion", "vi": "Kho nong cuc doan & Xoi mon dat"},
        "recommended_crops": ["barley", "wheat"],
        "recommended_livestock": ["sheep", "beef_cattle"],
        "summary": {
            "en": "Dry subtropical-temperate zone requiring strict water conservation and mulching.",
            "vi": "Vung can nhiet doi kho doi hoi giu am dat va tuoi nho giot nghiem ngat."
        },
        "target_revenue_small": 1550,
        "target_revenue_large": 58000
    }
]

MONTH_KEYS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "TerraPulse-FarmNavigators/1.0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def aggregate_weeks(daily_params: dict, year: int, mmdd: str, weeks: int) -> list:
    start_month = int(mmdd[:2])
    start_day = int(mmdd[2:])
    start_dt = datetime(year, start_month, start_day)
    all_dates = sorted(daily_params["T2M"].keys())
    start_str = start_dt.strftime("%Y%m%d")
    filtered = [d for d in all_dates if d >= start_str][: weeks * 7]

    weekly = []
    for w in range(weeks):
        chunk = filtered[w * 7 : (w + 1) * 7]
        if not chunk:
            break
        t2m_vals = [daily_params["T2M"][d] for d in chunk if daily_params["T2M"][d] > -900]
        rain_vals = [daily_params["PRECTOTCORR"][d] for d in chunk if daily_params["PRECTOTCORR"][d] > -900]
        rad_vals = [daily_params["ALLSKY_SFC_SW_DWN"][d] for d in chunk if daily_params["ALLSKY_SFC_SW_DWN"][d] > -900]
        rh_vals = [daily_params["RH2M"][d] for d in chunk if daily_params["RH2M"][d] > -900]
        gwet_vals = [daily_params["GWETROOT"][d] for d in chunk if daily_params["GWETROOT"][d] > -900]

        weekly.append({
            "week": w + 1,
            "start_date": chunk[0],
            "t2m_c": round(sum(t2m_vals) / len(t2m_vals), 2) if t2m_vals else 25.0,
            "rain_mm": round(sum(rain_vals), 1) if rain_vals else 0.0,
            "solar_mj_m2": round(sum(rad_vals) / len(rad_vals), 2) if rad_vals else 18.0,
            "rh_pct": round(sum(rh_vals) / len(rh_vals), 1) if rh_vals else 65.0,
            "gwetroot": round(sum(gwet_vals) / len(gwet_vals), 3) if gwet_vals else 0.55,
        })
    return weekly


def main() -> None:
    out = {
        "metadata": {
            "source": "NASA POWER API (AG community)",
            "fetched_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "years": list(range(2015, 2025)),
            "note": "Observed historical satellite/model reanalysis data from NASA POWER; game yields and forecasts are modeled simulations."
        },
        "regions": []
    }

    for st in STATIONS:
        print(f"Fetching {st['id']}...")
        clim_url = (
            "https://power.larc.nasa.gov/api/temporal/climatology/point"
            f"?parameters=T2M,PRECTOTCORR,ALLSKY_SFC_SW_DWN,RH2M&community=AG"
            f"&longitude={st['lon']}&latitude={st['lat']}&format=JSON"
        )
        clim_raw = fetch_json(clim_url)["properties"]["parameter"]
        climatology = {
            "t2m_monthly": [round(clim_raw["T2M"][m], 2) for m in MONTH_KEYS],
            "rain_monthly_mm_day": [round(clim_raw["PRECTOTCORR"][m], 2) for m in MONTH_KEYS],
            "solar_monthly": [round(clim_raw["ALLSKY_SFC_SW_DWN"][m], 2) for m in MONTH_KEYS],
            "rh_monthly": [round(clim_raw["RH2M"][m], 1) for m in MONTH_KEYS],
            "t2m_annual": round(clim_raw["T2M"]["ANN"], 2),
            "rain_annual_mm": round(clim_raw["PRECTOTCORR"]["ANN"] * 365.0, 0),
        }

        daily_url = (
            "https://power.larc.nasa.gov/api/temporal/daily/point"
            f"?parameters=T2M,PRECTOTCORR,ALLSKY_SFC_SW_DWN,RH2M,GWETROOT&community=AG"
            f"&longitude={st['lon']}&latitude={st['lat']}&start=20150101&end=20241231&format=JSON"
        )
        daily_raw = fetch_json(daily_url)["properties"]["parameter"]

        seasons_by_year = {}
        for yr in range(2015, 2025):
            seasons_by_year[str(yr)] = aggregate_weeks(
                daily_raw, yr, st["season_start_mmdd"], st["season_weeks"]
            )

        out["regions"].append({
            **st,
            "power_climatology_url": clim_url,
            "climatology": climatology,
            "seasons_by_year": seasons_by_year,
        })

    dest = Path(__file__).resolve().parents[2] / "frontend" / "data" / "regions.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Saved {dest} ({dest.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
