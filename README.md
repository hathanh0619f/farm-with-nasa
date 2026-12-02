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

## Key Features (v3.1 Final)

- **Real Satellite World Map, Polygon Land Mask & Live NASA APIs:** Uses `Esri World Imagery` + `World Boundaries & Places` (zoom 2 shows 5 color-coded climate zones filtered cleanly to landmasses; zoom 8–18 reveals real houses, roads, and farm plots), 5 curated stations (*Mekong Delta, Tamale Sahel Ghana, Mildura Australia, Bordeaux France, Iowa USA*), live **NASA POWER Climatology & Daily API** for custom coordinates/GPS, and live **NASA GIBS WMTS** tiles (`MODIS_Terra_NDVI_8Day`, `IMERG_Precipitation_Rate`, `SMAP_L4_Analyzed_Root_Zone_Soil_Moisture`) with offline fallback.
- **Smallholder (1.8 ha) vs. Commercial (57 ha) Distinct 3D Farms (`Three.js`, bundled locally):**
  - **Smallholder (1.8 ha · 420 Coins · 450 m³ water):** Cozy orchard with 3 apple trees, fenced garden patch, small red tool shed, fenced pond with 2 orange trees; higher coarse-satellite uncertainty requiring Ground-Truthing (`±3%`), `1.0×` runoff penalty.
  - **Commercial (57 ha · 500 Coins · 900 m³ water):** White-fenced cow pasture with red-roofed feeding shelter, pale-grey grain silo, secondary red shed & fenced yard, large blue pond with 4 orange trees; `1.6×` nitrogen runoff & over-irrigation penalty.
  - **Purchased-Only Livestock & Roofed Barn Shelter:** Starts at `0/6` with zero animals outside (`?demo=1` starts with `2/6` grazing). Clicking **🏠 In Barn** shelters every animal inside the roofed red barn; clicking **🌿 Pasture** lets them graze outside.
  - **Visible 3D Farm Structures & Meadow Flowers:** Building `🌾 Mulch` renders straw rows (`-22%` evaporation), `🛡️ Levee` wraps stone-and-grass walls around the 9 plots, `❄️ Barn Cooler` mounts a spinning fan on the barn roof, and clicking open grass plants 3D flowers.
- **Honest NASA Satellite Feed & Non-Spoiler Discovery:**
  - Transparent separation of **Real NASA API observations** (`NASA POWER`, `GIBS WMTS`) vs. **Educational Simulation Models** (modeled `ETc*`, 7-day rain forecast* `±15%`, `MODIS 250 m` vs `HLS 30 m` contrast).
  - **True MODIS 250 m vs HLS 30 m Discovery:** Coarse 250 m blurs all 9 plots without spoiling which plot is stressed — switch to sharp 30 m HLS + NDVI (`+10 Coins` Satellite Detective bonus) and Ground-Truth (`±3%`) before pests spread (`-12%` yield/wk).
- **4-Pillar Score, Same-Season Benchmark, Reflection Mini-Quiz & 10-Year Stress-Test:**
  - Sustainability Score (`0–100`): **Actual Yield (35%) + Water Saving (20%) + Clean Env (20%) + NASA Data Skill (25%)**. Idle or empty runs cannot farm fake points.
  - **Same-Season Counterfactual Benchmark:** Compares your NASA-guided run directly against **Traditional Blind Farming** on the exact same NASA weather season, plus a **1-Question NASA Reflection Mini-Quiz**, **Replay Same Year**, **Print / PDF Export**, 5 Badges, **Climate Twin**, and **10-Year Independent Stress-Test (2006–2015)** using real `ALLSKY_SFC_SW_DWN` solar radiation.
- **Dual-Mode Web Audio & Full Local Bundling:**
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
