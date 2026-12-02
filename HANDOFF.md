# HANDOFF — Farm with NASA (Team SIRIUS · Final Unified Release)

- **Status:** Complete, QA-verified (**8/8** Python unit tests + Python↔JS parity + 10-station NASA POWER data integrity + new ES modules verified via `qa/verify_repo.py`, 0 JS syntax errors across all ES modules).
- **Git Checkpoint:** Previous baseline preserved as Git tag `v3.0-ban1` before consolidating the unified final release into `farm-with-nasa/`.
- **Entry Points (`frontend/`):**
  - `index.html` — Animated Intro page with SIRIUS brand, Day/Night & Audio toggles, Play & Quick Demo (`?demo=1`) buttons.
  - `home.html` — Kid-friendly 3D Interactive Earth homepage, 4-step guide, 4-pillar NASA scoring breakdown, team showcase, and NASA data links.
  - `game.html` — Instant boot loader, real `Esri World Imagery` world map with **5 Climate Group tabs** filtering **10 curated global stations** (including Mekong Delta, Central Highlands Dak Lak, Red River Delta Hanoi, Sahel, Mildura, Bordeaux, Iowa, Cerrado, Nile Delta, Hokkaido) + live NASA POWER (`T2M`, `PRECTOTCORR`, `RH2M`, `GWETTOP`, `GWETROOT`, `WS2M`, `ALLSKY_SFC_SW_DWN`) & real DEM elevation/slope for any custom coordinate/GPS, **3 Game Modes** (*Sandbox* · *5-Continent Sequential Campaign with map light-up/fog-of-war & unique stage starts* · *Multi-Season 2016–2025 Rotation*), interactive **5-Step NASA Training**, **Auto-Save** (zero login wall), **Harvest-before-Report** final-week flow, stage-specific/varied Reflection Quizzes, **6 interactive Achievements**, **Leaderboard & Sync Code**, and independent **10-year Stress-Test (2006–2015)**.
  - `data.html` & `api.html` — Full NASA dataset, API links, and model-limitations catalog.
- **Bundled Local Assets (`frontend/vendor/`):** `three.module.js`, `leaflet.js`, `leaflet.css`.
- **Cross-Tab Sync & Audio (`frontend/ui-shell.js`):** Real-time Day/Night synchronization across all pages and open tabs + shared Web Audio engine (`ambient` + cozy `farm` melody & SFX).
- **Parity Engine (`frontend/sim-core.js` ↔ `farm-nav/farmnav/engine.py`):** Verified exact parity (`crop_kg=6546.7`, `reward=$4372.96`, `group=1`, `grid=57ha`).
