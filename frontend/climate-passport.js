/**
 * Climate Passport & Location Service (Bản 2 — Team SIRIUS)
 * Upgraded from Nam Anh's locationService & taoHoChieuKhiHau:
 *  - Fixes broken API URLs & filters NASA POWER -999 missing values
 *  - Fetches real elevation + 5-point terrain slope (Open-Meteo Elevation + Open-Elevation fallback)
 *  - Caches elevation/slope in localStorage
 *  - Evaluates crop suitability using BOTH min & max rainfall + temperature windows
 */

const STORAGE_KEY = 'NASA_FARM_USER_COORDS';

export function getSavedSessionLocation() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

export async function requestBrowserLocation(isAllowed = true) {
  if (!isAllowed) {
    try { sessionStorage.removeItem(STORAGE_KEY); } catch (_) {}
    return {
      status: 'SKIPPED',
      coords: null,
      message: {
        vi: 'Đã bỏ qua định vị. Bạn có thể chấm trực tiếp lên bản đồ thế giới.',
        en: 'Location skipped. Click anywhere on the world map to pick your farm.',
      },
    };
  }

  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve({
        status: 'UNSUPPORTED',
        coords: null,
        message: {
          vi: 'Trình duyệt không hỗ trợ GPS. Hãy chọn vị trí thủ công trên bản đồ.',
          en: 'Geolocation is not supported. Please pick a spot on the map.',
        },
      });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = {
          lat: Number(position.coords.latitude.toFixed(4)),
          lon: Number(position.coords.longitude.toFixed(4)),
          source: 'GPS_LIVE',
        };
        try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(coords)); } catch (_) {}
        resolve({
          status: 'SUCCESS',
          coords,
          message: {
            vi: `Đã lấy tọa độ thực (${coords.lat}°, ${coords.lon}°), chỉ lưu cục bộ trên trình duyệt.`,
            en: `Captured GPS (${coords.lat}°, ${coords.lon}°), stored locally in browser session only.`,
          },
        });
      },
      () => {
        try { sessionStorage.removeItem(STORAGE_KEY); } catch (_) {}
        resolve({
          status: 'DENIED',
          coords: null,
          message: {
            vi: 'Không thể truy cập GPS. Bạn vẫn có thể chọn điểm bất kỳ trên bản đồ.',
            en: 'GPS access unavailable. You can click any land coordinate on the map.',
          },
        });
      },
      { timeout: 8000, maximumAge: 300000 }
    );
  });
}

/**
 * Fetch real elevation (m) & estimated terrain slope (deg) via Open-Meteo Elevation API
 * (5-point stencil ~1.1 km around lat/lon) with fallback to Open-Elevation API.
 */
export async function fetchRealElevationAndSlope(lat, lon) {
  const latR = Number(lat.toFixed(3));
  const lonR = Number(lon.toFixed(3));
  const cacheKey = `sirius_dem_${latR}_${lonR}`;

  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) return JSON.parse(cached);
  } catch (_) {}

  const d = 0.01; // ~1.11 km
  const lats = [latR, latR + d, latR - d, latR, latR].join(',');
  const lons = [lonR, lonR, lonR, lonR + d, lonR - d].join(',');

  // Primary: Open-Meteo Elevation API (CORS-friendly, Copernicus DEM 90m / NASADEM aligned)
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lons}`);
    if (res.ok) {
      const json = await res.json();
      const arr = json?.elevation;
      if (Array.isArray(arr) && arr.length >= 5 && Number.isFinite(arr[0])) {
        const elevM = Math.max(0, Math.round(arr[0]));
        const distM = 1110;
        const dy = Math.abs(arr[1] - arr[2]) / (2 * distM);
        const dx = Math.abs(arr[3] - arr[4]) / (2 * distM * Math.max(0.25, Math.cos((latR * Math.PI) / 180)));
        const slopeDeg = Number(Math.max(0.2, Math.min(28, (Math.atan(Math.hypot(dx, dy)) * 180) / Math.PI)).toFixed(1));
        const result = { elevation_m: elevM, slope_deg: slopeDeg, source: 'DEM_LIVE' };
        try { localStorage.setItem(cacheKey, JSON.stringify(result)); } catch (_) {}
        return result;
      }
    }
  } catch (_) {}

  // Secondary fallback: Open-Elevation API
  try {
    const res2 = await fetch(`https://api.open-elevation.com/api/v1/lookup?locations=${latR},${lonR}`);
    if (res2.ok) {
      const json2 = await res2.json();
      const e = json2?.results?.[0]?.elevation;
      if (Number.isFinite(e)) {
        const result = { elevation_m: Math.max(0, Math.round(e)), slope_deg: 1.5, source: 'OPEN_ELEVATION' };
        try { localStorage.setItem(cacheKey, JSON.stringify(result)); } catch (_) {}
        return result;
      }
    }
  } catch (_) {}

  return null;
}

/**
 * Evaluate natural hazards & top suitable crops (checking BOTH min and max rainfall/temp).
 */
export function buildClimatePassport(clim, elevM, slopeDeg, profiles) {
  const tAnn = clim?.t2m_annual ?? 25;
  const rainAnn = clim?.rain_annual_mm ?? 1200;
  const wsAnn = clim?.ws2m_annual_ms ?? 2.4;
  const rhAnn = Array.isArray(clim?.rh_monthly) && clim.rh_monthly.length
    ? Math.round(clim.rh_monthly.reduce((a, b) => a + b, 0) / clim.rh_monthly.length)
    : 70;

  const hazards = [];
  if (rainAnn >= 1650 && elevM < 25) {
    hazards.push({
      vi: 'Nguy cơ ngập úng & rửa trôi đạm cao (Mưa lớn + Địa hình thấp)',
      en: 'High flood & nitrogen leaching risk (Heavy rain + Low elevation)',
    });
  }
  if (slopeDeg >= 3.5 && rainAnn >= 1100) {
    hazards.push({
      vi: `Nguy cơ xói mòn đất dốc (${slopeDeg}°) khi mưa dông`,
      en: `Slope erosion risk (${slopeDeg}°) during intense rainfall`,
    });
  }
  if (rainAnn < 550) {
    hazards.push({
      vi: 'Nguy cơ hạn hán kéo dài — cần ưu tiên Tưới nhỏ giọt & Phủ rơm',
      en: 'Prolonged drought risk — prioritize drip irrigation & mulching',
    });
  }
  if (tAnn >= 27.5 && rhAnn >= 65) {
    hazards.push({
      vi: 'Nguy cơ stress nhiệt vật nuôi (THI cao) trong các đợt nắng nóng',
      en: 'Elevated livestock heat stress (THI) risk during hot spells',
    });
  }
  if (wsAnn >= 3.4) {
    hazards.push({
      vi: `Gió mạnh (${wsAnn} m/s) làm bốc hơi ẩm mặt đất SMAP 5 cm rất nhanh`,
      en: `Strong wind (${wsAnn} m/s) accelerates 5 cm SMAP surface drying`,
    });
  }
  if (hazards.length === 0) {
    hazards.push({
      vi: 'Khí hậu tương đối ôn hòa, thuận lợi cho luân canh đa dạng',
      en: 'Moderately balanced climate suited for diverse crop rotation',
    });
  }

  // Crop suitability scoring (checks both min & max rain/temp)
  const crops = profiles?.crops || [];
  const scoredCrops = crops.map((c) => {
    const [tOptMin, tOptMax] = c.temp_opt_c || [18, 30];
    const [rMin, rMax] = c.rain_season_mm || [350, 1200];
    const seasonRainEst = rainAnn * 0.45;
    let score = 100;
    if (tAnn < tOptMin) score -= Math.min(45, (tOptMin - tAnn) * 4.5);
    if (tAnn > tOptMax) score -= Math.min(45, (tAnn - tOptMax) * 5.0);
    if (seasonRainEst < rMin) score -= Math.min(40, ((rMin - seasonRainEst) / Math.max(100, rMin)) * 55);
    if (seasonRainEst > rMax && !c.flood_tolerant) {
      score -= Math.min(35, ((seasonRainEst - rMax) / Math.max(200, rMax)) * 40);
    }
    return {
      id: c.id,
      icon: c.icon || '🌱',
      name: c.name,
      score: Math.max(15, Math.min(100, Math.round(score))),
    };
  }).sort((a, b) => b.score - a.score);

  return {
    tAnn,
    rainAnn,
    rhAnn,
    wsAnn,
    elevM,
    slopeDeg,
    hazards,
    topCrops: scoredCrops.slice(0, 3),
  };
}
