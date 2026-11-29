/**
 * TerraPulse: Farm Navigators — Client-Side Deterministic Simulation Core
 * Mirrors farm-nav/farmnav Python modules so the web game runs 100% client-side on GitHub Pages.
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
  lang = 'vi',
}) {
  const traps = [];
  if (decision.fertilizer === 'urea' && nextRainForecastMm >= 55) {
    traps.push({
      id: 'nitrogen_leaching',
      title: lang === 'vi' ? 'Bẫy Dữ liệu: Rửa trôi phân đạm!' : 'Data Trap: Nitrogen Leaching!',
      message:
        lang === 'vi'
          ? `Dự báo mô phỏng tuần tới có mưa ~${Math.round(nextRainForecastMm)} mm. Bón đạm lúc này dễ bị rửa trôi ra sông và mất điểm bền vững!`
          : `Simulated forecast shows ~${Math.round(nextRainForecastMm)} mm rain next week. Applying urea now risks runoff pollution.`,
    });
  }
  if (decision.drain && crop.root_depth_cm >= 60 && soilMoisture < 50) {
    traps.push({
      id: 'smap_surface_depth',
      title: lang === 'vi' ? 'Bẫy SMAP 5 cm bề mặt!' : 'SMAP 5 cm Surface Trap!',
      message:
        lang === 'vi'
          ? `SMAP chỉ đo 5 cm đất mặt. Rễ ${crop.name.vi} sâu ${crop.root_depth_cm} cm vẫn đang thiếu nước ở tầng dưới!`
          : `SMAP only senses the top ~5 cm. ${crop.name.en} roots (${crop.root_depth_cm} cm) still need moisture!`,
    });
  }
  if (decision.irrigate && soilMoisture > 72) {
    traps.push({
      id: 'over_irrigation',
      title: lang === 'vi' ? 'Cảnh báo Tưới dư thừa' : 'Over-Irrigation Warning',
      message:
        lang === 'vi'
          ? 'Độ ẩm vùng rễ đang >72%. Tưới thêm sẽ gây lãng phí nước và giảm điểm Nước.'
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
          ? `Nhiệt độ NASA T2M (${weekObs.t2m_c}°C) đo ngoài trời ở độ cao 2 m. Cộng độ ẩm ${weekObs.rh_pct}% khiến THI=${thi}, vật nuôi trong chuồng bị stress nhiệt!`
          : `NASA T2M (${weekObs.t2m_c}°C) is at 2 m open air. Combined with ${weekObs.rh_pct}% RH, THI=${thi} stresses barn livestock.`,
    });
  }
  if (resolutionM >= 50000) {
    traps.push({
      id: 'coarse_resolution',
      title: lang === 'vi' ? 'Ô lưới thô 50 km (POWER)' : 'Coarse 50 km Grid Pixel',
      message:
        lang === 'vi'
          ? 'Một ô 50 km gộp chung cả sông, phố và đồng ruộng. Hãy kéo Ống kính độ phân giải sang 375 m / 30 m để giảm sai số!'
          : 'A 50 km pixel mixes rivers, towns, and farms. Slide the Resolution Lens to 375 m / 30 m.',
    });
  }
  return traps;
}

export function stepWeek(state, weekWeather, idx, decision, crop, livestock, config) {
  const areaHa = config.scaleMode === 'smallholder' ? 1 : 50;
  const penaltyMult = config.scaleMode === 'smallholder' ? 1 : 1.6;
  const next = {
    ...state,
    events: [...state.events],
  };

  next.gdd += Math.max(0, weekWeather.t2m_c - crop.gdd_base_c) * 7;

  let evapMm = Math.max(8, weekWeather.solar_mj_m2 * 1.15 + Math.max(0, weekWeather.t2m_c - 18) * 0.7);
  if (config.hasMulch) evapMm *= 0.8;

  let irrigMm = 0;
  if (decision.irrigate) {
    irrigMm = config.hasDrip ? 32 : 45;
    next.cashUsd -= (config.hasDrip ? 15 : 25) * areaHa;
    if (next.soilMoisture > 68) {
      next.waterEfficiency = Math.max(20, next.waterEfficiency - 10 * penaltyMult);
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
      next.yieldFactor = Math.min(1.3, next.yieldFactor + 0.05);
      next.soilHealth = Math.max(20, next.soilHealth - 1);
    }
  } else if (decision.fertilizer === 'organic') {
    next.soilHealth = Math.min(100, next.soilHealth + livestock.organic_manure_bonus * 0.6);
    next.yieldFactor = Math.min(1.28, next.yieldFactor + 0.025);
  }

  if (crop.soil_n_bonus) {
    next.soilHealth = Math.min(100, next.soilHealth + crop.soil_n_bonus * 0.15);
  }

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

export function finalizeSeason(state, crop, livestock, config) {
  const areaHa = config.scaleMode === 'smallholder' ? 1 : 50;
  const maturityRatio = Math.min(1.05, Math.max(0.6, state.gdd / crop.gdd_maturity));
  const cropKg = Number((crop.base_yield_kg_per_ha * areaHa * state.yieldFactor * maturityRatio).toFixed(1));
  const grossRevenue = Number((cropKg * crop.price_per_kg_usd + livestock.base_output_usd_per_ha * areaHa * state.livestockFactor).toFixed(2));
  const cleanWater = Math.max(0, 100 - state.pollution);
  const sustScore = 0.35 * state.waterEfficiency + 0.35 * state.soilHealth + 0.3 * cleanWater;
  const sustMult = Number(Math.max(0.5, Math.min(1.5, 0.5 + sustScore / 100)).toFixed(3));
  const finalReward = Number((grossRevenue * sustMult).toFixed(2));
  return {
    areaHa,
    cropKg,
    grossRevenue,
    sustScore: Number(sustScore.toFixed(1)),
    sustMult,
    finalReward,
  };
}

export function runStressTestJS(seasonsByYear, decisions, crop, livestock, config) {
  const areaHa = config.scaleMode === 'smallholder' ? 1 : 50;
  const baselineCost = (crop.seed_cost_per_ha_usd + 150) * areaHa;
  const results = [];
  let profitable = 0;

  for (const year of Object.keys(seasonsByYear).sort()) {
    let st = {
      soilMoisture: 55,
      soilHealth: 82,
      pollution: 0,
      waterEfficiency: 90,
      gdd: 0,
      yieldFactor: 1,
      livestockFactor: 1,
      cashUsd: config.scaleMode === 'smallholder' ? 1200 : 18000,
      events: [],
    };
    const weeks = seasonsByYear[year];
    weeks.forEach((w, idx) => {
      st = stepWeek(st, w, idx, decisions[idx] || {}, crop, livestock, config);
    });
    const fin = finalizeSeason(st, crop, livestock, config);
    const ok = fin.finalReward > baselineCost;
    if (ok) profitable++;
    results.push({ year, ...fin, ok });
  }
  return {
    yearsTested: results.length,
    profitableYears: profitable,
    survivalPct: results.length ? Math.round((100 * profitable) / results.length) : 0,
    results,
  };
}
