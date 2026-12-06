# HANDOFF — Farm with NASA (Team SIRIUS · Final Unified Release)

- **Status:** Complete, QA-verified (**8/8** Python unit tests + Python↔JS parity + 10-station NASA POWER data integrity + new ES modules verified via `qa/verify_repo.py`, 0 JS syntax errors across all ES modules).
- **Git Checkpoint:** Previous baseline preserved as Git tag `v3.0-ban1` before consolidating the unified final release into `farm-with-nasa/`.
- **Entry Points (`frontend/`):**
  - `index.html` — Animated Intro page with SIRIUS brand, Day/Night & Audio toggles, Play & Quick Demo (`?demo=1`) buttons.
  - `home.html` — Kid-friendly 3D Interactive Earth homepage, 4-step guide, 4-pillar NASA scoring breakdown, team showcase, and NASA data links.
  - `game.html` — Instant boot loader, real `Esri World Imagery` world map with **5 Climate Group tabs** (color + `G1`–`G5` symbol legend for accessibility) filtering **10 curated global stations** (Mekong Delta, Central Highlands Dak Lak, Red River Delta Hanoi, Sahel, Mildura, Bordeaux, Iowa, Cerrado, Nile Delta, Hokkaido) + live NASA POWER (`T2M`, `PRECTOTCORR`, `RH2M`, `GWETTOP`, `GWETROOT`, `WS2M`, `ALLSKY_SFC_SW_DWN`) & real DEM elevation/slope for any custom coordinate/GPS, **4 Game Modes** (*Quick Demo `?demo=1`* · *5-Continent Sequential Campaign with map light-up/fog-of-war & unique stage starts* · *Sandbox* · *Multi-Season 2016–2025 Rotation*), **Basic / Pro UI mode** with progressive weekly onboarding, interactive **5-Step NASA Training**, **Auto-Save** (zero login wall), **Harvest-before-Report** final-week flow (6–11 week dynamic crop cycles), stage-specific/varied Reflection Quizzes, **5 Season Badges + 6 Profile Achievements**, **Leaderboard & Sync Code**, and independent **10-year Stress-Test (2006–2015)**.
  - `frontend/data/stations/<id>.json` — Per-station on-demand daily NASA POWER shards (~450 KB each) with browser caching; `daily_2006_2025.json` retained for offline/Python QA parity.
  - `data.html` & `api.html` — Full NASA dataset, API links, and model-limitations catalog.
- **Bundled Local Assets (`frontend/vendor/`):** `three.module.js`, `leaflet.js`, `leaflet.css`.
- **Cross-Tab Sync & Audio (`frontend/ui-shell.js`):** Real-time Day/Night synchronization across all pages and open tabs + shared Web Audio engine (`ambient` + cozy `farm` melody & SFX).
- **Parity Engine (`frontend/sim-core.js` ↔ `farm-nav/farmnav/engine.py`):** Verified exact parity (`crop_kg=6546.7`, `reward=$4372.96`, `group=1`, `grid=57ha`).
