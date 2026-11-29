# `farm-nav` — Deterministic Agronomic Simulation & NASA POWER Pipeline

`farm-nav` mirrors the role of `lunar-navigator` in Moon Plan B: it fetches and verifies real **NASA POWER** datasets, runs the deterministic 12-week seasonal simulation, checks data misinterpretation traps, and executes the 10-year historical Climate Stress-Test.

## Structure

- `farmnav/climate.py`: Resolution Lens mapping (`50 km` / `375 m` / `30 m`), spatial uncertainty band formula, and cosine-similarity **Climate Twin** matching.
- `farmnav/engine.py`: 12-week GDD crop growth, soil moisture water balance, nitrogen leaching & runoff pollution, Thom (1959) THI livestock stress, circular organic manure loop, and sustainability multiplier (`0.5x–1.5x`).
- `farmnav/traps.py`: Rule-based **Cues & Prompts** detecting SMAP 5 cm depth traps, T2M 2 m height traps, urea leaching before rain, over-irrigation, and coarse pixel uncertainty.
- `farmnav/stress_test.py`: 10-year (2015–2024) historical replay runner.
- `scripts/fetch_sample_data.py`: Reproducible fetcher generating `frontend/data/regions.json` directly from `power.larc.nasa.gov`.
- `tests/test_engine.py`: Automated unit test suite.

## Run locally

```bash
python -m unittest discover -s farm-nav/tests -v
```
