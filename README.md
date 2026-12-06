# Farm with NASA — by Team SIRIUS

**Team SIRIUS · NASA Space Apps Challenge · "NASA Farm Navigators: Using NASA Data Exploration in Agriculture"**

An interactive, kid-friendly, multi-language 3D educational farming simulation powered by **20 years of real NASA Earth observation data (2006–2025)**. Players explore a real satellite world map (`Esri World Imagery` color-coded into **5 global climate zones**), enter a stylized 3D cozy farm (`9 plots · 57 ha`), pair **NASA satellite feeds** with **Ground-Truthing (±3%)** every week, and stress-test **their own actual strategy** across **10 independent historical NASA POWER years (2006–2015)**.

| | |
|---|---|
| 🌐 Live 3D Web Game | [**Play on GitHub Pages**](https://hathanh0619f.github.io/farm-with-nasa/) · [**Quick Demo (`?demo=1`)**](https://hathanh0619f.github.io/farm-with-nasa/game.html?demo=1) |
| 🎮 Frontend Source | [`frontend/`](frontend/) (`index.html` Intro · `home.html` Home · `game.html` 3D Game · `data.html` NASA Data Catalog · `api.html`) |
| 🧪 Simulation & Data Pipeline | [`farm-nav/`](farm-nav/) (`farmnav` Python package + 8 unit & parity tests) |
| 📐 Schemas & Contracts | [`contracts/`](contracts/) |
| 📚 Scientific & Design Docs | [`docs/SPEC_v3.0.md`](docs/SPEC_v3.0.md) · [`docs/METHOD.md`](docs/METHOD.md) · [`docs/VALIDATION.md`](docs/VALIDATION.md) · [`docs/CREDITS.md`](docs/CREDITS.md) · [`docs/AI_DISCLOSURE.md`](docs/AI_DISCLOSURE.md) |
| 🏆 Submission & Team SIRIUS | [`docs/SUBMISSION_SUMMARY.md`](docs/SUBMISSION_SUMMARY.md) · [`docs/TEAM.md`](docs/TEAM.md) · [**Preparation Repo**](https://github.com/hathanh0619f/farm-with-nasa-preparation) |

## Key Features

- **Real Satellite World Map, 10 Curated Global Stations & Live NASA APIs:** Uses `Esri World Imagery` + `World Boundaries & Places` (zoom 2–7 shows 5 color-coded & symbol-tagged climate zones filtered cleanly to landmasses; zoom 8–18 reveals real houses, roads, and farm plots), **10 curated global stations** across 5 climate-group tabs (*Mekong Delta, Central Highlands Dak Lak, Red River Delta Hanoi, Tamale Sahel Ghana, Mildura Australia, Bordeaux France, Iowa USA, Cerrado Brazil, Nile Delta Egypt, Hokkaido Japan*), live **NASA POWER Climatology & Daily API** (`T2M`, `PRECTOTCORR`, `RH2M`, `GWETTOP`, `GWETROOT`, `WS2M`, `ALLSKY_SFC_SW_DWN`) + live Open-Meteo DEM elevation/slope for custom coordinates/GPS, and live **NASA GIBS WMTS** tiles (`MODIS_Terra_NDVI_8Day`, `IMERG_Precipitation_Rate`, `SMAP_L4_Analyzed_Root_Zone_Soil_Moisture`) with offline fallback.
- **4 Game Modes & Dual UI Complexity (Basic / Pro):** *Quick Demo (`?demo=1`)*, *5-Continent Sequential Campaign* (map light-up/fog-of-war & unique stage starts), *Sandbox*, and *Multi-Season 2016–2025 Rotation* (persistent SOM), plus **5-Step Interactive NASA Training**, **Auto-Save** (zero login wall), and a **Basic (Kid-Friendly) / Pro (NASA Data)** display toggle with progressive weekly onboarding.
- **Smallholder (1.8 ha) vs. Commercial (57 ha) Distinct 3D Farms (`Three.js`, bundled locally):**
  - **Smallholder (1.8 ha · 9 × 0.2 ha plots · 420 Coins · 450 m³ water):** Cozy orchard with 3 apple trees, fenced garden patch, small red tool shed, fenced pond with 2 orange trees; higher coarse-satellite uncertainty requiring Ground-Truthing (`±3%`), `1.0×` runoff penalty.
  - **Commercial (57 ha · 9 plots · 500 Coins · 900 m³ water):** White-fenced cow pasture with red-roofed feeding shelter, pale-grey grain silo, secondary red shed & fenced yard, large blue pond with 4 orange trees; `1.6×` nitrogen runoff & over-irrigation penalty.
  - **Dynamic 6–11 Week Crop Cycles, Purchased-Only Livestock & Roofed Barn Shelter:** Each crop runs a realistic 6–11 week season (`?demo=1` starts at Week 7/8 with Rice and `2/6` grazing). Livestock starts at `0/6` with zero animals outside; clicking **🏠 In Barn** shelters every animal inside the roofed red barn; clicking **🌿 Pasture** lets them graze outside.
  - **Visible 3D Farm Structures & Meadow Flowers:** Building `🌾 Mulch` renders straw rows (`-22%` evaporation), `🛡️ Levee` wraps stone-and-grass walls around the 9 plots, `❄️ Barn Cooler` mounts a spinning fan on the barn roof, and clicking open grass plants 3D flowers.
- **Honest NASA Satellite Feed, Causal Weekly Feedback & Non-Spoiler Discovery:**
  - Transparent separation of **Real NASA API observations** (`NASA POWER`, `GIBS WMTS`) vs. **Educational Simulation Models** (modeled `ETc*`, 7-day rain forecast* `±15%`, `MODIS 250 m` vs `HLS 30 m` contrast).
  - **True MODIS 250 m vs HLS 30 m Discovery:** Coarse 250 m blurs all 9 plots without spoiling which plot is stressed — switch to sharp 30 m HLS + NDVI (`+10 Coins` Satellite Detective bonus) and Ground-Truth (`±3%`) before pests spread (`-12%` yield/wk).
  - **Weekly NASA Causal Review:** Every week explains *why* yield, water, or soil changed with explicit NASA numbers (e.g., GPM rainfall vs. urea leaching, ETc vs. irrigation, THI heat stress).
- **4-Pillar Score, Same-Season Benchmark, Reflection Mini-Quiz & 10-Year Stress-Test:**
  - Sustainability Score (`0–100`): **Actual Yield (35%) + Water Saving (20%) + Clean Env (20%) + NASA Data Skill (25%)**. Empirically validated across all 10 stations in [docs/VALIDATION.md](docs/VALIDATION.md) so idle or empty runs cannot farm fake points.
  - **Same-Season Counterfactual Benchmark:** Compares your NASA-guided run directly against **Traditional Blind Farming** on the exact same NASA weather season, plus a **stage-specific NASA Reflection Mini-Quiz**, **5 Season Badges**, **6 Profile Achievements & Leaderboard (with Sync Code)**, **Replay Same Year**, **Print / PDF Export**, **Climate Twin**, and **10-Year Independent Stress-Test (2006–2015)** using real `ALLSKY_SFC_SW_DWN` solar radiation.
- **Fast On-Demand Data Loading, Dual-Mode Web Audio & Full Local Bundling:**
  - Per-station daily NASA POWER shards (`frontend/data/stations/*.json`, ~450 KB each) load on demand with browser caching instead of downloading the full 4.5 MB archive upfront.
  - Unified `🔊 / 🔇` toggle beside the Day/Night button on all pages (`ambient` space pad on Intro/Home/Data/Setup/Report; cozy upbeat `farm` soundtrack + SFX inside the 3D farm).
  - `Three.js` and `Leaflet` bundled locally in `frontend/vendor/` for instant cross-browser loading and zero CDN failures.

## Run Locally & Verify

```bash
# 1. Run Python unit tests & Python↔JS parity QA suite (8/8 tests)
python -m unittest discover -s farm-nav/tests -v
python qa/verify_repo.py

# 2. Launch the web app locally
python -m http.server 8099 --directory frontend
# Open http://localhost:8099/index.html (Intro), /home.html (Home), /game.html (Game), or /game.html?demo=1 (Quick Demo)
```

## License & Credits

Code: [MIT](LICENSE). Data & maps: NASA POWER (2006–2025), NASA GIBS/Worldview, SMAP/Crop-CASMA, GPM IMERG, MOD16 ET, NASADEM, FAO EcoCrop, Esri World Imagery & OpenStreetMap/Leaflet (see [docs/CREDITS.md](docs/CREDITS.md)).
No NASA logos are used, and NASA has not endorsed this project.
