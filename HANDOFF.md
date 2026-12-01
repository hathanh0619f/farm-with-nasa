# HANDOFF — Farm with NASA (Team SIRIUS · v3.0 Final)

- **Status:** Complete, QA-verified (**8/8** `qa/verify_repo.py` pass, 0 JS syntax errors across all ES modules), and synced to GitHub (`https://github.com/hathanh0619f/farm-with-nasa.git`).
- **Entry Points (`frontend/`):**
  - `index.html` — Animated Intro page with SIRIUS brand, Day/Night & Audio toggles, Play & Quick Demo buttons.
  - `home.html` — Kid-friendly 3D Interactive Earth homepage, updated 4-step guide, 4-pillar NASA scoring breakdown, team showcase, and NASA data links.
  - `game.html` — Instant boot loader (no empty setup flash), real `Esri World Imagery` world map with 5 color-coded climate zones (zoom 2–18), 1-screen 3-column 3D cockpit, in-game single-crop 9-plot sowing, visible 3D structures (`Mulch`, `Levee`, `Barn Cooler`), 3D meadow flowers, weekly NASA Detective bonus, dynamic 4-pillar report + 5 badges + Climate Twin + real player 10-year Stress-Test (2006–2015).
  - `data.html` — Full NASA dataset & model-limitations catalog.
- **Bundled Local Assets (`frontend/vendor/`):** `three.module.js`, `leaflet.js`, `leaflet.css` (zero `unpkg.com` dependencies).
- **Audio (`frontend/ui-shell.js`):** Shared Web Audio engine (`ambient` across all pages; cozy `farm` melody + SFX during active 3D gameplay; toggle right beside Day/Night button).
- **Parity Engine (`frontend/sim-core.js` ↔ `farm-nav/farmnav/engine.py`):** Verified exact parity (`crop_kg=6546.7`, `reward=$4372.96`, `group=1`, `grid=57ha`).
