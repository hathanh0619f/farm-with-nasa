# Scientific Methodology & Model Boundaries

## 1. Core Agronomic Equations

1. **Growing Degree Days (GDD):**
   $$\text{GDD}_{\text{week}} = 7 \times \max(0, T_{\text{2m}} - T_{\text{base}})$$
   Crop maturity scales with accumulated GDD relative to `gdd_maturity` in `frontend/data/profiles.json`.

2. **Soil Moisture Balance & Root-Zone Pull:**
   - Weekly evapotranspiration demand increases with solar radiation (`ALLSKY_SFC_SW_DWN`) and temperature (`T2M`), reduced by 20% when mulching is enabled.
   - Irrigation adds root-zone water (`32 mm` with precision drip, `45 mm` conventional); over-irrigating above `68%` moisture penalizes `water_efficiency`.
   - Soil moisture blends modeled water balance (`80%`) with NASA POWER `GWETROOT` (`20%`).

3. **Nitrogen Leaching & Circular Organic Loop:**
   - Synthetic urea applied during weeks with `>= 60 mm` precipitation triggers nitrogen runoff (`pollution` rises, `soil_health` drops), amplified `1.6x` for commercial 50 ha operations.
   - Organic manure from livestock gradually improves `soil_health` without runoff penalties.

4. **Livestock Heat Stress (Thom, 1959):**
   $$\text{THI} = (1.8 T + 32) - (0.55 - 0.0055 \cdot RH)(1.8 T - 26)$$
   When `THI > thi_comfort_max`, cooling barns saves livestock output at a small water/cash cost.

5. **Sustainability Scoring (v3.0 4-Pillar Score & Stress-Test Multiplier):**
   - **In-Game 4-Pillar Score (0–100):**
     $$\text{Score}_{100} = 0.35 \cdot \text{Yield} + 0.20 \cdot \text{Water} + 0.20 \cdot \text{Env} + 0.25 \cdot \text{NASA\_Skill}$$
     Empty fields score `0/100`; passive runs without NASA-guided care are capped at `<= 24/100`.
   - **10-Year Stress-Test Multiplier (Python `engine.py` ↔ JS `sim-core.js`):**
     $$\text{Multiplier} = \text{clamp}\left(0.5 + \frac{0.35 W + 0.35 S + 0.30 (100 - P)}{100}, 0.5, 1.5\right)$$
     where $W$ is water efficiency, $S$ is soil health, and $P$ is runoff pollution.

6. **Scale Differentiation (Smallholder ~1.8 ha vs. Commercial 57 ha):**
   - Smallholder plots experience higher coarse-satellite uncertainty ($\pm 20$–$24\%$ at 50 km) requiring Ground-Truthing ($\pm 3\%$), while Commercial 57 ha operations incur a `1.6x` nitrogen runoff and over-irrigation environmental penalty.

7. **NDVI — Normalized Difference Vegetation Index (Rouse et al., 1974):**
   $$\text{NDVI} = \frac{\rho_{NIR} - \rho_{Red}}{\rho_{NIR} + \rho_{Red}}, \quad \text{NDVI} \in [-1, 1]$$
   - $\rho_{NIR}$: near-infrared surface reflectance (~0.84 µm) — MODIS band 2, Landsat 8/9 OLI band 5, Sentinel-2 MSI band 8 (HLS `B05`/`B08`).
   - $\rho_{Red}$: red surface reflectance (~0.65 µm) — MODIS band 1, Landsat 8/9 band 4, Sentinel-2 band 4 (HLS `B04`).
   - **Physical basis:** healthy chlorophyll absorbs red light while leaf mesophyll strongly reflects NIR → high NDVI. Pest damage, drought or senescence lowers chlorophyll and leaf structure → red reflectance rises, NIR falls → NDVI drops.
   - **Interpretation:** `< 0` water/cloud/snow · `0–0.2` bare soil · `0.2–0.5` sparse or stressed vegetation · `> 0.5` dense healthy canopy.
   - **Limitation taught in-game:** NDVI flags *that* a plot is stressed, not *why* (pest vs. drought look identical yellow) → players must Ground-Truth.
   - **How the game uses it:**
     - *Real data:* the Satellite Tablet streams the pre-computed NASA GIBS layer `MODIS_Terra_NDVI_8Day` (250 m, 8-day composite); NDVI is **not** recomputed from raw bands in the browser.
     - *Simulated plot NDVI (educational, `frontend/app.js`):* each of the 9 plots gets a stage baseline (sprouting `0.36`, vegetative `0.56`, flowering `0.76`, ripe `0.84`) minus stress penalties (`−0.18` if root moisture `< 35%`, `−0.14` if pest warning), floored at `0.18` (bare soil). The weekly farm mean feeds the End-of-Season NDVI chart.
     - *Resolution contrast:* in MODIS 250 m mode all 9 plots are averaged into one pixel colour; in HLS 30 m mode each plot is coloured individually, revealing localized pest/drought spots.

## 2. Real NASA Data vs. Educational Simulation Boundaries (Explicitly Disclosed)

- **Real NASA Data (Direct API & Pre-fetched 2006–2025):**
  - `NASA POWER API (AG)`: 20 years of real daily records across **10 global stations** (`T2M`, `T2M_MAX`, `T2M_MIN`, `PRECTOTCORR`, `RH2M`, `GWETTOP`, `GWETROOT`, `WS2M` 2m wind speed, `ALLSKY_SFC_SW_DWN` solar radiation), split into `2016–2025` (gameplay & multi-season rotation) and `2006–2015` (independent stress-test). Custom map clicks also query live NASA POWER climatology and daily series.
  - `Open-Meteo DEM / Open-Elevation`: Real elevation (m) and 5-point terrain slope (°) queried live for custom coordinates and GPS.
  - `NASA GIBS WMTS`: Real MODIS, GPM IMERG, and SMAP map tiles streamed into the Satellite Tablet (with automatic offline canvas fallback).
- **Educational Game Simulation Rules (Not official field advice):**
  - Short-term 7-day rain forecasts are **modeled approximations** with $\pm 10\%$–$\pm 40\%$ synthetic noise (GPM/POWER are historical observations with ~4 h to 2–3 day latency, not future weather forecasts).
  - Weekly crop water demand (`ETc`), `HLS 30 m vs MODIS 250 m` localized stress contrast, `900 m³` seasonal water budget, and micro-slope variations across the 9 plots are stylized educational rules calibrated to teach satellite strengths and limits.
  - **Scale mismatch:** `NASA POWER` uses a ~50 km grid; `SMAP` senses ~5 cm topsoil; `T2M` is 2 m air temperature.
