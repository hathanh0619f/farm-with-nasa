# QA Verification

Run the complete verification suite before pushing:

```bash
python -m unittest discover -s farm-nav/tests -v
python qa/verify_repo.py
```

`verify_repo.py` validates:
1. All required data fields in `frontend/data/profiles.json`, `frontend/data/regions.json`, `frontend/data/daily_2006_2025.json`, and all **10 per-station on-demand shards** in `frontend/data/stations/*.json` (7,305 daily records each, incl. `WS2M` & Solar).
2. Python unit test suite execution (`8/8` tests in `farm-nav/tests/test_engine.py`).
3. Cross-language deterministic parity between `farm-nav/farmnav/engine.py` (Python) and `frontend/sim-core.js` (Node.js) on real 2022 NASA POWER Mekong Delta data.
4. Edition 2 frontend ES modules (`TutorialEngine` 5 steps, 5-Continent Campaign, Climate Passport).
5. Empirical 10-station scoring fairness benchmark (`farm-nav/scripts/validate_scoring.py`) confirming Empty=0, Idle≤24, and NASA-Guided outperforms Traditional Blind on all 10/10 stations.
6. Node.js syntax checks (`node --check`) across every ES module in `frontend/*.js`.
