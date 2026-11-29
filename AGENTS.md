# Agent Collaboration Guidelines

1. Keep `farm-nav/farmnav/engine.py` and `frontend/sim-core.js` strictly aligned; run `python qa/verify_repo.py` after any simulation change.
2. Never present simulated crop yields or noisy forecasts as official NASA products; label NASA observations separately from game models.
3. Preserve pre-fetched NASA POWER baselines in `frontend/data/regions.json` via `farm-nav/scripts/fetch_sample_data.py` so offline/GitHub Pages demos never break.
