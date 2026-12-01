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

## Key Features (v3.0 Final)

- **Real Satellite World Map + 5 Global Climate Zones:** Uses `Esri World Imagery` + `World Boundaries & Places` (zoom 2 shows all 5 color-coded climate zones globally; zoom 8–18 reveals real houses, roads, and farm plots) plus 5 curated stations (*Mekong Delta, Tamale Sahel Ghana, Mildura Australia, Bordeaux France, Iowa USA*) and GPS lookup.
- **Interactive Cozy 3D Farm (`Three.js`, bundled locally):**
  - Starts with **9 empty plots (57 ha)** and **500 Coins** (no login wall). Players pick **1 crop** in-game to sow across all 9 plots (6–11 week maturity cycle). Leaving all 9 plots empty warns on Week-End and scores **0 / 100** after 7 weeks.
  - **Visible 3D Farm Structures:** Building `🌾 Mulch` renders golden straw rows (`-22%` evaporation), `🛡️ Levee` wraps raised stone-and-grass walls around the 9 plots (flood protection), and `❄️ Barn Cooler` mounts a spinning fan on the red barn roof!
  - **3D Meadow Flowers:** Click open meadow grass outside the field (never the farmhouse!) to plant 3D marigolds, sunflowers, or native blooms.
- **NASA Satellite Feed & Weekly Water-Balance Gameplay:**
  - **MOD16 ETc vs GPM 7-day Forecast (±15%)** against a **fixed 900 m³ seasonal water budget** — over-irrigating during rain causes root hypoxia (`-8%` yield); skipping dry weeks causes drought stress (`-14%`).
  - **HLS 30 m vs MODIS 250 m & SMAP 5 cm Ground-Truthing:** Switch from blurred 250 m to sharp 30 m NDVI to spot localized stressed plots and cure them before pests spread (`-12%` yield/wk).
  - **Satellite Detective Bonus (`+10 Coins`):** Actively inspecting satellite layers before ending the week earns research coins and boosts the **NASA Data Skill** score.
  - **Last-Week Review & Alerts:** Every week shows concrete `✅` good decisions and `⚠️` mistakes at the top of the right NASA panel.
- **Honest 4-Pillar Scoring, 5 Badges, Climate Twin & Real 10-Year Stress-Test:**
  - Sustainability Score (`0–100`): **Actual Yield (35%) + Water Saving (20%) + Clean Env (20%) + NASA Data Skill (25%)**. Idle or empty runs cannot farm fake points.
  - Unlocks **5 NASA Space Farmer Badges**, shows your **NASA Climate Twin** (`findClimateTwin`), and replays **your exact chosen crop, structures, and weekly decisions** across 10 independent NASA POWER years (**2006–2015**).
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
