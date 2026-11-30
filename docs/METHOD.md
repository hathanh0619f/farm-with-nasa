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

5. **Sustainability-Adjusted Reward:**
   $$\text{Multiplier} = \text{clamp}\left(0.5 + \frac{0.35 W + 0.35 S + 0.30 (100 - P)}{100}, 0.5, 1.5\right)$$
   where $W$ is water efficiency, $S$ is soil health, and $P$ is runoff pollution.

## 2. Model Limitations (Explicitly Disclosed)

- **Not real-time field advice:** `Farm with NASA` is an educational simulation compressed into 12 weekly turns.
- **Observations vs. Forecasts:** NASA POWER data are historical observations (~2–3 day latency); in-game next-week forecasts are modeled approximations with noise.
- **Scale mismatch:** `NASA POWER` uses a ~50 km grid; `SMAP` senses ~5 cm topsoil; `T2M` is 2 m air temperature.
