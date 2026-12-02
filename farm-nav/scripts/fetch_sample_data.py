"""Fetch real NASA POWER climatology and 2006-2025 daily records for the 5 Climate Group stations."""

import json
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

STATIONS = [
    {
        "id": "asia_mekong",
        "climate_group": 1,
        "climate_group_name": {"en": "Group 1 · Tropical Wet", "vi": "Nhom 1 · Nhiet doi am"},
        "continent": {"en": "Asia", "vi": "Chau A"},
        "name": {"en": "Mekong Delta (Ca Mau), Vietnam", "vi": "Dong bang song Cuu Long (Ca Mau), Viet Nam"},
        "lat": 9.18,
        "lon": 105.15,
        "elevation_m": 2,
        "slope_deg": 0.4,
        "focus_datasets": ["NASA POWER", "GPM IMERG", "SMAP L3", "NASADEM"],
        "season_start_mmdd": "0601",
        "season_weeks": 12,
        "primary_risk": {"en": "Flooding & Nitrogen Leaching", "vi": "Ngap ung & Rua troi dam"},
        "recommended_crops": ["rice", "soybean"],
        "recommended_flowers": ["marigold", "pollinator_belt"],
        "recommended_livestock": ["duck", "zebu"],
        "summary": {
            "en": "Group 1 Tropical Wet delta (Tmin>=18C, Rain>=1500mm) with monsoon downpours and flat flood-prone terrain.",
            "vi": "Nhom 1 Nhiet doi am (Tmin>=18C, Mua>=1500mm) mua lon gio mua va dia hinh thap de ngap ung."
        },
    },
    {
        "id": "africa_kumasi",
        "climate_group": 2,
        "climate_group_name": {"en": "Group 2 · Tropical Savanna & Hot Semi-Arid", "vi": "Nhom 2 · Xavan & Nong ban kho"},
        "continent": {"en": "Africa", "vi": "Chau Phi"},
        "name": {"en": "Tamale / West Africa Sahel Belt, Ghana", "vi": "Tamale / Vanh dai Sahel Tay Phi, Ghana"},
        "lat": 9.40,
        "lon": -0.84,
        "elevation_m": 250,
        "slope_deg": 3.2,
        "focus_datasets": ["NASA POWER", "MODIS LST", "SMAP L3", "GIBS"],
        "season_start_mmdd": "0501",
        "season_weeks": 12,
        "primary_risk": {"en": "Livestock Heat Stress (THI) & Dry Spells", "vi": "Stress nhiet vat nuoi (THI) & Kho han xen ke"},
        "recommended_crops": ["cacao", "sorghum"],
        "recommended_flowers": ["sunflower", "pollinator_belt"],
        "recommended_livestock": ["goat", "zebu"],
        "summary": {
            "en": "Group 2 Hot Savanna/Semi-Arid belt (Tmin>=18C, 150<=Rain<1500mm) suited for shade cacao and heat-tolerant livestock.",
            "vi": "Nhom 2 Xavan nong ban kho (Tmin>=18C, 150<=Mua<1500mm) phu hop cacao tan che va vat nuoi chiu nong."
        },
    },
    {
        "id": "oceania_mildura",
        "climate_group": 3,
        "climate_group_name": {"en": "Group 3 · Temperate & Subtropical Dryland", "vi": "Nhom 3 · Kho han on hoa & Can nhiet kho"},
        "continent": {"en": "Oceania", "vi": "Chau Dai Duong"},
        "name": {"en": "Mildura, Murray-Darling Basin, Australia", "vi": "Mildura, Luu vuc Murray-Darling, Uc"},
        "lat": -34.18,
        "lon": 142.16,
        "elevation_m": 50,
        "slope_deg": 1.9,
        "focus_datasets": ["NASA POWER", "Global ESI / MOD16", "MODIS LST", "SMAP L3"],
        "season_start_mmdd": "0901",
        "season_weeks": 12,
        "primary_risk": {"en": "Prolonged Drought & Soil Erosion", "vi": "Kho han keo dai & Xoi mon dat"},
        "recommended_crops": ["barley", "wheat"],
        "recommended_flowers": ["sunflower", "pollinator_belt"],
        "recommended_livestock": ["sheep", "beef_cattle"],
        "summary": {
            "en": "Group 3 Dryland zone (Tmin<18C, 150<=Rain<500mm) requiring precision drip and mulching.",
            "vi": "Nhom 3 Kho han (Tmin<18C, 150<=Mua<500mm) doi hoi tuoi nho giot va phu rom giu am."
        },
    },
    {
        "id": "europe_andalusia",
        "climate_group": 4,
        "climate_group_name": {"en": "Group 4 · Temperate & Mediterranean", "vi": "Nhom 4 · On doi & Dia Trung Hai"},
        "continent": {"en": "Europe", "vi": "Chau Au"},
        "name": {"en": "Bordeaux / Aquitaine, France", "vi": "Bordeaux / Aquitaine, Phap"},
        "lat": 44.84,
        "lon": -0.58,
        "elevation_m": 18,
        "slope_deg": 2.1,
        "focus_datasets": ["NASA POWER", "SMAP L3", "Global ESI / MOD16", "GIBS"],
        "season_start_mmdd": "0401",
        "season_weeks": 12,
        "primary_risk": {"en": "Flash Drought & Late Frost", "vi": "Han han ngam & Suong gia muon"},
        "recommended_crops": ["wheat", "grape"],
        "recommended_flowers": ["pollinator_belt", "marigold"],
        "recommended_livestock": ["sheep", "dairy_cow"],
        "summary": {
            "en": "Group 4 Temperate/Mediterranean zone (0<=Tmin<18C, Rain>=500mm) where evaporative stress spikes rapidly.",
            "vi": "Nhom 4 On doi/Dia Trung Hai (0<=Tmin<18C, Mua>=500mm) cang thang bay hoi tang nhanh."
        },
    },
    {
        "id": "americas_iowa",
        "climate_group": 5,
        "climate_group_name": {"en": "Group 5 · Cold Continental & Highland", "vi": "Nhom 5 · Luc dia lanh & Nui cao"},
        "continent": {"en": "Americas", "vi": "Chau My"},
        "name": {"en": "Central Plains, Iowa, USA (Monoculture Scenario)", "vi": "Dong bang Trung Tay, Iowa, My (Kich ban Doc canh)"},
        "lat": 42.03,
        "lon": -93.62,
        "elevation_m": 287,
        "slope_deg": 1.5,
        "focus_datasets": ["NASA POWER", "HLS/Landsat 30m vs VIIRS 375m NDVI", "GPM"],
        "season_start_mmdd": "0515",
        "season_weeks": 12,
        "primary_risk": {"en": "Storm Runoff & Monoculture Soil Loss", "vi": "Mua da/dong loc & Suy thoai dat doc canh"},
        "recommended_crops": ["maize", "soybean"],
        "recommended_flowers": ["sunflower", "pollinator_belt"],
        "recommended_livestock": ["beef_cattle", "duck"],
        "summary": {
            "en": "Group 5 Cold Continental plains (Tmin<0C, Rain>=500mm) with strict spring planting windows and 30m vs 375m NDVI resolution.",
            "vi": "Nhóm 5 Lục địa lạnh (Tmin<0°C, Mưa>=500mm) có cửa sổ gieo vụ xuân và so sánh NDVI 30m vs 375m."
        },
    },
    {
        "id": "vietnam_central_highlands",
        "climate_group": 1,
        "climate_group_name": {"en": "Group 1 · Tropical Wet", "vi": "Nhóm 1 · Nhiệt đới ẩm"},
        "continent": {"en": "Asia", "vi": "Châu Á"},
        "name": {"en": "Central Highlands (Dak Lak), Vietnam", "vi": "Tây Nguyên (Đắk Lắk), Việt Nam"},
        "lat": 12.68,
        "lon": 108.05,
        "elevation_m": 536,
        "slope_deg": 4.2,
        "focus_datasets": ["NASA POWER", "GPM IMERG", "NASADEM", "SMAP L3"],
        "season_start_mmdd": "0501",
        "season_weeks": 12,
        "primary_risk": {"en": "Slope Erosion & Dry-Season Coffee Stress", "vi": "Xói mòn đất dốc & Hạn mùa khô cà phê"},
        "recommended_crops": ["coffee", "cacao"],
        "recommended_flowers": ["pollinator_belt", "marigold"],
        "recommended_livestock": ["goat", "beef_cattle"],
        "summary": {
            "en": "Group 1 Tropical highland basalt plateau with high slope erosion risk during monsoon and strong dry-season wind evaporation.",
            "vi": "Nhóm 1 Cao nguyên bazan nhiệt đới, độ dốc lớn dễ rửa trôi mùa mưa và gió khô mạnh đầu vụ."
        },
    },
    {
        "id": "vietnam_red_river_delta",
        "climate_group": 4,
        "climate_group_name": {"en": "Group 4 · Temperate & Subtropical Humid", "vi": "Nhóm 4 · Cận nhiệt ẩm & Ôn đới"},
        "continent": {"en": "Asia", "vi": "Châu Á"},
        "name": {"en": "Red River Delta (Hanoi), Vietnam", "vi": "Đồng bằng sông Hồng (Hà Nội), Việt Nam"},
        "lat": 21.03,
        "lon": 105.85,
        "elevation_m": 12,
        "slope_deg": 0.6,
        "focus_datasets": ["NASA POWER", "GPM IMERG", "HLS 30m", "SMAP L3"],
        "season_start_mmdd": "0301",
        "season_weeks": 12,
        "primary_risk": {"en": "Monsoon Flooding & Spring Cold Snaps", "vi": "Mưa lớn úng ngập & Rét muộn đầu xuân"},
        "recommended_crops": ["rice", "maize"],
        "recommended_flowers": ["marigold", "sunflower"],
        "recommended_livestock": ["duck", "dairy_cow"],
        "summary": {
            "en": "Group 4 Subtropical humid river delta with cool spring planting windows and intense summer monsoon downpours.",
            "vi": "Nhóm 4 Đồng bằng cận nhiệt ẩm có vụ xuân mát mẻ và mưa lớn tập trung cuối vụ."
        },
    },
    {
        "id": "south_america_cerrado",
        "climate_group": 2,
        "climate_group_name": {"en": "Group 2 · Tropical Savanna & Hot Semi-Arid", "vi": "Nhóm 2 · Xavan & Nóng bán khô"},
        "continent": {"en": "South America", "vi": "Nam Mỹ"},
        "name": {"en": "Cerrado Plateau (Goiás), Brazil", "vi": "Cao nguyên Cerrado (Goiás), Brazil"},
        "lat": -16.68,
        "lon": -49.26,
        "elevation_m": 749,
        "slope_deg": 2.4,
        "focus_datasets": ["NASA POWER", "MODIS NDVI", "SMAP L3", "GIBS"],
        "season_start_mmdd": "1015",
        "season_weeks": 12,
        "primary_risk": {"en": "Savanna Dry Spells & Soil Carbon Loss", "vi": "Hạn giữa vụ Xavan & Suy giảm mùn đất"},
        "recommended_crops": ["soybean", "maize"],
        "recommended_flowers": ["sunflower", "pollinator_belt"],
        "recommended_livestock": ["beef_cattle", "zebu"],
        "summary": {
            "en": "Group 2 Tropical Savanna breadbasket in the Southern Hemisphere where soybean rotation restores soil organic matter.",
            "vi": "Nhóm 2 Vựa nông sản Xavan Nam bán cầu, nơi luân canh đậu tương giúp phục hồi chất hữu cơ đất."
        },
    },
    {
        "id": "africa_nile_delta",
        "climate_group": 3,
        "climate_group_name": {"en": "Group 3 · Temperate & Subtropical Dryland", "vi": "Nhóm 3 · Khô hạn ôn hòa & Cận nhiệt khô"},
        "continent": {"en": "Africa", "vi": "Châu Phi"},
        "name": {"en": "Nile Delta (Tanta), Egypt", "vi": "Đồng bằng sông Nile (Tanta), Ai Cập"},
        "lat": 30.79,
        "lon": 31.00,
        "elevation_m": 11,
        "slope_deg": 0.3,
        "focus_datasets": ["NASA POWER", "OpenET / MOD16", "SMAP L3", "MODIS LST"],
        "season_start_mmdd": "0401",
        "season_weeks": 12,
        "primary_risk": {"en": "Extreme Aridity & Irrigation Salinity", "vi": "Khô hạn cực đoan & Mặn hóa do tưới tràn"},
        "recommended_crops": ["cotton", "wheat"],
        "recommended_flowers": ["sunflower", "pollinator_belt"],
        "recommended_livestock": ["sheep", "goat"],
        "summary": {
            "en": "Group 3 Hyper-arid irrigated river delta where almost zero rain makes ETc-guided drip irrigation essential.",
            "vi": "Nhóm 3 Đồng bằng khô hạn gần như không mưa, bắt buộc quản lý quỹ nước theo nhu cầu bốc thoát hơi ETc."
        },
    },
    {
        "id": "asia_hokkaido",
        "climate_group": 5,
        "climate_group_name": {"en": "Group 5 · Cold Continental & Highland", "vi": "Nhóm 5 · Lục địa lạnh & Núi cao"},
        "continent": {"en": "Asia", "vi": "Châu Á"},
        "name": {"en": "Tokachi Plains, Hokkaido, Japan", "vi": "Đồng bằng Tokachi, Hokkaido, Nhật Bản"},
        "lat": 42.92,
        "lon": 143.20,
        "elevation_m": 45,
        "slope_deg": 1.3,
        "focus_datasets": ["NASA POWER", "HLS 30m", "SMAP L3", "GPM IMERG"],
        "season_start_mmdd": "0515",
        "season_weeks": 12,
        "primary_risk": {"en": "Short GDD Window & Cool-Season Frost", "vi": "Cửa sổ tích ôn GDD ngắn & Sương giá lạnh"},
        "recommended_crops": ["potato", "wheat"],
        "recommended_flowers": ["pollinator_belt", "marigold"],
        "recommended_livestock": ["dairy_cow", "sheep"],
        "summary": {
            "en": "Group 5 Cool northern plain with short growing degree-day windows requiring frost-tolerant crops and dairy circularity.",
            "vi": "Nhóm 5 Đồng bằng phương Bắc lạnh có tích ôn ngắn, phù hợp khoai tây, lúa mì và bò sữa tuần hoàn."
        },
    }
]

MONTH_KEYS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "FarmWithNASA/2.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8"))


def clean_val(v: float, default: float) -> float:
    return default if v is None or v <= -900 else round(float(v), 2)


def aggregate_weeks(daily_params: dict, year: int, mmdd: str, weeks: int) -> list:
    start_str = f"{year}{mmdd}"
    all_dates = sorted(daily_params["T2M"].keys())
    filtered = [d for d in all_dates if d >= start_str][: weeks * 7]

    weekly = []
    for w in range(weeks):
        chunk = filtered[w * 7 : (w + 1) * 7]
        if not chunk:
            break
        t2m_vals = [daily_params["T2M"][d] for d in chunk if daily_params["T2M"][d] > -900]
        rain_vals = [daily_params["PRECTOTCORR"][d] for d in chunk if daily_params["PRECTOTCORR"][d] > -900]
        rh_vals = [daily_params["RH2M"][d] for d in chunk if daily_params["RH2M"][d] > -900]
        gwet_vals = [daily_params["GWETROOT"][d] for d in chunk if daily_params["GWETROOT"][d] > -900]
        ws_vals = [daily_params["WS2M"][d] for d in chunk if "WS2M" in daily_params and daily_params["WS2M"][d] > -900]
        solar_vals = [daily_params["ALLSKY_SFC_SW_DWN"][d] for d in chunk if "ALLSKY_SFC_SW_DWN" in daily_params and daily_params["ALLSKY_SFC_SW_DWN"][d] > -900]

        weekly.append({
            "week": w + 1,
            "start_date": chunk[0],
            "t2m_c": round(sum(t2m_vals) / len(t2m_vals), 2) if t2m_vals else 25.0,
            "rain_mm": round(sum(rain_vals), 1) if rain_vals else 0.0,
            "solar_mj_m2": round(sum(solar_vals) / len(solar_vals), 2) if solar_vals else 18.0,
            "rh_pct": round(sum(rh_vals) / len(rh_vals), 1) if rh_vals else 65.0,
            "gwetroot": round(sum(gwet_vals) / len(gwet_vals), 3) if gwet_vals else 0.55,
            "ws2m_ms": round(sum(ws_vals) / len(ws_vals), 2) if ws_vals else 2.2,
        })
    return weekly


def main() -> None:
    root_data = Path(__file__).resolve().parents[2] / "frontend" / "data"
    root_data.mkdir(parents=True, exist_ok=True)

    regions_out = {
        "metadata": {
            "source": "NASA POWER API (AG community)",
            "fetched_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "play_timeline": "2016-01-01 to 2025-12-31",
            "stress_test_timeline": "2006-01-01 to 2015-12-31",
            "note": "Real observed/reanalysis NASA POWER records; game yields and noisy forecasts are modeled simulations."
        },
        "regions": []
    }
    daily_bundle = {"metadata": regions_out["metadata"], "stations": {}}

    for st in STATIONS:
        print(f"Fetching {st['id']}...")
        clim_url = (
            "https://power.larc.nasa.gov/api/temporal/climatology/point"
            f"?parameters=T2M,PRECTOTCORR,ALLSKY_SFC_SW_DWN,RH2M,WS2M&community=AG"
            f"&longitude={st['lon']}&latitude={st['lat']}&format=JSON"
        )
        clim_raw = fetch_json(clim_url)["properties"]["parameter"]
        t_monthly = [round(clim_raw["T2M"][m], 2) for m in MONTH_KEYS]
        climatology = {
            "t2m_monthly": t_monthly,
            "t2m_min_month": min(t_monthly),
            "t2m_max_month": max(t_monthly),
            "rain_monthly_mm_day": [round(clim_raw["PRECTOTCORR"][m], 2) for m in MONTH_KEYS],
            "solar_monthly": [round(clim_raw["ALLSKY_SFC_SW_DWN"][m], 2) for m in MONTH_KEYS],
            "rh_monthly": [round(clim_raw["RH2M"][m], 1) for m in MONTH_KEYS],
            "ws2m_monthly": [round(clim_raw["WS2M"][m], 2) for m in MONTH_KEYS],
            "t2m_annual": round(clim_raw["T2M"]["ANN"], 2),
            "rain_annual_mm": round(clim_raw["PRECTOTCORR"]["ANN"] * 365.0, 1),
            "ws2m_annual_ms": round(clim_raw["WS2M"]["ANN"], 2),
        }

        daily_url = (
            "https://power.larc.nasa.gov/api/temporal/daily/point"
            f"?parameters=T2M,T2M_MAX,T2M_MIN,PRECTOTCORR,RH2M,GWETTOP,GWETROOT,WS2M,ALLSKY_SFC_SW_DWN&community=AG"
            f"&longitude={st['lon']}&latitude={st['lat']}&start=20060101&end=20251231&format=JSON"
        )
        dp = fetch_json(daily_url)["properties"]["parameter"]

        seasons_by_year = {}
        for yr in range(2016, 2026):
            seasons_by_year[str(yr)] = aggregate_weeks(dp, yr, st["season_start_mmdd"], st["season_weeks"])

        dates = sorted(dp["T2M"].keys())
        # Compact daily tuple: [YYYYMMDD, t2m, tmax, tmin, rain_mm, rh_pct, gwettop, gwetroot, ws2m_ms, solar_mj]
        compact_days = [
            [
                d,
                clean_val(dp["T2M"][d], 25.0),
                clean_val(dp["T2M_MAX"][d], 30.0),
                clean_val(dp["T2M_MIN"][d], 20.0),
                clean_val(dp["PRECTOTCORR"][d], 0.0),
                clean_val(dp["RH2M"][d], 65.0),
                clean_val(dp["GWETTOP"][d], 0.5),
                clean_val(dp["GWETROOT"][d], 0.55),
                clean_val(dp["WS2M"][d], 2.2),
                clean_val(dp["ALLSKY_SFC_SW_DWN"][d], 18.0),
            ]
            for d in dates
        ]
        daily_bundle["stations"][st["id"]] = compact_days

        regions_out["regions"].append({
            **st,
            "power_climatology_url": clim_url,
            "climatology": climatology,
            "seasons_by_year": seasons_by_year,
        })

    reg_path = root_data / "regions.json"
    reg_path.write_text(json.dumps(regions_out, ensure_ascii=False, indent=2), encoding="utf-8")

    daily_path = root_data / "daily_2006_2025.json"
    daily_path.write_text(json.dumps(daily_bundle, separators=(",", ":")), encoding="utf-8")
    print(f"Saved {reg_path} ({reg_path.stat().st_size} bytes) and {daily_path} ({daily_path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
