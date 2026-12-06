/**
 * Farm with NASA — Resilient Data Loader & On-Demand Station Shards
 * Loads ~450 KB per station on demand instead of fetching the full 4.5 MB archive upfront,
 * and validates HTTP responses + timeouts for live NASA POWER API queries.
 */

const DATA_VERSION = '20261206a';
const inFlightStations = new Map();

export async function fetchJsonWithTimeout(url, { timeoutMs = 12000, ...fetchOpts } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...fetchOpts, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} (${res.statusText || 'Request failed'}) for ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCoreMetadata() {
  const [regRes, profRes] = await Promise.all([
    fetchJsonWithTimeout(`./data/regions.json?v=${DATA_VERSION}`),
    fetchJsonWithTimeout(`./data/profiles.json?v=${DATA_VERSION}`),
  ]);
  return {
    regions: regRes.regions,
    profiles: profRes,
  };
}

/**
 * Loads daily 2006-2025 NASA POWER rows for a single station on demand and caches in dailyStationsMap.
 * Falls back to the bundled archive if a shard is unavailable.
 */
export async function ensureStationDaily(stationId, dailyStationsMap) {
  if (!stationId) return null;
  if (Array.isArray(dailyStationsMap[stationId]) && dailyStationsMap[stationId].length > 0) {
    return dailyStationsMap[stationId];
  }
  if (inFlightStations.has(stationId)) {
    return inFlightStations.get(stationId);
  }
  const job = (async () => {
    try {
      const shard = await fetchJsonWithTimeout(`./data/stations/${encodeURIComponent(stationId)}.json?v=${DATA_VERSION}`, {
        timeoutMs: 15000,
      });
      if (Array.isArray(shard?.rows) && shard.rows.length > 0) {
        dailyStationsMap[stationId] = shard.rows;
        return shard.rows;
      }
      throw new Error(`Empty station shard for ${stationId}`);
    } catch (shardErr) {
      console.warn(`[FarmWithNASA] Station shard load failed for "${stationId}", falling back to full archive:`, shardErr);
      try {
        const full = await fetchJsonWithTimeout(`./data/daily_2006_2025.json?v=${DATA_VERSION}`, {
          timeoutMs: 25000,
        });
        if (full?.stations && typeof full.stations === 'object') {
          Object.assign(dailyStationsMap, full.stations);
          return dailyStationsMap[stationId] || null;
        }
      } catch (archiveErr) {
        console.warn('[FarmWithNASA] Archive fallback also failed:', archiveErr);
      }
      return null;
    } finally {
      inFlightStations.delete(stationId);
    }
  })();

  inFlightStations.set(stationId, job);
  return job;
}

export async function fetchLiveNasaPowerClimatology(latR, lonR) {
  const url = `https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=T2M,PRECTOTCORR,ALLSKY_SFC_SW_DWN,RH2M,WS2M&community=AG&longitude=${lonR}&latitude=${latR}&format=JSON`;
  const data = await fetchJsonWithTimeout(url, { timeoutMs: 12000 });
  const p = data?.properties?.parameter;
  if (!p || !p.T2M || !p.PRECTOTCORR) {
    throw new Error('NASA POWER climatology payload missing required parameters');
  }
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const cleanC = (v, def) => (v == null || v <= -900 ? def : Number(Number(v).toFixed(2)));
  const tMonthly = months.map((m) => cleanC(p.T2M[m], 25));
  return {
    t2m_monthly: tMonthly,
    t2m_min_month: Math.min(...tMonthly),
    t2m_max_month: Math.max(...tMonthly),
    rain_monthly_mm_day: months.map((m) => cleanC(p.PRECTOTCORR[m], 2)),
    solar_monthly: months.map((m) => cleanC(p.ALLSKY_SFC_SW_DWN?.[m], 18)),
    rh_monthly: months.map((m) => cleanC(p.RH2M?.[m], 68)),
    ws2m_monthly: p.WS2M ? months.map((m) => cleanC(p.WS2M[m], 2.2)) : months.map(() => 2.2),
    t2m_annual: cleanC(p.T2M.ANN, 25),
    rain_annual_mm: Number((cleanC(p.PRECTOTCORR.ANN, 3) * 365).toFixed(1)),
    ws2m_annual_ms: p.WS2M ? cleanC(p.WS2M.ANN, 2.2) : 2.2,
  };
}

export async function fetchLiveNasaPowerDaily(latR, lonR, yr, clim) {
  const dUrl = `https://power.larc.nasa.gov/api/temporal/daily/point?parameters=T2M,T2M_MAX,T2M_MIN,PRECTOTCORR,RH2M,GWETTOP,GWETROOT,WS2M,ALLSKY_SFC_SW_DWN&community=AG&longitude=${lonR}&latitude=${latR}&start=${yr}0101&end=${yr}1231&format=JSON`;
  const dData = await fetchJsonWithTimeout(dUrl, { timeoutMs: 15000 });
  const dp = dData?.properties?.parameter;
  if (!dp || !dp.T2M) {
    throw new Error('NASA POWER daily payload missing T2M');
  }
  const clean = (v, def) => (v == null || v <= -900 ? def : Number(Number(v).toFixed(2)));
  return Object.keys(dp.T2M).sort().map((dt) => [
    dt,
    clean(dp.T2M[dt], clim.t2m_annual),
    clean(dp.T2M_MAX?.[dt], clim.t2m_annual + 4),
    clean(dp.T2M_MIN?.[dt], clim.t2m_annual - 4),
    clean(dp.PRECTOTCORR?.[dt], 0),
    clean(dp.RH2M?.[dt], 65),
    clean(dp.GWETTOP?.[dt], 0.5),
    clean(dp.GWETROOT?.[dt], 0.55),
    clean(dp.WS2M?.[dt], clim.ws2m_annual_ms || 2.2),
    clean(dp.ALLSKY_SFC_SW_DWN?.[dt], 18.0),
  ]);
}
