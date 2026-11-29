# QA Verification

Run the complete verification suite before pushing:

```bash
python -m unittest discover -s farm-nav/tests -v
python qa/verify_repo.py
```

`verify_repo.py` validates:
1. All required data fields in `frontend/data/profiles.json` and `frontend/data/regions.json`.
2. Python unit test suite execution.
3. Cross-language deterministic parity between `farm-nav/farmnav/engine.py` (Python) and `frontend/sim-core.js` (Node.js) on real 2022 NASA POWER Mekong Delta data.
