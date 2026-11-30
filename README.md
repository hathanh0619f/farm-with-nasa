# Farm with NASA

**NASA Space Apps Challenge · Challenge "NASA Farm Navigators: Using NASA Data Exploration in Agriculture"**

An interactive, bilingual (English / Vietnamese) educational farming game powered by **real NASA Earth observation datasets**. Players farm a 12-week compressed season at **their own real location** or across **5 continent climate stations**, manage irrigation, fertilization, and livestock heat stress, learn to spot **satellite data limitations**, and stress-test their strategy across **10 years of historical NASA POWER weather**.

| | |
|---|---|
| 🎮 Playable Web Game | [`frontend/`](frontend/) (`index.html` Opening Page · `home.html` Home · `game.html` 4-step game; GitHub Pages ready) |
| 🧪 Simulation & Data Pipeline | [`farm-nav/`](farm-nav/) (`farmnav` Python package + unit tests) |
| 📐 Schemas & Contracts | [`contracts/`](contracts/) |
| 📚 Methodology & Validation | [`docs/METHOD.md`](docs/METHOD.md) · [`docs/VALIDATION.md`](docs/VALIDATION.md) |

## What it does

- **Local Navigator + 5-Continent Campaign:** Geolocation or click anywhere on the world map to pull a **20-year NASA POWER Climate Passport**, or progress through 5 representative stations (*Mekong Delta, Andalusia, Kumasi West Africa, Iowa Plains, South Australia*).
- **Smallholder vs. Commercial Contexts:** Avoids a "one-size-fits-all" model by contrasting **1 ha smallholders** (high pixel-scale uncertainty at 50 km, low capital) against **50 ha commercial farms** (stricter runoff & water-waste penalties).
- **Resolution Lens & Uncertainty Band:** Slide between `50 km` (NASA POWER), `375 m` (MODIS/VIIRS), and `30 m` (Landsat/HLS) to see how spatial resolution alters uncertainty on a real map.
- **Active "Data Misinterpretation Traps" (Cues & Prompts):** Rule-based cues warn players right before they fall for common pitfalls (e.g. mistaking SMAP's 5 cm surface moisture for deep-root water, confusing 2 m `T2M` air temperature with barn THI heat stress, or applying urea before heavy rainfall).
- **10-Year Climate Time Machine:** Replay the exact same weekly strategy across **2015–2024 real NASA POWER data** (including El Niño / drought / flood years) to distinguish lucky seasons from truly resilient practices.

## How it works

```mermaid
flowchart LR
  A[NASA Open Data<br/>POWER · GIBS · GPM<br/>SMAP · ESI · NASADEM] --> B[farm-nav<br/>Python fetch & simulation]
  B --> C[frontend/data/<br/>Pre-fetched 2015-2024 JSON]
  A -->|Live API + localStorage cache| D[frontend/<br/>Interactive Web Game]
  C --> D
```

1. **`farm-nav`** fetches real `NASA POWER` climatology and 2015–2024 daily series (`T2M`, `PRECTOTCORR`, `ALLSKY_SFC_SW_DWN`, `RH2M`, `GWETROOT`), runs deterministic agronomic & sustainability checks, and powers automated tests.
2. **`frontend/`** serves a zero-build web game with **Leaflet + NASA GIBS** layers, live NASA POWER lookup for custom coordinates, an interactive 2.5D farm grid, and a client-side mirror (`sim-core.js`) of the verified simulation engine.

## NASA data used

| Source | Used for | Known Limitations Taught In-Game |
|---|---|---|
| **[NASA POWER API](https://power.larc.nasa.gov/)** | Climatology & 2015–2024 daily weather (`T2M`, `PRECTOTCORR`, `ALLSKY_SFC_SW_DWN`, `RH2M`, `GWETROOT`) | ~50 km grid cell; `T2M` is at 2 m height; 2–3 day latency (observations, not forecasts) |
| **[NASA GIBS / Worldview](https://worldview.earthdata.nasa.gov/)** | Interactive satellite map overlays (MODIS NDVI, GPM IMERG, SMAP) | Visual observation layers with latency; not direct per-field sensor telemetry |
| **[SMAP](https://nassgeo.csiss.gmu.edu/CropCASMA/) & [GPM](https://www.earthdata.nasa.gov/learn/pathfinders/agricultural-and-water-resources-data-pathfinder)** | Surface soil moisture & extreme rainfall context across continent scenarios | SMAP senses only ~5 cm topsoil; deep-rooted crops require root-zone tracking |
| **[ESI / OpenET](https://www.earthdata.nasa.gov/topics/human-dimensions/heat) & MODIS LST** | Early drought / evaporative stress awareness in Europe & Oceania scenarios | Measures canopy/evaporative stress rather than predicting storms |
| **[NASADEM / SRTM](https://www.earthdata.nasa.gov/learn/backgrounders)** | Elevation and slope context for runoff and waterlogging risk | Local micro-topography matters within coarse weather grids |

## How it meets the judging criteria

| Criterion | Our answer |
|---|---|
| **Impact** | Serves smallholders, students, and commercial planners alike. Teaches water/fertilizer conservation, soil health, and climate risk management across 10 real historical years. |
| **Creativity** | Turns satellite **data limitations** into core gameplay (*Resolution Lens*, *Uncertainty Band*, *Data Misinterpretation Traps*), paired with a *10-Year Climate Time Machine* and *Climate Twin* explorer. |
| **Validity** | Grounded in FAO EcoCrop thresholds, Growing Degree Days (GDD), and Thom (1959) THI livestock stress equations, verified on **real 2015–2024 NASA POWER observations** with automated Python/JS parity tests. Transparently separates NASA observations from modeled simulations. |
| **Relevance** | Directly fulfills every core challenge objective (irrigation, fertilization, livestock management, conservation, non-scientist accessibility, and avoiding surface-level or one-size-fits-all simulation). |
| **Presentation** | Instant zero-build web demo playable in English or Vietnamese, clean split-view UI, built-in Science Dictionary, and concise documentation. |

## Repository

| Folder | Contents |
|---|---|
| [`frontend/`](frontend/) | Playable static web game ([README](frontend/README.md)) |
| [`farm-nav/`](farm-nav/) | Python simulation engine, NASA POWER fetcher & unit tests ([README](farm-nav/README.md)) |
| [`contracts/`](contracts/) | JSON Schemas for crop/livestock profiles and regional datasets |
| [`docs/`](docs/) | Scientific methodology, validation notes, credits, and AI disclosure |
| [`qa/`](qa/) | End-to-end repository and Python/JS parity verification ([README](qa/README.md)) |

## Run it locally

```bash
# 1. Run Python unit tests & QA checks (Python >= 3.10)
python -m unittest discover -s farm-nav/tests -v
python qa/verify_repo.py

# 2. Launch the opening page, homepage & playable web game
cd frontend && python -m http.server 8080
# Open http://localhost:8080 (opening page), http://localhost:8080/home.html (home), or http://localhost:8080/game.html (game)
```

## AI use

The team defined the game concept, selected the NASA Space Apps challenge, verified agronomic formulas, and reviewed all outputs. AI assistants contributed to drafting the simulation modules, UI prototype, tests, and documentation (see [docs/AI_DISCLOSURE.md](docs/AI_DISCLOSURE.md)). All weather records in `frontend/data/regions.json` come directly from `power.larc.nasa.gov`.

## License & credits

Code: [MIT](LICENSE). Data & references: NASA POWER, NASA GIBS/Worldview, FAO EcoCrop, OpenStreetMap/Leaflet (see [docs/CREDITS.md](docs/CREDITS.md)).
No NASA logos are used, and NASA has not endorsed this project.

Team workflow: [AGENTS.md](AGENTS.md) · [GEMINI.md](GEMINI.md) · [HANDOFF.md](HANDOFF.md)
