/**
 * Farm with NASA — Deterministic Simulation Core
 * Supports BOTH:
 *  1) Daily 2016-2025 5x5 Fog-of-War farm gameplay + Ground-Truthing + Smart Skip + 2006-2015 Stress-Test
 *  2) Weekly cross-parity helpers aligned with farm-nav/farmnav Python suite
 */

export function resolutionMetersForLevel(level) {
  if (level === 1) return 50000;
  if (level === 2) return 375;
  return 30;
}

export function computeUncertaintyBand(farmAreaHa, resolutionM) {
  const pixelHa = (resolutionM * resolutionM) / 10000;
  const ratio = Math.max(1, pixelHa / farmAreaHa);
  return Number(Math.min(24, 2 + 2.2 * Math.log10(ratio)).toFixed(1));
}

export function computeTHI(tempC, rhPct) {
  return Number(((1.8 * tempC + 32) - (0.55 - 0.0055 * rhPct) * (1.8 * tempC - 26)).toFixed(1));
}

export function classifyClimateGroup(tMinC, tMaxC, rainAnnualMm) {
  if (tMaxC < 10 || rainAnnualMm < 150) {
    return { group: 0, en: 'Step 0 · Unsuitable for Farming', vi: 'Bước 0 · Không canh tác được' };
  }
  if (tMinC >= 18) {
    if (rainAnnualMm >= 1500) {
      return { group: 1, en: 'Group 1 · Tropical Wet', vi: 'Nhóm 1 · Nhiệt đới ẩm' };
    }
    return { group: 2, en: 'Group 2 · Savanna & Hot Semi-Arid', vi: 'Nhóm 2 · Xavan & Nóng bán khô' };
  }
  if (rainAnnualMm < 500) {
    return { group: 3, en: 'Group 3 · Temperate & Subtropical Dryland', vi: 'Nhóm 3 · Khô hạn ôn hòa & Cận nhiệt khô' };
  }
  if (tMinC >= 0) {
    return { group: 4, en: 'Group 4 · Temperate & Mediterranean', vi: 'Nhóm 4 · Ôn đới & Địa Trung Hải' };
  }
  return { group: 5, en: 'Group 5 · Cold Continental & Highland', vi: 'Nhóm 5 · Lục địa lạnh & Núi cao' };
}

// Legacy 5x5 spiral parity helpers (57 ha total: center=1ha, ring1=8x1ha, ring2=16x3ha)
// Kept for exact cross-language parity with farm-nav/farmnav/climate.py & qa/verify_repo.py.
// Active 3D gameplay uses createInitialGrid() with 9 plots (3x3): 1.8 ha (smallholder) or 57 ha (commercial).
export const SPIRAL_POSITIONS = [
  [2, 2],
  [2, 3], [3, 3], [3, 2], [3, 1], [2, 1], [1, 1], [1, 2], [1, 3],
  [0, 3], [0, 4], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2],
  [4, 1], [4, 0], [3, 0], [2, 0], [1, 0], [0, 0], [0, 1], [0, 2],
];

export function tileAreaHa(tileNum) {
  return tileNum <= 9 ? 1 : 3;
}

export function tileUnlockCost(tileNum) {
  if (tileNum === 1) return 0;
  if (tileNum <= 9) return 400 + 50 * (tileNum - 2);
  return 1200 + 150 * (tileNum - 10);
}

export function createInitialGrid(station, scaleMode = 'commercial') {
  const baseElev = station.elevation_m || 10;
  const baseSlope = station.slope_deg || 1.2;
  const isSmall = scaleMode === 'smallholder';
  // 9 spacious 3x3 plots: Smallholder = 9 x 0.2 ha (1.8 ha total), Commercial = 8 x 6 ha + 9 ha center (57 ha total)
  const areas = isSmall ? [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2] : [6, 6, 6, 6, 9, 6, 6, 6, 6];
  return Array.from({ length: 9 }, (_, i) => {
    const r = Math.floor(i / 3);
    const c = i % 3;
    const tileNum = i + 1;
    const isCenter = i === 4;
    const elevOffset = Number((((((r * 7 + c * 13) % 9) - 4) * 0.45)).toFixed(1));
    const slope = Number(Math.max(0.2, baseSlope + (((r + c * 3) % 5) - 1) * 0.45).toFixed(1));
    return {
      row: r,
      col: c,
      tileNum,
      areaHa: areas[i],
      unlockCost: 0,
      unlocked: true,
      scanned: isCenter,
      elevationM: Number((baseElev + elevOffset).toFixed(1)),
      slopeDeg: slope,
      cropId: null,
      intercropId: null,
      flowerId: null,
      livestockId: null,
      gdd: 0,
      gdd2: 0,
      stage: 'empty',
      stage2: 'empty',
      moisture: 58,
      som: 82,
      yieldHealth: 1.0,
      yieldHealth2: 1.0,
      livestockHealth: 1.0,
      hasDrip: false,
      hasLevee: false,
      hasMulch: false,
      hasBarnCooler: false,
      ureaDaysSince: [],
      groundTruthDaysLeft: isCenter ? 4 : 0,
      pestWarning: false,
      fallowDays: 0,
    };
  });
}

export function isAdjacentToUnlocked(grid, targetIdx) {
  const t = grid[targetIdx];
  if (!t || t.unlocked) return false;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  return dirs.some(([dr, dc]) => {
    const nr = t.row + dr;
    const nc = t.col + dc;
    if (nr < 0 || nr >= 3 || nc < 0 || nc >= 3) return false;
    return grid[nr * 3 + nc].unlocked;
  });
}

export function simulatedForecast(dailyRows, dayIdx) {
  const noiseFactors = [0, 0.08, -0.14, 0.21, -0.24, 0.32];
  const horizon = [];
  for (let d = 1; d <= 5; d++) {
    const row = dailyRows[Math.min(dayIdx + d, dailyRows.length - 1)];
    const rainRaw = row[4];
    const noisyRain = Math.max(0, Number((rainRaw * (1 + noiseFactors[d])).toFixed(1)));
    const errPct = d === 1 ? 10 : d === 2 ? 18 : d === 3 ? 25 : d === 4 ? 32 : 40;
    horizon.push({ dayPlus: d, date: row[0], t2m: row[1], rainMm: noisyRain, errPct });
  }
  return horizon;
}

export function getCropTargetWeeks(crop) {
  const weekMap = {
    potato: 6,
    soybean: 7,
    barley: 7,
    quinoa: 7,
    rice: 8,
    maize: 8,
    sorghum: 8,
    wheat: 9,
    cassava: 9,
    dragon_fruit: 9,
    cotton: 10,
    tea: 10,
    grape: 10,
    olive: 10,
    coffee: 11,
    cacao: 11,
  };
  if (crop && weekMap[crop.id]) return weekMap[crop.id];
  return Math.max(6, Math.min(11, Math.round(((crop && crop.gdd_maturity) || 1350) / 165)));
}

export function computeFarmSustainability(farmState) {
  const unlocked = farmState.grid.filter((t) => t.unlocked);
  const avgSom = unlocked.reduce((acc, t) => acc + t.som, 0) / Math.max(1, unlocked.length);
  const waterScore = Math.max(0, Math.min(100, farmState.waterScore));
  const soilScore = Math.max(0, Math.min(100, avgSom));
  const envScore = Math.max(0, Math.min(100, farmState.envScore));
  const mult = Number(Math.max(0.5, Math.min(1.5, 0.5 + (0.35 * waterScore + 0.35 * soilScore + 0.3 * envScore) / 100)).toFixed(2));
  return { waterScore: Math.round(waterScore), soilScore: Math.round(soilScore), envScore: Math.round(envScore), mult };
}

export function stepOneDay(farmState, dayTuple, nextDayTuple, profiles, dailyRows, dayIdx) {
  // dayTuple: [YYYYMMDD, t2m, tmax, tmin, rain_mm, rh_pct, gwettop, gwetroot, ws2m_ms?, solar_mj?]
  const [dateStr, t2m, tmax, tmin, rainMm, rhPct, gwettop, gwetroot, ws2mRaw, solarRaw] = dayTuple;
  const ws2m = Number.isFinite(ws2mRaw) ? ws2mRaw : 2.2;
  const solarMj = Number.isFinite(solarRaw) ? solarRaw : 18.0;
  const thi = computeTHI(t2m, rhPct);
  const cropsMap = Object.fromEntries(profiles.crops.map((c) => [c.id, c]));
  const flowersMap = Object.fromEntries(profiles.flowers.map((f) => [f.id, f]));
  const liveMap = Object.fromEntries(profiles.livestock.map((l) => [l.id, l]));

  // Adopt one invariant (Q12): dayIdx, dateStr, and lastObs always reflect the current (next) day after advancing.
  const dispTuple = Array.isArray(nextDayTuple) ? nextDayTuple : dayTuple;
  const dispWs2m = Number.isFinite(dispTuple[8]) ? dispTuple[8] : 2.2;
  const dispSolar = Number.isFinite(dispTuple[9]) ? dispTuple[9] : 18.0;
  const next = {
    ...farmState,
    dayIdx: dayIdx + 1,
    dateStr: dispTuple[0],
    lastObs: {
      dateStr: dispTuple[0],
      t2m: dispTuple[1],
      tmax: dispTuple[2],
      tmin: dispTuple[3],
      rainMm: dispTuple[4],
      rhPct: dispTuple[5],
      gwettop: dispTuple[6],
      gwetroot: dispTuple[7],
      ws2m: dispWs2m,
      solarMj: dispSolar,
      thi: computeTHI(dispTuple[1], dispTuple[5]),
    },
    alerts: [],
  };

  // Water tank refill from rain
  const irrigBonus = farmState.irrigLevel === 1 ? 0.5 : farmState.irrigLevel === 2 ? 0.85 : 1.0;
  next.waterTankPct = Math.min(100, Number((next.waterTankPct + rainMm * 0.45 * irrigBonus).toFixed(1)));

  let totalDailyIncome = 0;

  next.grid = farmState.grid.map((tile) => {
    if (!tile.unlocked) return tile;
    const t = { ...tile, ureaDaysSince: tile.ureaDaysSince.map((u) => ({ ...u, daysAgo: u.daysAgo + 1 })).filter((u) => u.daysAgo <= 3) };
    if (t.groundTruthDaysLeft > 0) t.groundTruthDaysLeft--;

    // Primary & Secondary (Intercrop) Daily Water Synergy (includes real NASA WS2M wind & solar)
    const hasIntercrop = Boolean(t.cropId && t.intercropId);
    const windFactor = 1 + Math.max(0, ws2m - 2.0) * 0.08;
    const solarFactor = 0.85 + Math.max(0, Math.min(30, solarMj)) / 120;
    let evap = Math.max(1.2, ((t2m - 8) * 0.14 + (100 - rhPct) * 0.04) * windFactor * solarFactor);
    if (t.hasMulch) evap *= 0.78;
    if (hasIntercrop) evap *= 0.88; // Canopy shading saves 12% soil moisture
    const slopeRunoff = rainMm * Math.min(0.35, t.slopeDeg * 0.04) * (t.hasLevee ? 0.35 : 1) * (hasIntercrop ? 0.85 : 1);
    const effRain = Math.max(0, rainMm - slopeRunoff);
    t.moisture = Math.max(12, Math.min(98, Number((0.88 * (t.moisture + (effRain - evap) * 0.55) + 0.12 * (gwetroot * 100)).toFixed(1))));

    // Nitrogen leaching check over 3-day window after urea application (>35mm rain)
    if (t.ureaDaysSince.length > 0 && rainMm > 15) {
      const recentRain3d = [0, -1, -2].reduce((s, off) => s + (dailyRows[Math.max(0, dayIdx + off)]?.[4] || 0), 0);
      if (recentRain3d > 35) {
        const ureaSum = t.ureaDaysSince.reduce((s, u) => s + u.amount, 0);
        const slopeFactor = 1 + t.slopeDeg * 0.12;
        const bioBuffer = t.flowerId === 'pollinator_belt' ? 0.65 : t.hasLevee ? 0.6 : 1;
        const scalePenaltyMult = farmState.scaleMode === 'commercial' ? 1.6 : 1.0;
        const unlockedCount = Math.max(1, farmState.grid.filter((x) => x.unlocked).length);
        const penalty = Number(((ureaSum / 10) * 1.5 * slopeFactor * bioBuffer * scalePenaltyMult / unlockedCount).toFixed(1));
        const leachPerHa = Number(((ureaSum * 0.28 * bioBuffer) / unlockedCount).toFixed(1));
        next.envScore = Math.max(10, Number((next.envScore - penalty).toFixed(1)));
        next.totalNLeachedKg = Number(((next.totalNLeachedKg || 0) + leachPerHa).toFixed(1));
        t.ureaDaysSince = [];
        next.alerts.push({ type: 'leaching', tileNum: t.tileNum, text: `Thửa #${t.tileNum}: Mưa lớn rửa trôi đạm Urea (-${penalty} Môi trường)` });
      }
    }

    // Crop progression (primary + optional intercrop) calibrated to crop-specific target weeks
    const advanceCropSlot = (cId, curGdd, curStage, curHealth) => {
      if (!cId) return { gdd: curGdd, stage: curStage, health: curHealth };
      const crop = cropsMap[cId];
      if (!crop) return { gdd: curGdd, stage: curStage, health: curHealth };
      let gdd = curGdd;
      let stage = curStage;
      let health = curHealth;

      if (stage !== 'ripe') {
        const targetWks = getCropTargetWeeks(crop);
        const rawGdd = Math.max(0, (tmax + tmin) / 2 - crop.gdd_base_c);
        const minCalibrated = t2m >= crop.gdd_base_c
          ? (crop.gdd_maturity / (targetWks * 7)) * (t2m >= crop.temp_opt_c[0] - 4 ? 1.04 : 0.82)
          : 0;
        const gddToday = Math.max(rawGdd, minCalibrated);
        gdd = Number((gdd + gddToday).toFixed(1));
        const progress = gdd / crop.gdd_maturity;
        const prevStage = stage;
        if (progress < 0.22) stage = 'sprouting';
        else if (progress < 0.6) stage = 'vegetative';
        else if (progress < 1.0) stage = 'flowering';
        else stage = 'ripe';

        if (prevStage !== 'flowering' && stage === 'flowering') {
          next.alerts.push({ type: 'flowering', tileNum: t.tileNum, text: `Thửa #${t.tileNum} (${crop.icon}) bắt đầu trổ bông — cần đủ ẩm!` });
        }
        if (prevStage !== 'ripe' && stage === 'ripe') {
          next.alerts.push({ type: 'ripe', tileNum: t.tileNum, text: `🌾 Thửa #${t.tileNum} (${crop.icon}) đã chín 100% — sẵn sàng thu hoạch!` });
        }
      }

      if (t.pestWarning) {
        health = Math.max(0.3, health - 0.012);
      }

      if (t.moisture < 36) {
        const mult = stage === 'flowering' ? 2.8 : 1.1;
        const loss = (36 - t.moisture) * 0.0014 * mult;
        health = Math.max(0.25, health - loss);
        if (stage === 'flowering') {
          next.waterScore = Math.max(10, next.waterScore - 1.5);
          next.alerts.push({ type: 'drought', tileNum: t.tileNum, text: `Thửa #${t.tileNum} bị khô hạn lúc trổ bông!` });
        }
      } else if (t.moisture > 85 && !crop.flood_tolerant) {
        const floodPenalty = t.hasLevee ? 0.004 : 0.012;
        health = Math.max(0.25, health - floodPenalty);
      }

      return { gdd, stage, health };
    };

    if (t.cropId || t.intercropId) {
      const r1 = advanceCropSlot(t.cropId, t.gdd, t.stage, t.yieldHealth);
      t.gdd = r1.gdd; t.stage = r1.stage; t.yieldHealth = r1.health;

      if (t.intercropId) {
        const r2 = advanceCropSlot(t.intercropId, t.gdd2 || 0, t.stage2 || 'empty', t.yieldHealth2 || 1.0);
        t.gdd2 = r2.gdd; t.stage2 = r2.stage; t.yieldHealth2 = r2.health;
        const ic = cropsMap[t.intercropId];
        if (ic?.soil_n_bonus) {
          t.som = Math.min(100, Number((t.som + 0.04).toFixed(2)));
        }
      }

      // Auto-drip irrigation if upgraded to level 3 and tank has water
      if (t.hasDrip && t.moisture < 45 && next.waterTankPct >= 8) {
        t.moisture = Math.min(70, t.moisture + 14);
        next.waterTankPct = Math.max(0, Number((next.waterTankPct - 4).toFixed(1)));
        next.waterScore = Math.min(100, next.waterScore + 0.6);
      }
    } else if (!t.livestockId) {
      // Bare fallow erosion if left unplanted & unmulched in heavy rain
      t.fallowDays++;
      if (!t.hasMulch && !t.flowerId && rainMm > 25) {
        t.som = Math.max(20, Number((t.som - 1.5).toFixed(1)));
      }
    }

    // Livestock continuous daily operation
    if (t.livestockId) {
      const lv = liveMap[t.livestockId];
      let outputFactor = 1.0;
      if (thi >= 80) {
        if (t.hasBarnCooler && next.waterTankPct >= 4) {
          next.waterTankPct = Math.max(0, Number((next.waterTankPct - 2.5).toFixed(1)));
          outputFactor = 0.92;
        } else {
          outputFactor = 0.7;
          t.livestockHealth = Math.max(0.4, t.livestockHealth - 0.015);
          next.alerts.push({
            type: 'thi',
            tileNum: t.tileNum,
            text: farmState.lang === 'en'
              ? `Tile #${t.tileNum}: Severe THI=${thi} heat stress!`
              : `Thửa #${t.tileNum}: Cảnh báo sốc nhiệt THI=${thi}!`,
          });
        }
      } else if (thi >= 72) {
        outputFactor = t.hasBarnCooler ? 0.98 : 0.9;
      }
      totalDailyIncome += Math.round(lv.daily_income_coins * outputFactor * t.areaHa * 0.6);
      t.som = Math.min(100, Number((t.som + 0.06 * lv.organic_manure_bonus).toFixed(2)));
    }

    // Flower subtle SOM support
    if (t.flowerId) {
      const fl = flowersMap[t.flowerId];
      t.som = Math.min(100, Number((t.som + fl.som_bonus * 0.02).toFixed(2)));
    }

    return t;
  });

  next.grid = next.grid;
  // Built Livestock Barns continuous daily operation (coupled to NOAA THI + Pasture vs Barn shelter)
  let manureSomGain = 0;
  const animalsOutside = Boolean(farmState.animalsOutside);
  const upg = farmState.barnUpgrades || {};
  next.barns = (farmState.barns || []).map((barn) => {
    const lv = liveMap[barn.livestockId];
    if (!lv) return barn;
    let outputFactor = 1.0;
    let health = barn.health ?? 1.0;
    const isSevereHeat = thi >= (lv.thi_comfort_max || 78);
    const isHeavyStorm = rainMm >= 30;
    if (isSevereHeat || isHeavyStorm) {
      if (animalsOutside) {
        outputFactor = 0.45;
        health = Math.max(0.4, Number((health - 0.025).toFixed(3)));
        next.alerts.push({ type: 'thi', text: `🐾 Đàn ${lv.icon} bị nắng nóng/mưa lớn ngoài bãi cỏ (THI=${thi})! Hãy đưa về chuồng!` });
      } else {
        outputFactor = (barn.hasCooler || upg.hasCooler) ? 1.02 : 0.92;
        health = Math.min(1.0, Number((health + 0.008).toFixed(3)));
      }
    } else {
      outputFactor = animalsOutside ? 1.15 : 0.85;
      health = Math.min(1.0, Number((health + 0.01).toFixed(3)));
    }
    if (upg.hasAutoFeeder) outputFactor += 0.08;
    totalDailyIncome += Math.max(2, Math.round(lv.daily_income_coins * 0.24 * outputFactor * health));
    manureSomGain += (animalsOutside ? 0.1 : 0.06) * lv.organic_manure_bonus;
    return { ...barn, health };
  });

  if (manureSomGain > 0) {
    next.grid = next.grid.map((t) =>
      t.unlocked ? { ...t, som: Math.min(100, Number((t.som + manureSomGain / 5).toFixed(2))) } : t
    );
  }

  next.coins += totalDailyIncome;
  next.totalUnlockedHa = Number(next.grid.filter((t) => t.unlocked).reduce((s, t) => s + t.areaHa, 0).toFixed(2));

  // Check forecast trap for next 2 days
  const fc = simulatedForecast(dailyRows, next.dayIdx);
  if (fc[1] && fc[1].rainMm >= 45) {
    next.alerts.push({
      type: 'forecast_rain',
      text: farmState.lang === 'en'
        ? `Satellite Tablet: Forecast shows ~${fc[1].rainMm} mm rain in 2 days (±${fc[1].errPct}% noise)`
        : `🛰️ Vệ tinh báo sắp mưa lớn ~${fc[1].rainMm} mm trong 2 ngày tới (±${fc[1].errPct}%)`,
    });
  }

  // Anti-softlock cover crop trigger check
  const sust = computeFarmSustainability(next);
  next.antiSoftlockReady = sust.mult < 0.8 && next.coins < 80;

  return next;
}

// Keep weekly simulation functions for qa/verify_repo.py parity & 10-year 2006-2015 Stress-Test
export function evaluateSuitability(climatology, crop, livestock) {
  const tAnn = climatology.t2m_annual;
  const rainAnn = climatology.rain_annual_mm;
  const [optLo, optHi] = crop.temp_opt_c;
  let tempScore = 100;
  if (tAnn < optLo || tAnn > optHi) {
    const dist = Math.min(Math.abs(tAnn - optLo), Math.abs(tAnn - optHi));
    tempScore = Math.max(15, 100 - dist * 9);
  }
  const [rLo, rHi] = crop.rain_season_mm;
  const seasonEst = rainAnn * 0.45;
  let rainScore = 100;
  if (seasonEst < rLo || seasonEst > rHi) {
    const rDist = seasonEst < rLo ? rLo - seasonEst : seasonEst - rHi;
    rainScore = Math.max(20, 100 - rDist / 15);
  }
  const cropScore = Math.round(0.6 * tempScore + 0.4 * rainScore);

  let hotMonths = 0;
  for (let i = 0; i < 12; i++) {
    if (computeTHI(climatology.t2m_monthly[i], climatology.rh_monthly[i]) > livestock.thi_comfort_max) {
      hotMonths++;
    }
  }
  const livestockScore = Math.max(25, Math.round(100 - hotMonths * 6.5));
  return { cropScore, livestockScore };
}

export function evaluateTerrainCropSuitability(climatology, elevationM, slopeDeg, crop, areaHa = 1) {
  const base = evaluateSuitability(climatology, crop, { thi_comfort_max: 80 }).cropScore;
  let terrainAdj = 0;
  let terrainNoteEn = 'Balanced terrain';
  let terrainNoteVi = 'Địa hình phù hợp';

  if (crop.flood_tolerant) {
    if (slopeDeg <= 2.2) {
      terrainAdj = +6;
      terrainNoteEn = 'Flat lowland ideal for water retention';
      terrainNoteVi = 'Đất bằng thấp rất hợp giữ nước';
    } else {
      terrainAdj = -14;
      terrainNoteEn = 'Steeper slope drains water rapidly';
      terrainNoteVi = 'Đất dốc khó giữ ngập nước';
    }
  } else if (slopeDeg >= 3.0) {
    if ((crop.root_depth_cm || 60) >= 110) {
      terrainAdj = +6;
      terrainNoteEn = 'Deep roots anchor sloped soil well';
      terrainNoteVi = 'Rễ sâu bám đất dốc tốt';
    } else {
      terrainAdj = -6;
      terrainNoteEn = 'Slope needs mulch/levee protection';
      terrainNoteVi = 'Đất dốc cần che phủ hoặc bờ bao';
    }
  } else if (elevationM >= 250 && crop.gdd_base_c <= 6) {
    terrainAdj = +5;
    terrainNoteEn = 'Cooler elevation favors temperate grain';
    terrainNoteVi = 'Độ cao mát hợp giống ôn hòa';
  }

  const score = Math.max(15, Math.min(100, Math.round(base + terrainAdj)));
  const tier = score >= 75 ? 'best' : score >= 55 ? 'good' : 'poor';
  const targetWeeks = getCropTargetWeeks(crop);
  const plotSizeFactor = areaHa >= 9 ? 1.18 : 1.0;
  const seedCost = Math.max(55, Math.min(155, Math.round(crop.seed_cost_per_ha_usd * 0.85 * plotSizeFactor)));
  const rawPlotVal = crop.base_yield_kg_per_ha * crop.price_per_kg_usd * 0.055 * plotSizeFactor;
  const estRevenue = Math.max(Math.round(seedCost * 1.65), Math.min(310, Math.round(rawPlotVal)));

  return {
    score,
    tier,
    seedCost,
    estRevenue,
    targetWeeks,
    terrainNote: { en: terrainNoteEn, vi: terrainNoteVi },
  };
}

export function findClimateTwin(targetClim, regions, excludeId = null) {
  const tVec = [...targetClim.t2m_monthly, ...targetClim.rain_monthly_mm_day.map((r) => r * 3)];
  let best = null;
  let bestSim = -1;
  for (const reg of regions) {
    if (excludeId && reg.id === excludeId) continue;
    const c = reg.climatology;
    const cVec = [...c.t2m_monthly, ...c.rain_monthly_mm_day.map((r) => r * 3)];
    const dot = tVec.reduce((acc, v, idx) => acc + v * cVec[idx], 0);
    const na = Math.sqrt(tVec.reduce((acc, v) => acc + v * v, 0));
    const nb = Math.sqrt(cVec.reduce((acc, v) => acc + v * v, 0));
    const sim = na && nb ? dot / (na * nb) : 0;
    if (sim > bestSim) {
      bestSim = sim;
      best = { region: reg, similarity: Number(sim.toFixed(3)) };
    }
  }
  return best;
}

export function detectDataTraps({
  weekObs,
  nextRainForecastMm,
  decision,
  crop,
  livestock,
  soilMoisture,
  resolutionM,
  lang = 'en',
}) {
  const traps = [];
  if (decision.fertilizer === 'urea' && nextRainForecastMm >= 55) {
    traps.push({
      id: 'nitrogen_leaching',
      title: lang === 'vi' ? 'Bẫy Dữ liệu: Rửa trôi phân đạm!' : 'Data Trap: Nitrogen Leaching!',
      message:
        lang === 'vi'
          ? `Dự báo mô phỏng có mưa ~${Math.round(nextRainForecastMm)} mm. Bón đạm lúc này dễ bị rửa trôi theo sườn dốc NASADEM!`
          : `Simulated forecast shows ~${Math.round(nextRainForecastMm)} mm rain. Applying urea now risks runoff leaching!`,
    });
  }
  if (decision.drain && crop.root_depth_cm >= 60 && soilMoisture < 50) {
    traps.push({
      id: 'smap_surface_depth',
      title: lang === 'vi' ? 'Bẫy SMAP 5 cm bề mặt!' : 'SMAP 5 cm Surface Trap!',
      message:
        lang === 'vi'
          ? `SMAP L3 chỉ đo 5 cm đất mặt. Rễ ${crop.name.vi} sâu ${crop.root_depth_cm} cm vẫn đang cần nước!`
          : `SMAP L3 only senses top ~5 cm. ${crop.name.en} roots (${crop.root_depth_cm} cm) still need moisture!`,
    });
  }
  if (decision.irrigate && soilMoisture > 72) {
    traps.push({
      id: 'over_irrigation',
      title: lang === 'vi' ? 'Cảnh báo Tưới dư thừa' : 'Over-Irrigation Warning',
      message:
        lang === 'vi'
          ? 'Độ ẩm vùng rễ đang >72%. Tưới thêm sẽ lãng phí nước và trừ điểm Nước.'
          : 'Root-zone moisture is already >72%. Extra irrigation wastes water.',
    });
  }
  const thi = computeTHI(weekObs.t2m_c, weekObs.rh_pct);
  if (thi > livestock.thi_comfort_max && !decision.coolLivestock) {
    traps.push({
      id: 't2m_vs_barn_thi',
      title: lang === 'vi' ? 'Bẫy T2M 2m & Stress nhiệt (THI)' : 'T2M 2m vs Livestock THI Trap',
      message:
        lang === 'vi'
          ? `NASA T2M (${weekObs.t2m_c}°C) đo ngoài trời độ cao 2 m. Cộng độ ẩm ${weekObs.rh_pct}% khiến THI=${thi}, chuồng trại bị stress nhiệt!`
          : `NASA T2M (${weekObs.t2m_c}°C) is at 2 m open air. Combined with ${weekObs.rh_pct}% RH, THI=${thi} stresses barn livestock.`,
    });
  }
  if (resolutionM >= 50000) {
    traps.push({
      id: 'coarse_resolution',
      title: lang === 'vi' ? 'Ô lưới thô 50 km (POWER)' : 'Coarse 50 km Grid Pixel',
      message:
        lang === 'vi'
          ? 'Ô lưới 50 km không thấy từng mảnh ruộng 1 ha. Hãy Thăm đồng (Ground-Truthing) hoặc kéo Ống kính độ phân giải!'
          : 'A 50 km pixel cannot see a 1 ha field. Use Ground-Truthing or switch the Resolution Lens!',
    });
  }
  return traps;
}

export function stepWeek(state, weekWeather, idx, decision, crop, livestock, config) {
  const areaHa = config.scaleMode === 'smallholder' ? 1 : 50;
  const penaltyMult = config.scaleMode === 'smallholder' ? 1 : 1.6;
  const next = { ...state, events: [...state.events] };

  next.gdd += Math.max(0, weekWeather.t2m_c - crop.gdd_base_c) * 7;
  let evapMm = Math.max(8, (weekWeather.solar_mj_m2 || 18) * 1.15 + Math.max(0, weekWeather.t2m_c - 18) * 0.7);
  if (config.hasMulch) evapMm *= 0.8;

  let irrigMm = 0;
  if (decision.irrigate || (Number.isFinite(decision.irrigMm) && decision.irrigMm > 0)) {
    const defaultMm = config.hasDrip ? 32 : 45;
    irrigMm = Number.isFinite(decision.irrigMm) ? Math.max(0, decision.irrigMm) : defaultMm;
    if (irrigMm > 0) {
      const costScale = irrigMm / 45;
      next.cashUsd -= (config.hasDrip ? 15 : 25) * areaHa * costScale;
      if (next.soilMoisture > 68) next.waterEfficiency = Math.max(20, next.waterEfficiency - 10 * penaltyMult);
    }
  }
  let drainMm = 0;
  if (decision.drain) {
    drainMm = 28;
    next.cashUsd -= 15 * areaHa;
  }

  const rainEff = weekWeather.rain_mm * (config.hasDrainage && weekWeather.rain_mm > 60 ? 0.78 : 1);
  const deltaM = (rainEff + irrigMm - evapMm - drainMm) * 0.45;
  let m = Math.max(12, Math.min(98, next.soilMoisture + deltaM));
  m = Number((0.8 * m + 0.2 * (weekWeather.gwetroot * 100)).toFixed(1));
  next.soilMoisture = m;

  const sens = crop.drought_sensitivity_by_week[Math.min(idx, crop.drought_sensitivity_by_week.length - 1)];
  if (m < 35) {
    next.yieldFactor = Math.max(0.25, next.yieldFactor - (35 - m) * 0.008 * sens);
    next.events.push({ week: weekWeather.week, type: 'drought', sens });
  } else if (m > 85 && !crop.flood_tolerant) {
    next.yieldFactor = Math.max(0.25, next.yieldFactor - (config.hasDrainage ? 0.04 : 0.09));
    next.events.push({ week: weekWeather.week, type: 'flood' });
  }

  if (decision.fertilizer === 'urea') {
    next.cashUsd -= 40 * areaHa;
    if (weekWeather.rain_mm >= 60) {
      const leach = (config.hasDrainage ? 9 : 18) * penaltyMult;
      next.pollution = Math.min(100, next.pollution + leach);
      next.soilHealth = Math.max(20, next.soilHealth - 3.5);
      next.events.push({ week: weekWeather.week, type: 'leach', rain: weekWeather.rain_mm });
    } else {
      next.yieldFactor = minClamp(1.3, next.yieldFactor + 0.05);
      next.soilHealth = Math.max(20, next.soilHealth - 1);
    }
  } else if (decision.fertilizer === 'organic') {
    next.soilHealth = Math.min(100, next.soilHealth + livestock.organic_manure_bonus * 0.6);
    next.yieldFactor = Math.min(1.28, next.yieldFactor + 0.025);
  }
  if (crop.soil_n_bonus) next.soilHealth = Math.min(100, next.soilHealth + crop.soil_n_bonus * 0.15);

  const thi = computeTHI(weekWeather.t2m_c, weekWeather.rh_pct);
  if (thi > livestock.thi_comfort_max) {
    if (decision.coolLivestock) {
      next.cashUsd -= 12 * areaHa;
      next.waterEfficiency = Math.max(25, next.waterEfficiency - 2);
    } else {
      let sev = config.hasShelter ? 0.06 : 0.11;
      if (thi >= livestock.thi_severe) sev *= 1.5;
      next.livestockFactor = Math.max(0.35, next.livestockFactor - sev);
      next.events.push({ week: weekWeather.week, type: 'thi', thi });
    }
  }
  next.lastThi = thi;
  return next;
}

function minClamp(mx, v) { return Math.min(mx, v); }

export function finalizeSeason(state, crop, livestock, config) {
  const areaHa = config.scaleMode === 'smallholder' ? 1 : 50;
  // Permit maturity failure / zero harvest when GDD is 0 (Q13)
  const rawMaturity = state.gdd <= 0 ? 0 : state.gdd / crop.gdd_maturity;
  const maturityRatio = state.gdd <= 0 ? 0 : Math.min(1.05, Math.max(0.1, rawMaturity));
  const cropKg = Number((crop.base_yield_kg_per_ha * areaHa * state.yieldFactor * maturityRatio).toFixed(1));
  const grossRevenue = Number((cropKg * crop.price_per_kg_usd + livestock.base_output_usd_per_ha * areaHa * state.livestockFactor).toFixed(2));
  const cleanWater = Math.max(0, 100 - state.pollution);
  const sustScore = 0.35 * state.waterEfficiency + 0.35 * state.soilHealth + 0.3 * cleanWater;
  const sustMult = Number(Math.max(0.5, Math.min(1.5, 0.5 + sustScore / 100)).toFixed(3));
  const finalReward = Number((grossRevenue * sustMult).toFixed(2));
  return { areaHa, cropKg, grossRevenue, sustScore: Number(sustScore.toFixed(1)), sustMult, finalReward };
}

export function runStressTestJS(seasonsByYear, decisions, crop, livestock, config) {
  const areaHa = config.scaleMode === 'smallholder' ? 1 : 50;
  const baselineCost = (crop.seed_cost_per_ha_usd + 150) * areaHa;
  const results = [];
  let profitable = 0;

  for (const year of Object.keys(seasonsByYear).sort()) {
    let st = {
      soilMoisture: 55, soilHealth: 82, pollution: 0, waterEfficiency: 90,
      gdd: 0, yieldFactor: 1, livestockFactor: 1,
      cashUsd: config.scaleMode === 'smallholder' ? 1200 : 18000, events: [],
    };
    seasonsByYear[year].forEach((w, idx) => { st = stepWeek(st, w, idx, decisions[idx] || {}, crop, livestock, config); });
    const fin = finalizeSeason(st, crop, livestock, config);
    const ok = fin.finalReward > baselineCost;
    if (ok) profitable++;
    results.push({ year, ...fin, ok });
  }
  return { yearsTested: results.length, profitableYears: profitable, survivalPct: results.length ? Math.round((100 * profitable) / results.length) : 0, results };
}
