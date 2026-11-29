# Validation & Parity Checks

## Data Verification
- `frontend/data/regions.json` was generated directly via `farm-nav/scripts/fetch_sample_data.py` querying `https://power.larc.nasa.gov/api/temporal/climatology/point` and `/daily/point` (`community=AG`) across 2015–2024 for all 5 continent stations.
- Crop prices and regional pairings were audited to avoid unrealistic values (e.g. rice set at ~$0.45/kg farm-gate instead of $500/kg; cacao anchored in Kumasi, West Africa rather than South Africa).

## Automated Verification
1. `python -m unittest discover -s farm-nav/tests -v` checks THI physics, resolution uncertainty scaling, nitrogen runoff penalties, Data Misinterpretation Traps, crop suitability, Climate Twin similarity, and 10-year stress-testing.
2. `python qa/verify_repo.py` validates JSON files against schema expectations and executes a cross-language parity check confirming `farmnav/engine.py` (Python) and `frontend/sim-core.js` (Node.js) produce matching results on identical NASA POWER inputs.
