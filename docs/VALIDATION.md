# Validation & Parity Checks

## Data Verification
- `frontend/data/regions.json`, `frontend/data/daily_2006_2025.json`, and the 10 per-station on-demand shards (`frontend/data/stations/<station_id>.json`, ~440 KB each) were generated directly via `farm-nav/scripts/fetch_sample_data.py` querying `https://power.larc.nasa.gov/api/temporal/climatology/point` and `/daily/point` (`community=AG`) across **2006–2025** (7,305 daily records × **10 curated global stations across 5 climate zones**; split into 2016–2025 gameplay and 2006–2015 independent stress-test).
- Crop prices and regional pairings were audited to avoid unrealistic values (e.g. rice set at ~$0.45/kg farm-gate instead of $500/kg; cacao anchored in Kumasi, West Africa rather than South Africa).

## Automated Verification
1. `python -m unittest discover -s farm-nav/tests -v` checks THI physics, resolution uncertainty scaling, nitrogen runoff penalties, Data Misinterpretation Traps, crop suitability, Climate Twin similarity, and 10-year stress-testing.
2. `python qa/verify_repo.py` validates JSON files & all 10 per-station shards, checks JS syntax & module exports, executes cross-language parity confirming `farmnav/engine.py` (Python) and `frontend/sim-core.js` (Node.js) produce matching results on identical NASA POWER inputs, and runs the 10-station scoring fairness benchmark.

## Empirical Scoring Fairness Benchmark (10 Stations · NASA POWER 2018)
Reproducible via `python farm-nav/scripts/validate_scoring.py`:

| Station | Primary Crop | Empty Field | Idle (No NASA) | Traditional Blind | NASA-Guided |
| :--- | :--- | :---: | :---: | :---: | :---: |
| Mekong Delta (Ca Mau), Vietnam | Short-duration Rice (OM5451) | 0/100 | 24/100 | 58/100 | **92/100** |
| Tamale / West Africa Sahel Belt, Ghana | Agroforestry Cacao | 0/100 | 24/100 | 64/100 | **93/100** |
| Mildura, Murray-Darling Basin, Australia | Malting Barley | 0/100 | 24/100 | 78/100 | **83/100** |
| Bordeaux / Aquitaine, France | Spring Wheat | 0/100 | 24/100 | 48/100 | **86/100** |
| Central Plains, Iowa, USA | Field Maize | 0/100 | 24/100 | 63/100 | **91/100** |
| Central Highlands (Dak Lak), Vietnam | Highland Arabica Coffee | 0/100 | 24/100 | 26/100 | **90/100** |
| Red River Delta (Hanoi), Vietnam | Short-duration Rice (OM5451) | 0/100 | 24/100 | 64/100 | **93/100** |
| Cerrado Plateau (Goiás), Brazil | Soybean (N-Fixing) | 0/100 | 24/100 | 37/100 | **93/100** |
| Nile Delta (Tanta), Egypt | Dryland Cotton | 0/100 | 24/100 | 74/100 | **81/100** |
| Tokachi Plains, Hokkaido, Japan | Temperate Potato | 0/100 | 24/100 | 31/100 | **89/100** |

- **10-Station Mean:** Empty = `0.0/100` · Idle (No NASA) = `24.0/100` (anti-farming cap `≤ 24`) · Traditional Blind = `54.3/100` · **NASA-Guided = `89.1/100`** (`+34.8` pts above blind farming).
- Note: Dryland stations (Mildura, Nile Delta) naturally experience less heavy-rain urea leaching under Traditional Blind farming than wet tropical/monsoon regions (Central Highlands, Cerrado, Hokkaido), which matches real agronomic physics while NASA-Guided water & soil management still leads on all 10/10 stations.
