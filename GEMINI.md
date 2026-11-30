# Farm with NASA — Workspace Rules for Antigravity IDE

1. **Always keep Python & Web JS aligned:** Whenever changing agronomic formulas, crops, livestock, sustainability scoring, or Data Misinterpretation Traps, update BOTH `farm-nav/farmnav/` (`engine.py`, `climate.py`, `traps.py`) AND `frontend/sim-core.js`.
2. **Verify after edits:** Run `python qa/verify_repo.py` after any simulation or data change and confirm `PASS` before committing or reporting completion.
3. **Scientific integrity:** Clearly distinguish real `NASA POWER` / `NASA GIBS` observations from modeled simulations or noisy in-game forecasts. Do not invent unrealistic farm prices or claim SMAP/NDVI/ESI can predict storms/tornadoes.
4. **Preparation sync:** Consult `../farm-with-nasa-preparation/BOI_CANH_AI.md` and `KE_HOACH_NHOM.md` for scope boundaries; never duplicate game source code into the preparation repo.
5. **Local preview:** Run `python -m http.server 8080` inside `frontend/`, then open `http://localhost:8080` (opening page `index.html`), `http://localhost:8080/home.html` (homepage), or `http://localhost:8080/game.html` (4-step game).
