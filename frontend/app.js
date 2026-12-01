import { Farm3DScene } from './farm-3d.js?v=20261130o';
import {
  attachAutoAnimate,
  bindThemeToggle,
  getSavedLangCode,
  initLangPicker,
  populateStars,
} from './ui-shell.js?v=20261130o';
import {
  classifyClimateGroup,
  computeFarmSustainability,
  computeTHI,
  computeUncertaintyBand,
  createInitialGrid,
  evaluateSuitability,
  evaluateTerrainCropSuitability,
  findClimateTwin,
  isAdjacentToUnlocked,
  resolutionMetersForLevel,
  runStressTestJS,
  simulatedForecast,
  stepOneDay,
} from './sim-core.js?v=20261130m';

const savedLang = getSavedLangCode();
let initialWorldCells = [];
try {
  const raw = localStorage.getItem('farm_with_nasa_world_cells');
  if (raw) initialWorldCells = JSON.parse(raw);
} catch (_) {}

const state = {
  langCode: savedLang,
  lang: savedLang === 'vi' ? 'vi' : 'en',
  regions: [],
  dailyStations: {},
  profiles: null,
  selectedStation: null,
  isFreeCoord: false,
  startYear: '2018',
  farm: null,
  farmCanvas: null,
  selectedTileIdx: 4, // Center tile of 3x3
  resLevel: 3,
  activeLayer: 'ndvi',
  viewOverlay: 'natural',
  activeDrawerTab: 'crops',
  cropDrawerSubTab: 'crops',
  lastFertAction: 'none',
  railCollapsed: false,
  isDemoMode: false,
  weekIrrigMm: 20,
  weekFertKg: 0,
  currentUser: null,
  currentDisasterKey: '',
  disasterAckKey: '',
  unlockedWorldCells: new Set(Array.isArray(initialWorldCells) ? initialWorldCells : []),
  setupMap: null,
  tabletMap: null,
  tabletGridLayer: null,
  gibsLayer: null,
  pixelCircle: null,
};

const GIBS_DATE = '2024-08-15';
const GIBS_LAYERS = {
  ndvi: 'MODIS_Terra_CorrectedReflectance_TrueColor',
  gpm: 'IMERG_Precipitation_Rate',
  smap: 'SMAP_L4_Analyzed_Root_Zone_Soil_Moisture',
};

async function init() {
  bindThemeToggle({ defaultMode: 'day' });
  populateStars('game-stars', 45);

  const [regRes, profRes, dailyRes] = await Promise.all([
    fetch('./data/regions.json?v=20261130n', { cache: 'no-store' }).then((r) => r.json()),
    fetch('./data/profiles.json?v=20261130n', { cache: 'no-store' }).then((r) => r.json()),
    fetch('./data/daily_2006_2025.json?v=20261130n', { cache: 'no-store' }).then((r) => r.json()),
  ]);
  state.regions = regRes.regions;
  state.profiles = profRes;
  state.dailyStations = dailyRes.stations;
  state.selectedStation = state.regions[0];

  populateStartYears();
  initSetupMap();
  bindEvents();
  initAuthGate();
  renderSetup();

  state.autoAnimate = await attachAutoAnimate([
    'drawer-body',
    'setup-rec-box',
    'station-buttons',
    'modal-body',
    'bottom-quick-actions',
    'farm-hud',
  ]);
}

function saveUserProgress() {
  if (!state.currentUser) return;
  try {
    const key = `farm_with_nasa_user_${state.currentUser}`;
    const existing = JSON.parse(localStorage.getItem(key) || '{}');
    const payload = {
      ...existing,
      username: state.currentUser,
      unlockedWorldCells: [...state.unlockedWorldCells],
      selectedStationId: state.selectedStation?.id || null,
      startYear: state.startYear,
      farmSnapshot: state.farm
        ? {
            stationId: state.farm.station.id,
            dayIdx: state.farm.dayIdx,
            dateStr: state.farm.dateStr,
            coins: state.farm.coins,
            waterTankPct: state.farm.waterTankPct,
            irrigLevel: state.farm.irrigLevel,
            totalUnlockedHa: state.farm.totalUnlockedHa,
            harvestedCount: state.farm.harvestedCount,
            trapsAvoided: state.farm.trapsAvoided,
            hasSatStation: state.farm.hasSatStation,
            grid: state.farm.grid,
            barns: state.farm.barns,
            barnUpgrades: state.farm.barnUpgrades,
          }
        : existing.farmSnapshot || null,
      savedAt: Date.now(),
    };
    localStorage.setItem(key, JSON.stringify(payload));
  } catch (_) {}
}

function loadUserProgress(username) {
  try {
    const raw = localStorage.getItem(`farm_with_nasa_user_${username}`);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (Array.isArray(data.unlockedWorldCells)) {
      state.unlockedWorldCells = new Set(data.unlockedWorldCells);
    }
    if (data.startYear) state.startYear = String(data.startYear);
    if (data.selectedStationId) {
      const found = state.regions.find((r) => r.id === data.selectedStationId);
      if (found) state.selectedStation = found;
    }
    if (data.farmSnapshot && state.dailyStations[data.farmSnapshot.stationId]) {
      const st = state.regions.find((r) => r.id === data.farmSnapshot.stationId) || state.selectedStation;
      const rows = state.dailyStations[st.id];
      const snap = data.farmSnapshot;
      const farm = createInitialFarmState(st, rows, snap.dayIdx || 0, state.profiles);
      farm.coins = snap.coins ?? farm.coins;
      farm.waterTankPct = snap.waterTankPct ?? farm.waterTankPct;
      farm.irrigLevel = snap.irrigLevel ?? farm.irrigLevel;
      farm.totalUnlockedHa = snap.totalUnlockedHa ?? farm.totalUnlockedHa;
      farm.harvestedCount = snap.harvestedCount ?? farm.harvestedCount;
      farm.trapsAvoided = snap.trapsAvoided ?? farm.trapsAvoided;
      farm.hasSatStation = Boolean(snap.hasSatStation);
      if (Array.isArray(snap.grid) && snap.grid.length === farm.grid.length) farm.grid = snap.grid;
      if (Array.isArray(snap.barns)) farm.barns = snap.barns;
      if (snap.barnUpgrades) farm.barnUpgrades = snap.barnUpgrades;
      state.farm = farm;
      return true;
    }
  } catch (_) {}
  return false;
}

function syncAuthTexts() {
  const L = state.lang;
  const t = document.getElementById('auth-title');
  const d = document.getElementById('auth-desc');
  const lu = document.getElementById('auth-lbl-user');
  const lp = document.getElementById('auth-lbl-pass');
  const sb = document.getElementById('auth-submit-btn');
  const db = document.getElementById('auth-demo-btn');
  if (t) t.textContent = L === 'vi' ? '👨‍🌾 Đăng nhập / Tạo tài khoản Nông trại' : '👨‍🌾 Player Login / Save Progress';
  if (d) d.textContent = L === 'vi'
    ? 'Nhập tên người dùng và mật khẩu để lưu lại toàn bộ tiến độ canh tác, Xu và các ô đã mở khóa khi thoát ra và quay lại.'
    : 'Enter a username and password to save your farm progress, coins, and unlocked cells across sessions.';
  if (lu) lu.textContent = L === 'vi' ? 'Tên người dùng' : 'Username';
  if (lp) lp.textContent = L === 'vi' ? 'Mật khẩu' : 'Password';
  if (sb) sb.textContent = L === 'vi' ? '🚀 Vào chơi & Lưu tiến độ' : '🚀 Enter & Save Progress';
  if (db) db.textContent = L === 'vi' ? '⚡ Chơi thử nhanh 1 phút (Không cần mật khẩu)' : '⚡ Quick 1-Min Demo (No Password)';
}

function initAuthGate() {
  const modal = document.getElementById('auth-modal');
  const form = document.getElementById('auth-form');
  const errEl = document.getElementById('auth-error');
  const pill = document.getElementById('user-pill');
  const nameLbl = document.getElementById('user-name-label');
  if (!modal || !form) return;

  const activateUser = (username) => {
    state.currentUser = username;
    state.isDemoMode = false;
    try { localStorage.setItem('farm_with_nasa_active_user', username); } catch (_) {}
    if (nameLbl) nameLbl.textContent = username;
    if (pill) pill.classList.remove('hidden');
    modal.classList.add('hidden');
    const hasSavedFarm = loadUserProgress(username);
    renderSetup();
    if (hasSavedFarm && state.farm) {
      startFarmGame({ resumeSaved: true });
    }
  };

  if (pill) {
    pill.onclick = () => {
      saveUserProgress();
      state.currentUser = null;
      try { localStorage.removeItem('farm_with_nasa_active_user'); } catch (_) {}
      pill.classList.add('hidden');
      syncAuthTexts();
      modal.classList.remove('hidden');
    };
  }

  const demoBtn = document.getElementById('auth-demo-btn');
  if (demoBtn) {
    demoBtn.onclick = () => {
      state.currentUser = 'demo';
      state.isDemoMode = true;
      if (nameLbl) nameLbl.textContent = 'Demo';
      if (pill) pill.classList.remove('hidden');
      modal.classList.add('hidden');
      state.selectedStation = state.regions[0];
      state.startYear = '2018';
      startFarmGame({ resumeSaved: false });
      // Pre-seed 2 plots so players/judges immediately experience SMAP trap -> Ground-Truth -> Harvest -> Report
      const p5 = state.farm.grid[4];
      p5.cropId = 'rice';
      p5.gdd = 1220;
      p5.stage = 'flowering';
      p5.moisture = 36;
      const p6 = state.farm.grid[5];
      p6.cropId = 'maize';
      p6.gdd = 720;
      p6.stage = 'vegetative';
      state.farm.alerts.unshift({
        type: 'demo',
        text: state.lang === 'vi'
          ? '⚡ Chế độ Chơi thử nhanh: Thửa #5 sắp trổ bông! Bấm 🔍 Thăm đồng (±3%) rồi ⏩ +1 Tuần >> để thu hoạch.'
          : '⚡ Quick Demo: Plot #5 is flowering! Click 🔍 ±3% Ground-Truth then ⏩ +1 Week >> to harvest.',
      });
      renderFarmScreen();
    };
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    const u = document.getElementById('auth-username').value.trim();
    const p = document.getElementById('auth-password').value;
    errEl.classList.add('hidden');
    const key = `farm_with_nasa_user_${u}`;
    let existing = null;
    try { existing = JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) {}
    if (existing && existing.password && existing.password !== p) {
      errEl.textContent = state.lang === 'vi' ? '❌ Sai mật khẩu cho tài khoản này!' : '❌ Incorrect password for this username!';
      errEl.classList.remove('hidden');
      return;
    }
    if (!existing) {
      try { localStorage.setItem(key, JSON.stringify({ username: u, password: p, unlockedWorldCells: [] })); } catch (_) {}
    }
    activateUser(u);
  };

  let active = null;
  try { active = localStorage.getItem('farm_with_nasa_active_user'); } catch (_) {}
  const isQuickDemo = new URLSearchParams(window.location.search).get('demo') === '1';
  if (isQuickDemo && demoBtn) {
    demoBtn.click();
  } else if (active) {
    activateUser(active);
  } else {
    syncAuthTexts();
    modal.classList.remove('hidden');
  }
}

function populateStartYears() {
  const sel = document.getElementById('start-year-select');
  sel.innerHTML = '';
  for (let y = 2016; y <= 2022; y++) {
    const opt = document.createElement('option');
    opt.value = String(y);
    const badge = state.lang === 'vi' ? ' (Bảng xếp hạng chính thức)' : ' (Official Leaderboard)';
    opt.textContent = `${y}-01-01${y === 2018 ? badge : ''}`;
    if (y === 2018) opt.selected = true;
    sel.appendChild(opt);
  }
}

const CLIMATE_COLORS = {
  1: '#22c55e', // Nhom 1: Tropical humid
  2: '#f59e0b', // Nhom 2: Savanna / Semi-arid
  3: '#fb923c', // Nhom 3: Dryland / Arid
  4: '#38bdf8', // Nhom 4: Temperate / Mediterranean
  5: '#818cf8', // Nhom 5: Continental / Highland
};

function isLandCoordinate(lat, lon) {
  // Continental & major island bounding boxes (excludes open oceans & seas)
  const boxes = [
    // North & Central America
    [49, 72, -168, -53], [25, 50, -126, -65], [14, 32, -118, -83], [7, 19, -92, -77],
    // Caribbean
    [17, 24, -85, -65],
    // South America
    [-5, 13, -81, -34], [-25, -5, -78, -35], [-55, -25, -75, -52],
    // Europe & UK/Ireland/Scandinavia
    [36, 60, -10, 40], [50, 61, -11, 2], [55, 71, 4, 32],
    // Africa & Madagascar
    [15, 37, -18, 52], [-12, 16, -18, 51], [-35, -12, 11, 41], [-26, -12, 43, 51],
    // Middle East & Asia Mainland
    [12, 42, 34, 62], [40, 74, 40, 145], [20, 42, 62, 123], [8, 28, 68, 110],
    // Japan, Taiwan, Philippines, Indonesia, SE Asia Islands
    [30, 46, 129, 146], [5, 22, 117, 127], [-11, 6, 95, 141],
    // Australia & New Zealand
    [-39, -11, 113, 154], [-47, -34, 166, 179],
    // Greenland
    [60, 82, -60, -18],
  ];
  return boxes.some(([s, n, w, e]) => lat >= s && lat <= n && lon >= w && lon <= e);
}

function estimateCellClimateGroup(lat, lon) {
  const absLat = Math.abs(lat);
  if (absLat < 16) {
    // Equatorial humid vs Sahel/dry belts
    return (lon > -18 && lon < 52 && lat > 8) || (lon > -72 && lon < -34 && lat < -4 && lat > -16) ? 2 : 1;
  }
  if (absLat < 32) {
    if ((lon > -15 && lon < 62) || (lon > 112 && lon < 148 && lat < 0) || (lon > -118 && lon < -96 && lat > 20)) return 3;
    if (lon > 95 && lon < 125 && lat > 15) return 1;
    return 2;
  }
  if (absLat < 47) {
    return (lon > -105 && lon < -75) || (lon > 45 && lon < 90) ? 5 : 4;
  }
  return 5;
}

function initSetupMap() {
  if (typeof L === 'undefined') return;
  const worldBounds = [[-82, -180], [82, 180]];
  state.setupMap = L.map('setup-map', {
    minZoom: 1,
    maxZoom: 12,
    maxBounds: worldBounds,
    maxBoundsViscosity: 1.0,
    worldCopyJump: false,
  }).setView([18, 12], 1);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OSM',
    noWrap: true,
    bounds: worldBounds,
  }).addTo(state.setupMap);

  const canvasRenderer = L.canvas({ padding: 0.25 });
  const gridLayer = L.layerGroup().addTo(state.setupMap);
  const drawWorldGrid = () => {
    gridLayer.clearLayers();
    const zoom = state.setupMap.getZoom();
    const step = zoom >= 5 ? 0.5 : zoom >= 3 ? 5 : 10;
    const b = state.setupMap.getBounds();
    const minLat = Math.max(-60, Math.floor(b.getSouth() / step) * step);
    const maxLat = Math.min(75, Math.ceil(b.getNorth() / step) * step);
    const minLon = Math.max(-180, Math.floor(b.getWest() / step) * step);
    const maxLon = Math.min(180, Math.ceil(b.getEast() / step) * step);
    if (((maxLat - minLat) / step) * ((maxLon - minLon) / step) > 900) return;

    const selLat = state.selectedStation?.lat;
    const selLon = state.selectedStation?.lon;

    for (let lat = minLat; lat < maxLat; lat += step) {
      for (let lon = minLon; lon < maxLon; lon += step) {
        const cLat = lat + step / 2;
        const cLon = lon + step / 2;
        if (!isLandCoordinate(cLat, cLon)) continue;
        const grp = estimateCellClimateGroup(cLat, cLon);
        const col = CLIMATE_COLORS[grp] || '#38bdf8';
        const isSel = selLat >= lat && selLat < lat + step && selLon >= lon && selLon < lon + step;

        const rect = L.rectangle([[lat, lon], [lat + step, lon + step]], {
          renderer: canvasRenderer,
          color: isSel ? '#facc15' : col,
          weight: isSel ? 2.2 : 0.65,
          fillColor: col,
          fillOpacity: isSel ? 0.42 : 0.24,
        }).addTo(gridLayer);
        rect.on('click', () => {
          if (step > 0.5 && state.setupMap.getZoom() < 5) {
            state.setupMap.setView([cLat, cLon], 5);
          } else {
            loadCustomCoordinate(cLat, cLon);
          }
        });
      }
    }
  };
  state.setupMap.on('click', (e) => {
    if (!isLandCoordinate(e.latlng.lat, e.latlng.lng)) {
      alert(state.lang === 'vi'
        ? '🌊 Vùng biển/đại dương không thể trồng cây hay chăn nuôi — hãy chọn vùng đất liền!'
        : '🌊 Ocean/sea areas cannot be farmed — please select a land coordinate!');
    }
  });
  state.setupMap.on('zoomend moveend', drawWorldGrid);
  state.drawSetupGrid = drawWorldGrid;
  drawWorldGrid();

  state.regions.forEach((r) => {
    const col = CLIMATE_COLORS[r.climate_group] || '#38bdf8';
    L.circleMarker([r.lat, r.lon], {
      radius: 7,
      color: '#ffffff',
      weight: 2,
      fillColor: col,
      fillOpacity: 0.95,
    })
      .addTo(state.setupMap)
      .bindPopup(`${r.climate_group_name.en}: ${r.name.en}`)
      .on('click', () => {
        state.selectedStation = r;
        state.isFreeCoord = false;
        renderSetup();
      });
  });
}

function initTabletMap() {
  if (typeof L === 'undefined') return;
  const worldBounds = [[-82, -180], [82, 180]];
  if (!state.tabletMap) {
    state.tabletMap = L.map('tablet-map', {
      minZoom: 1,
      maxZoom: 13,
      maxBounds: worldBounds,
      maxBoundsViscosity: 1.0,
      worldCopyJump: false,
    }).setView([state.selectedStation.lat, state.selectedStation.lon], 2);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OSM',
      noWrap: true,
      bounds: worldBounds,
    }).addTo(state.tabletMap);
    state.tabletCanvas = L.canvas({ padding: 0.25 });
    state.tabletGridLayer = L.layerGroup().addTo(state.tabletMap);
    state.tabletMap.on('zoomend moveend', () => drawTabletWorldColors());
  }
  updateTabletMapLayer();
}

function drawTabletWorldColors() {
  if (!state.tabletMap || !state.tabletGridLayer || typeof L === 'undefined') return;
  state.tabletGridLayer.clearLayers();
  const zoom = state.tabletMap.getZoom();
  const cellStep = zoom >= 7 ? 0.5 : zoom >= 4 ? 3 : 10;
  const b = state.tabletMap.getBounds();
  const minLat = Math.max(-70, Math.floor(b.getSouth() / cellStep) * cellStep);
  const maxLat = Math.min(75, Math.ceil(b.getNorth() / cellStep) * cellStep);
  const minLon = Math.max(-180, Math.floor(b.getWest() / cellStep) * cellStep);
  const maxLon = Math.min(180, Math.ceil(b.getEast() / cellStep) * cellStep);
  if (((maxLat - minLat) / cellStep) * ((maxLon - minLon) / cellStep) > 950) return;

  const lat0 = state.selectedStation.lat;
  const lon0 = state.selectedStation.lon;
  const obs = state.farm?.lastObs;

  for (let lat = minLat; lat < maxLat; lat += cellStep) {
    for (let lon = minLon; lon < maxLon; lon += cellStep) {
      const cLat = lat + cellStep / 2;
      const cLon = lon + cellStep / 2;
      const absLat = Math.abs(cLat);
      const wave = Math.sin(cLon * 0.08 + cLat * 0.12) * 0.15;
      const distFarm = Math.hypot(cLat - lat0, cLon - lon0);
      const localWeight = Math.max(0, 1 - distFarm / 18);
      let fill = '#22c55e';

      if (state.activeLayer === 'ndvi') {
        const baseNdvi = absLat < 15 ? 0.72 : absLat < 35 ? 0.42 : absLat < 58 ? 0.56 : 0.25;
        const v = Math.max(0.12, Math.min(0.92, baseNdvi + wave + localWeight * 0.08));
        fill = v >= 0.65 ? '#16a34a' : v >= 0.4 ? '#84cc16' : '#eab308';
      } else if (state.activeLayer === 'gpm') {
        const baseRain = absLat < 15 ? 24 : absLat < 32 ? 6 : 12;
        const rLocal = obs ? obs.rainMm * localWeight + baseRain * (1 - localWeight) : baseRain;
        const r = Math.max(0, rLocal + wave * 18);
        fill = r >= 25 ? '#1d4ed8' : r >= 8 ? '#0ea5e9' : '#bae6fd';
      } else {
        const baseSm = absLat < 15 ? 74 : absLat < 32 ? 32 : 55;
        const smLocal = obs ? obs.gwettop * 100 * localWeight + baseSm * (1 - localWeight) : baseSm;
        const sm = Math.max(10, Math.min(95, smLocal + wave * 35));
        fill = sm >= 75 ? '#0284c7' : sm >= 38 ? '#22c55e' : '#d97706';
      }

      L.rectangle([[lat, lon], [lat + cellStep, lon + cellStep]], {
        renderer: state.tabletCanvas,
        color: fill,
        weight: 0.3,
        fillColor: fill,
        fillOpacity: 0.38,
      }).addTo(state.tabletGridLayer);
    }
  }
}

function updateTabletMapLayer() {
  if (!state.tabletMap || typeof L === 'undefined') return;
  if (state.gibsLayer) {
    state.tabletMap.removeLayer(state.gibsLayer);
    state.gibsLayer = null;
  }
  if (state.pixelCircle) state.tabletMap.removeLayer(state.pixelCircle);

  const lat0 = state.selectedStation.lat;
  const lon0 = state.selectedStation.lon;
  const effectiveRes = state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel);
  state.pixelCircle = L.circle([lat0, lon0], {
    radius: Math.max(25000, effectiveRes * 1.1),
    color: '#0f172a',
    weight: 2,
    fillOpacity: 0.08,
  }).addTo(state.tabletMap);
  state.tabletMap.setView([lat0, lon0], effectiveRes >= 50000 ? 3 : effectiveRes >= 375 ? 5 : 7);
  drawTabletWorldColors();
}

async function loadCustomCoordinate(lat, lon) {
  const latR = Number(lat.toFixed(2));
  const lonR = Number(lon.toFixed(2));
  const cacheKey = `farm_nasa_clim_${latR}_${lonR}`;
  let clim = null;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) clim = JSON.parse(cached);
  } catch (_) {}

  if (!clim) {
    try {
      const url = `https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=T2M,PRECTOTCORR,ALLSKY_SFC_SW_DWN,RH2M&community=AG&longitude=${lonR}&latitude=${latR}&format=JSON`;
      const data = await fetch(url).then((r) => r.json());
      const p = data.properties.parameter;
      const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
      const tMonthly = months.map((m) => Number(p.T2M[m].toFixed(2)));
      clim = {
        t2m_monthly: tMonthly,
        t2m_min_month: Math.min(...tMonthly),
        t2m_max_month: Math.max(...tMonthly),
        rain_monthly_mm_day: months.map((m) => Number(p.PRECTOTCORR[m].toFixed(2))),
        solar_monthly: months.map((m) => Number(p.ALLSKY_SFC_SW_DWN[m].toFixed(2))),
        rh_monthly: months.map((m) => Number(p.RH2M[m].toFixed(1))),
        t2m_annual: Number(p.T2M.ANN.toFixed(2)),
        rain_annual_mm: Number((p.PRECTOTCORR.ANN * 365).toFixed(1)),
      };
      localStorage.setItem(cacheKey, JSON.stringify(clim));
    } catch (_) {
      alert(state.lang === 'vi' ? 'Không gọi được NASA POWER live; giữ trạm gần nhất.' : 'Live NASA POWER unavailable; keeping selected station.');
      return;
    }
  }

  const grp = classifyClimateGroup(clim.t2m_min_month, clim.t2m_max_month, clim.rain_annual_mm);
  const twin = findClimateTwin(clim, state.regions);
  state.isFreeCoord = true;
  state.selectedStation = {
    ...twin.region,
    id: twin.region.id, // borrow daily series from closest twin when offline
    climate_group: grp.group,
    climate_group_name: { en: grp.en, vi: grp.vi },
    name: { en: `Free Farm (${latR}°, ${lonR}°)`, vi: `Tọa độ Tự do (${latR}°, ${lonR}°)` },
    lat: latR,
    lon: lonR,
    climatology: clim,
  };
  renderSetup();
}

function bindEvents() {
  initLangPicker({
    onSelect: (code) => {
      state.langCode = code;
      state.lang = code === 'vi' ? 'vi' : 'en';
      renderSetup();
      if (state.farm) renderFarmScreen();
    },
  });
  document.getElementById('btn-geolocate').onclick = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => loadCustomCoordinate(pos.coords.latitude, pos.coords.longitude));
  };
  document.getElementById('start-year-select').onchange = (e) => { state.startYear = e.target.value; };
  document.getElementById('btn-start-game').onclick = () => startFarmGame();
  const skipBtn = document.getElementById('btn-smart-skip');
  if (skipBtn) skipBtn.onclick = advanceOneWeek;
  const openTabBtn = document.getElementById('btn-open-tablet');
  if (openTabBtn) openTabBtn.onclick = openTablet;
  const tabletModalEl = document.getElementById('tablet-modal');
  const actionModalEl = document.getElementById('action-modal');
  document.getElementById('btn-close-tablet').onclick = () => tabletModalEl.classList.add('hidden');
  document.getElementById('btn-close-modal').onclick = () => actionModalEl.classList.add('hidden');
  tabletModalEl.onclick = (e) => { if (e.target === tabletModalEl) tabletModalEl.classList.add('hidden'); };
  actionModalEl.onclick = (e) => { if (e.target === actionModalEl) actionModalEl.classList.add('hidden'); };
  const closeDrw = document.getElementById('btn-close-drawer');
  if (closeDrw) closeDrw.onclick = () => { state.activeDrawerTab = null; if (state.farm) renderFarmScreen(); };
  document.getElementById('farm-alerts').onclick = openTablet;
  const toggleRail = document.getElementById('btn-toggle-rail');
  if (toggleRail) {
    toggleRail.onclick = () => {
      state.railCollapsed = !state.railCollapsed;
      document.getElementById('left-icon-rail')?.classList.toggle('collapsed', state.railCollapsed);
      toggleRail.classList.toggle('collapsed', state.railCollapsed);
    };
  }
  document.getElementById('btn-back-farm').onclick = () => showScreen('farm');
  document.getElementById('btn-new-world').onclick = () => showScreen('setup');
  document.getElementById('btn-run-stress').onclick = renderIndependentStressTest;
  document.getElementById('btn-dict').onclick = openDictionaryModal;
  document.getElementById('btn-limits').onclick = openDataLimitsModal;
  const shareBtn = document.getElementById('btn-share-report');
  if (shareBtn) {
    shareBtn.onclick = () => {
      const L = state.lang;
      const sust = state.farm ? computeFarmSustainability(state.farm) : { mult: 1 };
      const msg = L === 'vi'
        ? `Farm with NASA — ${state.farm?.station?.name?.vi || ''}: Hệ số bền vững ×${sust.mult}, ${state.farm?.coins || 0} Xu.`
        : `Farm with NASA — ${state.farm?.station?.name?.en || ''}: Sustainability ×${sust.mult}, ${state.farm?.coins || 0} Coins.`;
      if (navigator.clipboard) navigator.clipboard.writeText(msg).catch(() => {});
      alert(L === 'vi' ? `✅ Đã sao chép tóm tắt kết quả:\n${msg}` : `✅ Copied season summary:\n${msg}`);
    };
  }
  const nextSeasonBtn = document.getElementById('btn-next-season');
  if (nextSeasonBtn) {
    nextSeasonBtn.onclick = () => showScreen('setup');
  }
  document.getElementById('btn-tablet-groundtruth').onclick = performGroundTruthing;
  document.getElementById('btn-toggle-rail').onclick = () => {
    state.railCollapsed = !state.railCollapsed;
    document.getElementById('left-icon-rail').classList.toggle('collapsed', state.railCollapsed);
    document.getElementById('btn-toggle-rail').classList.toggle('collapsed', state.railCollapsed);
  };
  document.getElementById('ai-farmer-widget').onclick = openAiFarmerModal;

  document.querySelectorAll('#tablet-layers .layer-btn').forEach((b) => {
    b.onclick = () => {
      state.activeLayer = b.dataset.layer;
      document.querySelectorAll('#tablet-layers .layer-btn').forEach((x) => x.classList.toggle('active', x === b));
      updateTabletMapLayer();
      renderTabletContent();
    };
  });
  document.getElementById('lens-slider').oninput = (e) => {
    state.resLevel = state.isFreeCoord ? 1 : Number(e.target.value);
    updateTabletMapLayer();
    renderTabletContent();
  };
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') {
      actionModalEl.classList.add('hidden');
      tabletModalEl.classList.add('hidden');
      return;
    }
    if (e.code === 'Space' && !document.getElementById('screen-farm').classList.contains('hidden')) {
      if (actionModalEl.classList.contains('hidden') && tabletModalEl.classList.contains('hidden')) {
        e.preventDefault();
        advanceOneWeek();
      }
    }
  });
}

function showScreen(name) {
  ['setup', 'farm', 'report'].forEach((s) => {
    document.getElementById(`screen-${s}`).classList.toggle('hidden', s !== name);
  });
  if (name === 'setup' && state.setupMap) setTimeout(() => state.setupMap.invalidateSize(), 50);
  if (name === 'farm' && state.farmCanvas) setTimeout(() => state.farmCanvas.resize(), 40);
}

function renderSetup() {
  const L = state.lang;
  const st = state.selectedStation;
  const clim = st.climatology;
  const grp = classifyClimateGroup(clim.t2m_min_month, clim.t2m_max_month, clim.rain_annual_mm);

  document.getElementById('btn-home-link').title = L === 'vi' ? 'Trang chủ' : 'Home';
  document.getElementById('btn-dict').textContent = L === 'vi' ? '📖 Từ điển' : '📖 Dictionary';
  document.getElementById('btn-limits').textContent = L === 'vi' ? '🛰️ Giới hạn Dữ liệu' : '🛰️ Data Limits';
  document.getElementById('setup-map-title').textContent = L === 'vi' ? '📍 Bạn đang canh tác ở đâu? (Vị trí & Địa hình)' : '📍 Locate Your Farm & Inspect Terrain';
  document.getElementById('btn-geolocate').textContent = L === 'vi' ? '📍 GPS của tôi' : '📍 My GPS';
  document.getElementById('passport-title').textContent = L === 'vi' ? '⛰️ Địa hình & Giống phù hợp (kèm Giá)' : '⛰️ Terrain & Matching Crop Prices';
  document.getElementById('lbl-monthly-rain').textContent = L === 'vi' ? 'Lượng mưa TB tháng (mm/ngày)' : 'Mean Monthly Rainfall (mm/day)';
  document.getElementById('lbl-start-year').textContent = L === 'vi' ? 'Năm bắt đầu (2016–2022):' : 'Start Year (2016–2022):';
  populateStartYears();
  const yrSel = document.getElementById('start-year-select');
  if (yrSel) yrSel.value = state.startYear;
  document.getElementById('btn-start-game').textContent = L === 'vi'
    ? '🚀 Vào nông trại'
    : '🚀 Enter Farm';
  const gtBtn = document.getElementById('btn-tablet-groundtruth');
  if (gtBtn) gtBtn.textContent = L === 'vi' ? '🔍 Thăm đồng Ô đang chọn (±3% trong 4 ngày)' : '🔍 Ground-Truth Selected Tile (±3% for 4d)';

  const sGrid = document.getElementById('station-buttons');
  sGrid.innerHTML = '';
  state.regions.forEach((r) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `station-btn ${!state.isFreeCoord && state.selectedStation.id === r.id ? 'active' : ''}`;
    const cDot = CLIMATE_COLORS[r.climate_group] || '#38bdf8';
    btn.innerHTML = `<strong><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${cDot};margin-right:4px"></span>${r.climate_group_name[L]}</strong><br/><span class="muted">${r.name[L]}</span>`;
    btn.onclick = () => {
      state.selectedStation = r;
      state.isFreeCoord = false;
      if (state.setupMap) state.setupMap.setView([r.lat, r.lon], 4);
      renderSetup();
    };
    sGrid.appendChild(btn);
  });
  if (state.drawSetupGrid) state.drawSetupGrid();

  document.getElementById('climate-group-badge').textContent = grp[L];
  document.getElementById('climate-group-banner').innerHTML = grp.group === 0
    ? `<strong class="err-txt">${grp[L]}</strong> — ${L === 'vi' ? 'Tọa độ quá lạnh (<10°C) hoặc cực hạn (<150 mm). Hãy chọn vùng đất canh tác được!' : 'Too cold (<10°C) or hyper-arid (<150 mm). Please pick an arable site!'}`
    : `<strong>${st.name[L]} (${st.lat}°, ${st.lon}°)</strong> · ⛰️ ${st.elevation_m} m / ${st.slope_deg}° — <span class="muted">${st.summary[L]}</span>`;

  document.getElementById('passport-kpis').innerHTML = `
    <div class="kpi-card"><span class="muted">${L === 'vi' ? 'Nhiệt thấp / cao' : 'Min / Max Temp'}</span><div class="kpi-val">${clim.t2m_min_month}° / ${clim.t2m_max_month}°C</div></div>
    <div class="kpi-card"><span class="muted">${L === 'vi' ? 'Mưa năm' : 'Rain/Yr'}</span><div class="kpi-val">${clim.rain_annual_mm} mm</div></div>
    <div class="kpi-card"><span class="muted">NASADEM</span><div class="kpi-val">${st.elevation_m}m · ${st.slope_deg}°</div></div>
    <div class="kpi-card"><span class="muted">${L === 'vi' ? 'Rủi ro' : 'Risk'}</span><div class="kpi-val warn-txt">${st.primary_risk[L]}</div></div>
  `;

  const maxR = Math.max(...clim.rain_monthly_mm_day, 1);
  document.getElementById('monthly-rain-bars').innerHTML = clim.rain_monthly_mm_day
    .map((r, i) => `<div class="bar" style="height:${Math.max(8, (r / maxR) * 100)}%" title="M${i + 1}: ${r} mm/d"></div>`)
    .join('');

  const twin = findClimateTwin(clim, state.regions, state.isFreeCoord ? null : st.id);
  document.getElementById('climate-twin-box').innerHTML = twin
    ? `🌍 <strong>${L === 'vi' ? 'Vùng tương đồng' : 'Climate Twin'}:</strong> ${twin.region.name[L]} (${Math.round(twin.similarity * 100)}%)`
    : '';

  const rankedCrops = state.profiles.crops
    .map((c) => ({ crop: c, ...evaluateTerrainCropSuitability(clim, st.elevation_m, st.slope_deg, c, 1) }))
    .sort((a, b) => b.score - a.score);
  const fitCount = rankedCrops.filter((r) => r.score >= 55).length;

  document.getElementById('setup-rec-box').innerHTML = `
    <div style="font-size:0.72rem;font-weight:700;color:#14532d;margin-bottom:2px">
      ${L === 'vi' ? `🌱 Kho thực vật thế giới (${rankedCrops.length} loài · Xếp theo độ hợp):` : `🌱 Global Crop Catalog (${rankedCrops.length} species · Best first):`}
    </div>
    ${rankedCrops.map((r) => {
      const badgeCls = r.tier === 'best' ? 'suit-best' : r.tier === 'good' ? 'suit-good' : 'suit-poor';
      const tierTxt = r.tier === 'best' ? (L === 'vi' ? 'Rất hợp' : 'Best') : r.tier === 'good' ? (L === 'vi' ? 'Phù hợp' : 'Fits') : (L === 'vi' ? 'Kém hợp' : 'Hard');
      return `
        <div class="suit-crop-row ${r.tier === 'best' ? 'best' : ''}">
          <div><strong>${r.crop.icon} ${r.crop.name[L]}</strong><br/><span class="muted">${r.terrainNote[L]}</span></div>
          <div style="text-align:right">
            <span class="suit-badge ${badgeCls}">${r.score}% · ${tierTxt}</span><br/>
            <span>🪙 <strong>${r.seedCost}</strong> · <span class="muted">+~${r.estRevenue}</span></span>
          </div>
        </div>
      `;
    }).join('')}
  `;
}

function startFarmGame(opts = {}) {
  if (!opts.resumeSaved || !state.farm) {
    const dailyRows = state.dailyStations[state.selectedStation.id];
    const startPrefix = `${state.startYear}0101`;
    let startIdx = dailyRows.findIndex((r) => r[0] >= startPrefix);
    if (startIdx < 0) startIdx = 0;

    const firstRow = dailyRows[startIdx];
    const grid = createInitialGrid(state.selectedStation);

    state.farm = {
      station: state.selectedStation,
      dailyRows,
      dayIdx: startIdx,
      dateStr: firstRow[0],
      coins: 500,
      waterTankPct: 75,
      waterBudgetM3: 1200,
      currentWeek: 1,
      totalWeeks: 12,
      weeklyNdviHistory: [0.24],
      irrigLevel: 1, // 1=Manual, 2=Canal, 3=Precision Drip
      hasSatStation: false,
      waterScore: 100,
      envScore: 100,
      totalUnlockedHa: 57,
      harvestedCount: 0,
      trapsAvoided: 0,
      antiSoftlockReady: false,
      barns: [],
      grid,
      lastObs: {
        dateStr: firstRow[0],
        t2m: firstRow[1],
        tmax: firstRow[2],
        tmin: firstRow[3],
        rainMm: firstRow[4],
        rhPct: firstRow[5],
        gwettop: firstRow[6],
        gwetroot: firstRow[7],
        thi: computeTHI(firstRow[1], firstRow[5]),
      },
      alerts: [
        {
          type: 'welcome',
          text: state.lang === 'vi'
            ? '📍 9 thửa ruộng lớn (57 ha) đã mở sẵn! Ấn vào ô để chọn giống cây; ấn chuồng để thả/thu vật nuôi.'
            : '📍 9 wide crop plots (57 ha) ready! Click any plot to plant; click the barn to let animals graze.',
        },
      ],
    };
  }

  // Register unlocked world map cell
  const cellKey = `${Math.floor(state.selectedStation.lat / 0.5) * 0.5}_${Math.floor(state.selectedStation.lon / 0.5) * 0.5}`;
  state.unlockedWorldCells.add(cellKey);
  try {
    localStorage.setItem('farm_with_nasa_world_cells', JSON.stringify([...state.unlockedWorldCells]));
  } catch (_) {}
  saveUserProgress();

  state.selectedTileIdx = 4; // Center tile of 3x3
  state.lastFertAction = 'none';
  state.activeDrawerTab = 'crops';
  showScreen('farm');
  if (!state.farmCanvas) {
    state.farmCanvas = new Farm3DScene(document.getElementById('farm-canvas'), {
      onSelectTile: (idx) => {
        state.selectedTileIdx = idx;
        state.activeDrawerTab = 'crops';
        renderFarmScreen();
      },
      onHoverTile: handleCanvasHover,
      onClickRiver: openRiverWaterModal,
      onClickPasture: handlePastureClick,
      onClickTank: openWaterTankModal,
      onClickBarn: () => openBarnControlModal(),
    });
  }
  state.farmCanvas.resize();
  renderFarmScreen();
}

function advanceDays(count = 1) {
  const f = state.farm;
  for (let i = 0; i < count; i++) {
    if (f.dayIdx >= f.dailyRows.length - 6) {
      openReportScreen();
      return;
    }
    const dayTuple = f.dailyRows[f.dayIdx];
    const nextTuple = f.dailyRows[f.dayIdx + 1];
    state.farm = stepOneDay(state.farm, dayTuple, nextTuple, state.profiles, f.dailyRows, f.dayIdx);
  }
  saveUserProgress();
  renderFarmScreen();
}

function advanceOneWeek() {
  const f = state.farm;
  if (!f) return;
  const L = state.lang;

  // Apply weekly irrigation from fixed seasonal water budget (no infinite river refill)
  const waterNeedM3 = state.weekIrrigMm * 10; // e.g. 20mm -> 200 m3
  if (waterNeedM3 > 0) {
    const used = Math.min(f.waterBudgetM3 ?? 1200, waterNeedM3);
    f.waterBudgetM3 = Math.max(0, (f.waterBudgetM3 ?? 1200) - used);
    const boost = (used / 10) * 0.65;
    f.grid.forEach((t) => {
      if (t.unlocked) t.moisture = Math.min(95, t.moisture + boost);
    });
  }

  // Apply weekly nitrogen fertilizer
  if (state.weekFertKg > 0) {
    const cost = state.weekFertKg === 30 ? 30 : 60;
    if (f.coins >= cost) {
      f.coins -= cost;
      const sel = f.grid[state.selectedTileIdx];
      sel.ureaDaysSince.push({ amount: state.weekFertKg, daysAgo: 0 });
      sel.yieldHealth = Math.min(1.28, sel.yieldHealth + (state.weekFertKg === 60 ? 0.08 : 0.04));
    }
  }

  // Advance 7 full days
  for (let i = 0; i < 7; i++) {
    if (f.dayIdx >= f.dailyRows.length - 6) break;
    const dayTuple = f.dailyRows[f.dayIdx];
    const nextTuple = f.dailyRows[f.dayIdx + 1];
    state.farm = stepOneDay(state.farm, dayTuple, nextTuple, state.profiles, f.dailyRows, f.dayIdx);
  }

  // Compute real weekly NDVI from actual farm plots
  const planted = state.farm.grid.filter((t) => t.cropId);
  let meanNdvi = 0.22;
  if (planted.length) {
    const sum = planted.reduce((acc, t) => {
      const stageBase = t.stage === 'ripe' ? 0.82 : t.stage === 'flowering' ? 0.78 : t.stage === 'vegetative' ? 0.56 : 0.32;
      const stressPenalty = t.moisture < 30 ? 0.16 : 0;
      return acc + Math.max(0.18, stageBase - stressPenalty);
    }, 0);
    meanNdvi = Number((sum / planted.length).toFixed(2));
  }
  state.farm.weeklyNdviHistory = state.farm.weeklyNdviHistory || [0.24];
  state.farm.weeklyNdviHistory.push(meanNdvi);

  state.farm.currentWeek = (state.farm.currentWeek || 1) + 1;
  state.weekFertKg = 0;
  saveUserProgress();

  if (state.farm.currentWeek > (state.farm.totalWeeks || 12)) {
    openReportScreen();
    return;
  }
  renderFarmScreen();
}

function smartSkipDays() {
  let steps = 0;
  // Fast 1-week jump (7 days per click) that pauses automatically on NASA traps or harvest-ready events
  while (steps < 7 && state.farm.dayIdx < state.farm.dailyRows.length - 6) {
    const dayTuple = state.farm.dailyRows[state.farm.dayIdx];
    const nextTuple = state.farm.dailyRows[state.farm.dayIdx + 1];
    state.farm = stepOneDay(state.farm, dayTuple, nextTuple, state.profiles, state.farm.dailyRows, state.farm.dayIdx);
    steps++;
    const obs = state.farm.lastObs;
    const fc = simulatedForecast(state.farm.dailyRows, state.farm.dayIdx);
    const sel = state.farm.grid[state.selectedTileIdx];
    const smapDiv = Math.abs(obs.gwettop * 100 - sel.moisture) >= 22 && sel.groundTruthDaysLeft <= 0;
    const hasRipe = state.farm.grid.some((t) => t.cropId && t.stage === 'ripe');
    if (state.farm.alerts.length > 0 || (fc[1] && fc[1].rainMm >= 35) || obs.thi >= 80 || smapDiv || hasRipe) {
      if (smapDiv && state.farm.alerts.length === 0) {
        state.farm.alerts.unshift({
          type: 'smap_trap',
          text: state.lang === 'vi'
            ? `🛰️ Bẫy SMAP 5 cm: lớp mặt ${Math.round(obs.gwettop * 100)}% khác ẩm rễ Ô #${sel.tileNum} (${Math.round(sel.moisture)}%)! Hãy Thăm đồng (±3%).`
            : `🛰️ SMAP 5 cm Trap: surface ${Math.round(obs.gwettop * 100)}% differs from Plot #${sel.tileNum} root (${Math.round(sel.moisture)}%)! Ground-Truth now.`,
        });
      }
      break;
    }
  }
  saveUserProgress();
  renderFarmScreen();
}

function advanceOneWeek() {
  const f = state.farm;
  if (!f) return;
  const L = state.lang;

  // Apply weekly irrigation from fixed seasonal water budget (no infinite river refill)
  const waterNeedM3 = state.weekIrrigMm * 10; // e.g. 20mm -> 200 m3
  if (waterNeedM3 > 0) {
    const used = Math.min(f.waterBudgetM3 ?? 1200, waterNeedM3);
    f.waterBudgetM3 = Math.max(0, (f.waterBudgetM3 ?? 1200) - used);
    const boost = (used / 10) * 0.65;
    f.grid.forEach((t) => {
      if (t.unlocked) t.moisture = Math.min(95, t.moisture + boost);
    });
  }

  // Apply weekly nitrogen fertilizer
  if (state.weekFertKg > 0) {
    const cost = state.weekFertKg === 30 ? 30 : 60;
    if (f.coins >= cost) {
      f.coins -= cost;
      const sel = f.grid[state.selectedTileIdx];
      sel.ureaDaysSince.push({ amount: state.weekFertKg, daysAgo: 0 });
      sel.yieldHealth = Math.min(1.28, sel.yieldHealth + (state.weekFertKg === 60 ? 0.08 : 0.04));
    }
  }

  // Advance 7 full days
  for (let i = 0; i < 7; i++) {
    if (f.dayIdx >= f.dailyRows.length - 6) break;
    const dayTuple = f.dailyRows[f.dayIdx];
    const nextTuple = f.dailyRows[f.dayIdx + 1];
    state.farm = stepOneDay(state.farm, dayTuple, nextTuple, state.profiles, f.dailyRows, f.dayIdx);
  }

  // Compute real weekly NDVI from actual farm plots
  const planted = state.farm.grid.filter((t) => t.cropId);
  let meanNdvi = 0.22;
  if (planted.length) {
    const sum = planted.reduce((acc, t) => {
      const stageBase = t.stage === 'ripe' ? 0.82 : t.stage === 'flowering' ? 0.78 : t.stage === 'vegetative' ? 0.56 : 0.32;
      const stressPenalty = t.moisture < 30 ? 0.16 : 0;
      return acc + Math.max(0.18, stageBase - stressPenalty);
    }, 0);
    meanNdvi = Number((sum / planted.length).toFixed(2));
  }
  state.farm.weeklyNdviHistory = state.farm.weeklyNdviHistory || [0.24];
  state.farm.weeklyNdviHistory.push(meanNdvi);

  state.farm.currentWeek = (state.farm.currentWeek || 1) + 1;
  state.weekFertKg = 0;
  saveUserProgress();

  if (state.farm.currentWeek > (state.farm.totalWeeks || 12)) {
    openReportScreen();
    return;
  }
  renderFarmScreen();
}

function handleCanvasHover(idx, x, y) {
  const tip = document.getElementById('canvas-tooltip');
  if (!tip) return;
  if (idx < 0 || !state.farm) {
    tip.classList.add('hidden');
    return;
  }
  const f = state.farm;
  const L = state.lang;
  const tile = f.grid[idx];
  const adj = !tile.unlocked && isAdjacentToUnlocked(f.grid, idx);
  const cropsMap = Object.fromEntries(state.profiles.crops.map((c) => [c.id, c]));

  let info = `<strong>#${tile.tileNum}</strong> (${tile.areaHa} ha)`;
  if (!tile.unlocked) {
    info += adj
      ? ` · 🔓 ${tile.unlockCost} ${L === 'vi' ? 'Xu' : 'Coins'}`
      : (tile.scanned ? ` · ${tile.elevationM}m/${tile.slopeDeg}°` : ` · 🌫️ ${L === 'vi' ? 'Sương mù' : 'Fog'}`);
  } else {
    const cLabel = tile.cropId ? `${cropsMap[tile.cropId].icon} ${cropsMap[tile.cropId].name[L]}` : (L === 'vi' ? 'Trống' : 'Fallow');
    info += ` · ${cLabel} · 💧 ${Math.round(tile.moisture)}%`;
  }
  tip.innerHTML = info;
  tip.classList.remove('hidden');

  const stage = document.getElementById('canvas-stage');
  const maxX = Math.max(20, (stage ? stage.clientWidth : 600) - 210);
  const left = Math.max(12, Math.min(maxX, x + 14));
  const top = Math.max(54, y - 34);
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

function renderSatDrawer(body, f, L, obs, sel, unc, fc) {
  const effRes = state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel);
  const layers = [
    { id: 'ndvi', lbl: L === 'vi' ? 'NDVI (Xanh tán lá)' : 'NDVI (Canopy)' },
    { id: 'smap', lbl: L === 'vi' ? 'Độ ẩm đất' : 'Soil Moisture' },
    { id: 'gpm', lbl: L === 'vi' ? 'Mưa 7 ngày' : '7d Rain' },
    { id: 'thermal', lbl: L === 'vi' ? 'Nhiệt / THI' : 'Temp / THI' },
  ];
  const legends = {
    ndvi: { grad: 'linear-gradient(90deg, #eab308, #84cc16, #16a34a)', l: L === 'vi' ? '0.2 yếu' : '0.2 weak', r: L === 'vi' ? '0.8 rất xanh' : '0.8 lush', src: effRes === 30 ? 'HLS (Landsat/Sentinel)' : 'NASA POWER 50 km', metric: L === 'vi' ? 'Độ xanh tán lá' : 'Canopy greenness' },
    smap: { grad: 'linear-gradient(90deg, #d97706, #22c55e, #0284c7)', l: L === 'vi' ? 'Khô (<35%)' : 'Dry', r: L === 'vi' ? 'Úng (>80%)' : 'Wet', src: 'SMAP L3 (Top 5 cm)', metric: `${Math.round(obs.gwettop * 100)}% (5 cm)` },
    gpm: { grad: 'linear-gradient(90deg, #e0f2fe, #38bdf8, #1d4ed8)', l: '0 mm', r: '>40 mm', src: 'GPM IMERG / POWER', metric: `${obs.rainMm} mm / 24h` },
    thermal: { grad: 'linear-gradient(90deg, #4ade80, #fbbf24, #fb7185)', l: '<72 THI', r: '≥80 THI', src: 'NASA T2M + NOAA THI', metric: `${obs.t2m}°C · THI ${obs.thi}` },
  };
  const lg = legends[state.viewOverlay] || legends.ndvi;
  let tip = L === 'vi'
    ? 'SMAP chỉ đo 5 cm lớp mặt đất. Bấm Thăm đồng để kiểm tra tầng rễ thật (±3%).'
    : 'SMAP senses only top 5 cm soil. Use Ground-Truth to inspect true root moisture (±3%).';
  if (fc[1].rainMm >= 40) tip = L === 'vi' ? `Cảnh báo: Dự báo mưa ~${fc[1].rainMm} mm trong 2 ngày — tránh bón Urea!` : `Alert: Forecast ~${fc[1].rainMm} mm rain in 2d — avoid synthetic Urea!`;
  else if (obs.thi >= 80) tip = L === 'vi' ? `Nắng nóng THI=${obs.thi}! Hãy bật làm mát chuồng.` : `Heat THI=${obs.thi}! Turn on Barn Cooling.`;

  body.innerHTML = `
    <div class="cozy-layer-grid">
      ${layers.map((ly) => `<button type="button" class="cozy-pill-opt ${state.viewOverlay === ly.id ? 'active' : ''}" data-ov="${ly.id}">${ly.lbl}</button>`).join('')}
    </div>
    <div class="cozy-legend-box">
      <div style="font-weight:700">${lg.metric}</div>
      <div class="cozy-legend-bar" style="background:${lg.grad}"></div>
      <div class="cozy-legend-labels"><span>${lg.l}</span><span>${lg.r}</span></div>
    </div>
    <div class="cozy-res-switch">
      <button type="button" class="cozy-res-btn ${effRes === 30 ? 'active' : ''}" data-res="3">HLS 30 m</button>
      <button type="button" class="cozy-res-btn ${effRes !== 30 ? 'active' : ''}" data-res="1">POWER 50 km</button>
    </div>
    <div class="cozy-specs">
      <div class="cozy-spec-row"><span>${L === 'vi' ? 'Nguồn' : 'Source'}</span><strong>${lg.src}</strong></div>
      <div class="cozy-spec-row"><span>${L === 'vi' ? 'Sai số Ô #' + sel.tileNum : 'Plot #' + sel.tileNum + ' Err'}</span><strong>±${unc}%</strong></div>
      <div class="cozy-spec-row"><span>${L === 'vi' ? 'Đo hôm nay' : 'Observed'}</span><strong>${obs.t2m}°C · ${obs.rainMm} mm</strong></div>
      <div class="cozy-spec-row"><span>${L === 'vi' ? 'Dự báo 2 ngày*' : '2d Forecast*'}</span><strong>~${fc[1].rainMm} mm (±${fc[1].errPct}%)</strong></div>
    </div>
    <div class="cozy-tip-box">💡 ${tip}</div>
    <div class="cozy-btn-row">
      <button type="button" class="cozy-mini-btn" id="drw-gt-btn">🔍 ${L === 'vi' ? 'Thăm đồng ±3%' : 'Ground-Truth ±3%'}</button>
      <button type="button" class="cozy-mini-btn" id="drw-map-btn">🗺️ ${L === 'vi' ? 'Bản đồ Vệ tinh' : 'Satellite Map'}</button>
    </div>
  `;
  body.querySelectorAll('[data-ov]').forEach((b) => {
    b.onclick = () => {
      state.viewOverlay = b.dataset.ov;
      if (b.dataset.ov !== 'thermal') state.activeLayer = b.dataset.ov;
      renderFarmScreen();
    };
  });
  body.querySelectorAll('[data-res]').forEach((b) => {
    b.onclick = () => {
      state.resLevel = state.isFreeCoord ? 1 : Number(b.dataset.res);
      renderFarmScreen();
    };
  });
  body.querySelector('#drw-gt-btn').onclick = performGroundTruthing;
  body.querySelector('#drw-map-btn').onclick = openTablet;
}

function sowCropOnSelectedTile(cropId, seedCost, asIntercrop = false) {
  const f = state.farm;
  const L = state.lang;
  const tile = f.grid[state.selectedTileIdx];
  const crop = state.profiles.crops.find((c) => c.id === cropId);
  if (!tile || !tile.unlocked || !crop) return;
  if (f.lastObs.t2m < crop.gdd_base_c) {
    alert(L === 'vi' ? `Nhiệt độ (${f.lastObs.t2m}°C) thấp hơn ngưỡng nảy mầm (${crop.gdd_base_c}°C). Hãy Tua ngày tới vụ ấm!` : `Too cold (${f.lastObs.t2m}°C < ${crop.gdd_base_c}°C). Smart Skip to warmer season!`);
    return;
  }
  if (f.coins < seedCost) {
    alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!');
    return;
  }
  f.coins -= seedCost;
  if (asIntercrop && tile.cropId && tile.cropId !== cropId) {
    tile.intercropId = crop.id;
    tile.gdd2 = 0;
    tile.stage2 = 'sprouting';
    tile.yieldHealth2 = 1.0;
    f.envScore = Math.min(100, f.envScore + 2);
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `🤝 +${crop.icon}`, '#15803d');
  } else {
    tile.cropId = crop.id;
    tile.gdd = 0;
    tile.stage = 'sprouting';
    tile.yieldHealth = 1.0;
    if (tile.intercropId === crop.id) tile.intercropId = null;
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `🌱 +${crop.icon}`, '#16a34a');
  }
  renderFarmScreen();
}

function renderCropsDrawer(body, f, L, sel, cropsMap, flowersMap, fc) {
  if (!sel.unlocked) {
    const adj = isAdjacentToUnlocked(f.grid, state.selectedTileIdx);
    body.innerHTML = `
      <div class="cozy-tip-box">🌫️ <strong>${L === 'vi' ? 'Ô đất đang khóa' : 'Locked Parcel'} #${sel.tileNum} (${sel.areaHa} ha)</strong></div>
      ${adj ? `<button type="button" class="cozy-primary-btn" id="drw-unlock-btn">🔓 ${L === 'vi' ? 'Mở khóa Ô này' : 'Unlock Plot'} (${sel.unlockCost} ${L === 'vi' ? 'Xu' : 'Coins'})</button>` : `<div class="muted">${L === 'vi' ? 'Hãy mở khóa ô liền kề trước.' : 'Unlock an adjacent plot first.'}</div>`}
    `;
    const uBtn = body.querySelector('#drw-unlock-btn');
    if (uBtn) uBtn.onclick = () => openUnlockTileModal(state.selectedTileIdx);
    return;
  }

  const ranked = state.profiles.crops
    .map((c) => ({ crop: c, ...evaluateTerrainCropSuitability(f.station.climatology, sel.elevationM, sel.slopeDeg, c, sel.areaHa) }))
    .sort((a, b) => b.score - a.score);
  const suitableCount = ranked.filter((r) => r.score >= 55).length;

  const mainCrop = sel.cropId ? cropsMap[sel.cropId] : null;
  const smapPct = Math.round(f.lastObs.gwettop * 100);
  const unc = sel.groundTruthDaysLeft > 0 ? 3 : computeUncertaintyBand(sel.areaHa, state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel));
  const isScanned = sel.scanned || f.hasSatStation;
  const smapGap = Math.abs(smapPct - sel.moisture) >= 20 && sel.groundTruthDaysLeft <= 0;
  const terrainTxt = isScanned
    ? `⛰️ ${sel.elevationM}m · ${L === 'vi' ? 'Dốc' : 'Slope'} ${sel.slopeDeg}°`
    : `⛰️ NASADEM: 🌫️ ${L === 'vi' ? 'Chưa thăm đồng' : 'Unscanned'}`;
  const statusHtml = `
    <div class="crop-shop-card" style="background:#f0fdf4;border-color:#86efac">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <span><strong>${L === 'vi' ? 'Thửa' : 'Plot'} #${sel.tileNum} (${sel.areaHa} ha)</strong> · ${terrainTxt}</span>
        ${sel.groundTruthDaysLeft <= 0 ? `<button type="button" class="cozy-chip-btn" id="drw-inline-gt">🔍 ±3%</button>` : `<span class="suit-badge suit-best">±3% (${sel.groundTruthDaysLeft}d)</span>`}
      </div>
      <div>${mainCrop ? `${mainCrop.icon} <strong>${mainCrop.name[L]}</strong> (${Math.round(sel.gdd)}/${mainCrop.gdd_maturity} GDD)` : `🟫 ${L === 'vi' ? 'Chưa gieo cây — chọn 1 giống bên dưới!' : 'Empty plot — pick 1 crop below!'}`}</div>
      <div>🛰️ SMAP 5cm: <strong>${smapPct}%</strong> · 💧 ${L === 'vi' ? 'Ẩm rễ' : 'Root'}: <strong>${Math.round(sel.moisture)}%</strong> (±${unc}%) · SOM: <strong>${sel.som.toFixed(0)}</strong>${sel.flowerId ? ` · ${flowersMap[sel.flowerId].icon}` : ''}</div>
      ${smapGap ? `<div class="warn-txt" style="font-size:0.72rem;margin-top:2px">⚠️ ${L === 'vi' ? 'Bẫy SMAP 5cm: Lớp mặt lệch tầng rễ — bấm Thăm đồng (±3%)!' : 'SMAP 5cm Trap: Surface differs from root — Ground-Truth (±3%)!'}</div>` : ''}
    </div>
  `;

  const rainRisk = fc[1]?.rainMm >= 40 ? (L === 'vi' ? 'Rửa trôi: cao' : 'Runoff: high') : (L === 'vi' ? 'Rửa trôi: thấp' : 'Runoff: low');
  const cropRowsHtml = ranked.map((r) => {
    const c = r.crop;
    const isMain = sel.cropId === c.id;
    const baseCost = f.antiSoftlockReady && c.id === 'soybean' ? 0 : r.seedCost;
    const tierTag = r.tier === 'best' ? (L === 'vi' ? `⭐ ${r.score}% Rất hợp` : `⭐ ${r.score}% Best`) : r.tier === 'good' ? `✅ ${r.score}%` : `⚠️ ${r.score}%`;
    return `
      <div class="crop-shop-card ${r.tier === 'best' ? 'best' : ''}">
        <div class="crop-shop-head">
          <strong>${c.icon} ${c.name[L]}</strong>
          <span class="suit-badge ${r.tier === 'best' ? 'suit-best' : r.tier === 'good' ? 'suit-good' : 'suit-poor'}">${tierTag}</span>
        </div>
        <div class="muted">${r.terrainNote[L]} · ${L === 'vi' ? 'Bán dự kiến' : 'Est.'} +~${r.estRevenue} Xu</div>
        <div class="cozy-btn-row" style="margin-top:2px">
          ${isMain
            ? `<span class="suit-badge suit-best">${L === 'vi' ? '✅ Đang trồng trên thửa này' : '✅ Growing on this plot'}</span>`
            : `<button type="button" class="cozy-mini-btn drw-sow-main" data-cid="${c.id}" data-cost="${baseCost}">
                ${L === 'vi' ? `🌱 Trồng trên thửa này (${baseCost} Xu)` : `🌱 Plant here (${baseCost} Coins)`}
              </button>`}
        </div>
      </div>
    `;
  }).join('');

  const isFlowersTab = state.cropDrawerSubTab === 'flowers';
  const flowerRowsHtml = state.profiles.flowers.map((fl) => {
    const cost = f.antiSoftlockReady && fl.id === 'sunflower' ? 0 : fl.cost_coins;
    const activeFl = sel.flowerId === fl.id;
    return `
      <div class="crop-shop-card ${activeFl ? 'best' : ''}">
        <div class="crop-shop-head">
          <strong>${fl.icon} ${fl.name[L]}</strong>
          <span class="suit-badge suit-best">+${fl.env_bonus} ${L === 'vi' ? 'Sinh thái' : 'Env'}</span>
        </div>
        <div class="muted">${fl.notes ? fl.notes[L] : ''}</div>
        <div class="cozy-btn-row" style="margin-top:2px">
          ${activeFl
            ? `<span class="suit-badge suit-best">${L === 'vi' ? '✅ Đang trồng viền bờ' : '✅ Planted on border'}</span>`
            : `<button type="button" class="cozy-mini-btn drw-flower-btn" data-fid="${fl.id}" data-cost="${cost}">
                🌸 ${L === 'vi' ? `Trồng viền (${cost} Xu)` : `Plant Border (${cost} Coins)`}
              </button>`}
        </div>
      </div>
    `;
  }).join('');

  body.innerHTML = `
    ${sel.stage === 'ripe' ? `<button type="button" class="cozy-harvest-btn" id="drw-harvest-btn">${L === 'vi' ? '🌾 THU HOẠCH NGAY!' : '🌾 HARVEST NOW!'}</button>` : ''}
    ${statusHtml}
    <div class="cozy-sec-head"><span>🧪 ${L === 'vi' ? 'Bón phân' : 'Fertilizer'}</span><span class="pill-cream" style="padding:2px 6px;border-radius:8px;font-size:0.68rem">${rainRisk}</span></div>
    <div class="cozy-seg-group">
      <button type="button" class="cozy-seg-btn ${state.lastFertAction === 'none' ? 'active-green' : ''}" id="drw-fert-none">${L === 'vi' ? 'Giữ' : 'Skip'}</button>
      <button type="button" class="cozy-seg-btn ${state.lastFertAction === 'organic' ? 'active-green' : ''}" id="drw-fert-org">${L === 'vi' ? '♻️ Hữu cơ (0)' : '♻️ Organic'}</button>
      <button type="button" class="cozy-seg-btn ${state.lastFertAction === 'urea' ? 'active-earth' : ''}" id="drw-fert-urea">${L === 'vi' ? '🧪 Urea (-60)' : '🧪 Urea (-60)'}</button>
    </div>
    <div class="crop-flower-tabs">
      <button type="button" class="crop-flower-tab ${!isFlowersTab ? 'active' : ''}" id="tab-sub-crops">🌱 ${L === 'vi' ? `Kho giống (${ranked.length})` : `Seed Shop (${ranked.length})`}</button>
      <button type="button" class="crop-flower-tab ${isFlowersTab ? 'active' : ''}" id="tab-sub-flowers">🌸 ${L === 'vi' ? `Hoa sinh thái (${state.profiles.flowers.length})` : `Border Flowers (${state.profiles.flowers.length})`}</button>
    </div>
    ${isFlowersTab ? flowerRowsHtml : cropRowsHtml}
  `;

  const subCrops = body.querySelector('#tab-sub-crops');
  const subFlowers = body.querySelector('#tab-sub-flowers');
  const inlineGt = body.querySelector('#drw-inline-gt');
  if (inlineGt) inlineGt.onclick = performGroundTruthing;
  if (subCrops) subCrops.onclick = () => { state.cropDrawerSubTab = 'crops'; renderFarmScreen(); };
  if (subFlowers) subFlowers.onclick = () => { state.cropDrawerSubTab = 'flowers'; renderFarmScreen(); };

  const hBtn = body.querySelector('#drw-harvest-btn');
  if (hBtn) hBtn.onclick = harvestSelectedTile;
  body.querySelectorAll('.drw-sow-main').forEach((b) => {
    b.onclick = () => sowCropOnSelectedTile(b.dataset.cid, Number(b.dataset.cost), false);
  });
  body.querySelector('#drw-fert-none').onclick = () => { state.lastFertAction = 'none'; renderFarmScreen(); };
  body.querySelector('#drw-fert-org').onclick = () => {
    sel.som = Math.min(100, sel.som + 6);
    sel.yieldHealth = Math.min(1.25, sel.yieldHealth + 0.04);
    if ((fc[1]?.rainMm || 0) >= 40) f.trapsAvoided++;
    state.lastFertAction = 'organic';
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '+6 SOM ♻️', '#15803d');
    renderFarmScreen();
  };
  body.querySelector('#drw-fert-urea').onclick = () => {
    if (f.coins < 60) return;
    f.coins -= 60;
    sel.ureaDaysSince.push({ amount: 50, daysAgo: 0 });
    sel.yieldHealth = Math.min(1.28, sel.yieldHealth + 0.08);
    state.lastFertAction = 'urea';
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '+Yield 🧪', '#92400e');
    renderFarmScreen();
  };
  body.querySelectorAll('.drw-flower-btn').forEach((b) => {
    b.onclick = () => {
      const cost = Number(b.dataset.cost);
      if (f.coins < cost) return;
      const fl = state.profiles.flowers.find((x) => x.id === b.dataset.fid);
      f.coins -= cost;
      sel.flowerId = fl.id;
      f.envScore = Math.min(100, f.envScore + fl.env_bonus);
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `+${fl.icon}`, '#eab308');
      renderFarmScreen();
    };
  });
}

function renderLivestockDrawer(body, f, L, obs, sel, liveMap) {
  const barns = f.barns || [];
  const anyHotUncooled = barns.some((b) => !b.hasCooler);

  body.innerHTML = `
    <div class="cozy-thi-pill ${obs.thi >= 80 && anyHotUncooled ? 'thi-warn' : 'thi-ok'}">
      ${obs.thi >= 80 && anyHotUncooled
        ? (L === 'vi' ? `🔥 THI ${obs.thi} · Stress nhiệt (${obs.t2m}°C) — Bật làm mát chuồng!` : `🔥 THI ${obs.thi} · Heat stress — Cool your barns!`)
        : (L === 'vi' ? `✅ THI ${obs.thi} · Khu chuồng trại an toàn (${obs.t2m}°C)` : `✅ THI ${obs.thi} · Livestock barns comfortable (${obs.t2m}°C)`)}
    </div>
    <div class="cozy-sec-head">
      <span>🏠 ${L === 'vi' ? `Hệ thống Chuồng (${barns.length}/6)` : `Barn System (${barns.length}/6)`}</span>
      <button type="button" class="cozy-chip-btn" id="drw-open-barn-mgr">⚙️ ${L === 'vi' ? 'Quản lý' : 'Manage'}</button>
    </div>
    <div class="dict-list" style="max-height:125px">
      ${barns.length
        ? barns.map((b, idx) => {
            const lv = liveMap[b.livestockId];
            return `<div class="crop-shop-card" style="flex-direction:row;align-items:center;justify-content:space-between">
              <span><strong>${lv ? lv.icon : '🐾'} ${lv ? lv.name[L] : b.livestockId}</strong> <span class="muted">(+${lv ? lv.daily_income_coins : 0} Xu/d)</span></span>
              <button type="button" class="cozy-chip-btn drw-barn-cool ${b.hasCooler ? 'active' : ''}" data-bidx="${idx}">${b.hasCooler ? '❄️ ON' : '❄️ OFF'}</button>
            </div>`;
          }).join('')
        : `<div class="muted" style="font-size:0.74rem">${L === 'vi' ? 'Thửa ruộng chỉ để trồng cây. Hãy xây chuồng nuôi bên dưới!' : 'Crop plots are for plants only. Build a livestock barn below!'}</div>`}
    </div>
    <div class="cozy-sec-head"><span>🏗️ ${L === 'vi' ? 'Xây thêm Chuồng chăn nuôi' : 'Build New Livestock Barn'}</span></div>
    <div class="cozy-btn-row">
      ${state.profiles.livestock.map((lv) => `
        <button type="button" class="cozy-mini-btn drw-build-barn" data-lid="${lv.id}" data-cost="${lv.cost_coins}">
          🏗️ ${lv.icon} ${lv.name[L]} (${lv.cost_coins} Xu · +${lv.daily_income_coins}/d)
        </button>`).join('')}
    </div>
  `;
  const mgrBtn = body.querySelector('#drw-open-barn-mgr');
  if (mgrBtn) mgrBtn.onclick = openBarnControlModal;
  body.querySelectorAll('.drw-barn-cool').forEach((b) => {
    b.onclick = () => {
      const idx = Number(b.dataset.bidx);
      if (f.barns[idx]) f.barns[idx].hasCooler = !f.barns[idx].hasCooler;
      renderFarmScreen();
    };
  });
  body.querySelectorAll('.drw-build-barn').forEach((b) => {
    b.onclick = () => {
      if ((f.barns || []).length >= 6) {
        alert(L === 'vi' ? 'Đã đạt tối đa 6 chuồng chăn nuôi!' : 'Max 6 livestock barns built!');
        return;
      }
      const cost = Number(b.dataset.cost);
      if (f.coins < cost) {
        alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!');
        return;
      }
      const lv = state.profiles.livestock.find((x) => x.id === b.dataset.lid);
      f.coins -= cost;
      f.barns = f.barns || [];
      f.barns.push({ id: `barn_${Date.now()}`, livestockId: lv.id, hasCooler: false, health: 1.0 });
      state.farmCanvas?.spawnPopupAtWorld(9.2, 2.8, -3.5, `🏗️ +${lv.icon}`, '#eab308');
      renderFarmScreen();
    };
  });
}

function renderDefenseDrawer(body, f, L, sel) {
  const irrigNames = L === 'vi' ? ['Thủ công', 'Mương dẫn', 'Nhỏ giọt'] : ['Manual', 'Canal', 'Drip'];
  const upgCost = f.irrigLevel === 1 ? 180 : 350;
  const defenseItems = [
    { key: 'hasMulch', cost: 60, built: Boolean(sel.hasMulch), name: L === 'vi' ? '🌾 Phủ rơm giữ ẩm' : '🌾 Mulching Cover', desc: L === 'vi' ? 'Giảm 22% bốc hơi & chống xói mòn đất.' : 'Cuts evaporation 22% & stops soil erosion.' },
    { key: 'hasLevee', cost: 220, built: Boolean(sel.hasLevee), name: L === 'vi' ? '🛡️ Bờ bao sinh thái' : '🛡️ Ecological Levee', desc: L === 'vi' ? 'Giảm ngập úng & chặn 40% rửa trôi đạm.' : 'Cuts flood damage & 40% N runoff.' },
    { key: 'satStation', cost: 1200, built: Boolean(f.hasSatStation), name: L === 'vi' ? '🛰️ Trạm Phân tích Vệ tinh' : '🛰️ Satellite Analysis Station', desc: L === 'vi' ? 'Quét NASADEM & giảm sai số toàn trang trại.' : 'Scans NASADEM & lowers farm-wide uncertainty.' },
  ];
  const irrigItems = [
    { key: 'hasDrip', cost: 350, built: Boolean(sel.hasDrip), name: L === 'vi' ? `💧 Tưới nhỏ giọt tự động (Ô #${sel.tileNum})` : `💧 Auto Precision Drip (Plot #${sel.tileNum})`, desc: L === 'vi' ? 'Tự động tưới tiết kiệm đúng ngưỡng ẩm.' : 'Auto-irrigates efficiently from tank.' },
  ];
  const renderList = (arr) => arr.map((it) => `
    <div class="crop-shop-card">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
        <strong>${it.name}</strong>
        ${it.built
          ? `<span class="suit-badge suit-best">${L === 'vi' ? '✅ Đã xây' : '✅ Built'}</span>`
          : `<button type="button" class="cozy-mini-btn drw-build-def" data-key="${it.key}" data-cost="${it.cost}">${it.cost} Xu</button>`}
      </div>
      <div class="muted">${it.desc}</div>
    </div>
  `).join('');

  body.innerHTML = `
    <div class="cozy-sec-head"><span>🛡️ ${L === 'vi' ? `Công trình Phòng thủ (Ô #${sel.tileNum})` : `Defense Structures (Plot #${sel.tileNum})`}</span><span class="muted">🪙 ${f.coins}</span></div>
    <div class="dict-list">${renderList(defenseItems)}</div>
    <div class="cozy-sec-head"><span>💧 ${L === 'vi' ? 'Công trình Thủy lợi' : 'Irrigation Structures'}</span><span class="muted">${irrigNames[f.irrigLevel - 1]}</span></div>
    <div class="dict-list">
      ${renderList(irrigItems)}
      <div class="crop-shop-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <strong>💧 ${L === 'vi' ? 'Nâng cấp Hệ thống Thủy lợi' : 'Upgrade Irrigation System'}</strong>
          ${f.irrigLevel < 3
            ? `<button type="button" class="cozy-mini-btn" id="drw-upg-irrig">⬆️ ${L === 'vi' ? 'Nâng cấp' : 'Upgrade'} (-${upgCost})</button>`
            : `<span class="suit-badge suit-best">${L === 'vi' ? '✅ Tối đa' : '✅ Max'}</span>`}
        </div>
        <div class="muted">${L === 'vi' ? `Hiện tại: ${irrigNames[f.irrigLevel - 1]}. Nâng cấp giúp giảm thất thoát nước tưới.` : `Current: ${irrigNames[f.irrigLevel - 1]}. Reduces irrigation water loss.`}</div>
      </div>
    </div>
  `;
  const upgBtn = body.querySelector('#drw-upg-irrig');
  if (upgBtn) upgBtn.onclick = () => {
    if (f.coins < upgCost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
    f.coins -= upgCost;
    f.irrigLevel++;
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, L === 'vi' ? '💧 Đã nâng cấp!' : '💧 Upgraded!', '#0284c7');
    renderFarmScreen();
  };
  body.querySelectorAll('.drw-build-def').forEach((b) => {
    b.onclick = () => {
      const cost = Number(b.dataset.cost);
      if (f.coins < cost) {
        alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!');
        return;
      }
      f.coins -= cost;
      if (b.dataset.key === 'satStation') {
        f.hasSatStation = true;
        f.grid.forEach((t) => { t.scanned = true; });
      } else {
        sel[b.dataset.key] = true;
      }
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, L === 'vi' ? '🛡️ Đã xây!' : '🛡️ Built!', '#38bdf8');
      renderFarmScreen();
    };
  });
}

function renderStoryDrawer(body, f, L, sel, sust, cropsMap) {
  const unlocked = f.grid.filter((t) => t.unlocked).length;
  const ch1Done = Boolean(sel.cropId) || f.harvestedCount > 0;
  const ch2Done = f.totalUnlockedHa >= 9;
  const ch3Done = f.totalUnlockedHa >= 50 || f.hasSatStation;
  const stages = L === 'vi'
    ? [{ k: 'empty', lbl: 'Đất trống' }, { k: 'sprouting', lbl: 'Gieo sạ' }, { k: 'vegetative', lbl: 'Sinh trưởng' }, { k: 'flowering', lbl: 'Trổ bông' }, { k: 'ripe', lbl: 'Thu hoạch' }]
    : [{ k: 'empty', lbl: 'Empty' }, { k: 'sprouting', lbl: 'Sprouting' }, { k: 'vegetative', lbl: 'Vegetative' }, { k: 'flowering', lbl: 'Flowering' }, { k: 'ripe', lbl: 'Harvest' }];
  const curIdx = Math.max(0, stages.findIndex((s) => s.k === sel.stage));

  body.innerHTML = `
    <div class="cozy-sec-head"><span>🌱 ${L === 'vi' ? 'Tiến độ Cây Ô #' + sel.tileNum : 'Plot #' + sel.tileNum + ' Growth'}</span><span>${sel.cropId ? `${Math.round(sel.gdd)}/${cropsMap[sel.cropId].gdd_maturity} GDD` : '0 GDD'}</span></div>
    <div class="stage-steps" style="margin-bottom:4px">
      ${stages.map((st, idx) => `<div class="stage-step ${idx < curIdx ? 'done' : idx === curIdx ? 'current' : ''}"><div class="stage-pip"></div><span>${st.lbl}</span></div>`).join('')}
    </div>
    <div class="cozy-sec-head"><span>📖 ${L === 'vi' ? 'Cốt truyện Farm Navigators' : 'Farm Navigators Storyline'}</span><span>${f.totalUnlockedHa}/57 ha</span></div>
    <div class="cozy-story-step ${!ch1Done ? 'active' : ''}">
      <strong>${ch1Done ? '✅' : '🧭'} ${L === 'vi' ? 'Chương 1: Kỹ sư Đất 1 ha' : 'Ch.1: 1 ha Navigator'}</strong><br/>
      <span class="muted">${L === 'vi' ? 'Định vị tọa độ, đọc địa hình NASADEM & gieo giống đầu tiên (hoặc đan xen).' : 'Verify site terrain and sow your first matched crop(s).'}</span>
    </div>
    <div class="cozy-story-step ${ch1Done && !ch2Done ? 'active' : ''}">
      <strong>${ch2Done ? '✅' : '🚜'} ${L === 'vi' ? 'Chương 2: Vành đai 9 ha (Sương mù)' : 'Ch.2: 9 ha Ring'}</strong><br/>
      <span class="muted">${L === 'vi' ? 'Giữ Bền vững ≥1.1×, trồng hoa & mở rộng 8 ô liền kề qua sương mù.' : 'Keep Sustainability ≥1.1× and unlock surrounding plots.'}</span>
    </div>
    <div class="cozy-story-step ${ch2Done && !ch3Done ? 'active' : ''}">
      <strong>${ch3Done ? '✅' : '🛰️'} ${L === 'vi' ? 'Chương 3: Trang trại Vệ tinh 50+ ha' : 'Ch.3: 50+ ha Smart Farm'}</strong><br/>
      <span class="muted">${L === 'vi' ? 'Xây Trạm Vệ tinh để quét sườn dốc NASADEM xuyên sương & mở 25 ô.' : 'Build Sat Station to scan foggy NASADEM slopes & reach 50+ ha.'}</span>
    </div>
    <div class="cozy-specs">
      <div class="cozy-spec-row"><span>${L === 'vi' ? 'Vụ đã thu / Bẫy né' : 'Harvests / Traps'}</span><strong>${f.harvestedCount} / ${f.trapsAvoided}</strong></div>
      <div class="cozy-spec-row"><span>${L === 'vi' ? 'Nước / Đất / Môi trường' : 'Water / Soil / Env'}</span><strong>${sust.waterScore} / ${sust.soilScore} / ${sust.envScore}</strong></div>
    </div>
    <div class="cozy-alert-strip">${f.alerts.length ? f.alerts.map((a) => `<div>• ${a.text}</div>`).join('') : `🛰️ ${L === 'vi' ? 'Đồng ruộng bình yên.' : 'All fields stable.'}`}</div>
    <button type="button" class="cozy-primary-btn" id="drw-report-btn">📊 ${L === 'vi' ? 'Mở Báo cáo & Stress-Test 10 năm' : 'Open Report & 10-Yr Stress Test'}</button>
  `;
  body.querySelector('#drw-report-btn').onclick = openReportScreen;
}

function renderTerrainDrawer(body, f, L, sel) {
  const st = f.station;
  const clim = st.climatology;
  const grp = classifyClimateGroup(clim.t2m_min_month, clim.t2m_max_month, clim.rain_annual_mm);
  body.innerHTML = `
    <div class="crop-shop-card best">
      <strong>📍 ${st.name[L]} (${st.lat}°, ${st.lon}°)</strong>
      <div class="muted">${grp[L]}</div>
      <div>NASADEM Ô #${sel.tileNum}: <strong>${sel.elevationM} m</strong> · ${L === 'vi' ? 'Độ dốc' : 'Slope'} <strong>${sel.slopeDeg}°</strong></div>
    </div>
    <div class="cozy-specs">
      <div class="cozy-spec-row"><span>T_min / T_max</span><strong>${clim.t2m_min_month}° / ${clim.t2m_max_month}°C</strong></div>
      <div class="cozy-spec-row"><span>${L === 'vi' ? 'Mưa TB năm' : 'Annual Rain'}</span><strong>${clim.rain_annual_mm} mm</strong></div>
      <div class="cozy-spec-row"><span>${L === 'vi' ? 'Rủi ro chính' : 'Primary Risk'}</span><strong>${st.primary_risk[L]}</strong></div>
    </div>
    <button type="button" class="cozy-primary-btn" id="drw-change-site">🌍 ${L === 'vi' ? 'Đổi Vị trí / Quay lại Bước 1' : 'Change Location (Step 1)'}</button>
  `;
  body.querySelector('#drw-change-site').onclick = () => showScreen('setup');
}

function renderFarmScreen() {
  const L = state.lang;
  const f = state.farm;
  const obs = f.lastObs;
  const sust = computeFarmSustainability(f);
  const unlockedCount = f.grid.filter((t) => t.unlocked).length;
  const weatherIcon = obs.rainMm >= 20 ? '⛈️' : obs.rainMm > 1 ? '🌦️' : '☀️';
  const formattedDate = `${obs.dateStr.slice(0, 4)}-${obs.dateStr.slice(4, 6)}-${obs.dateStr.slice(6, 8)}`;

  const healthyHa = f.grid.filter((t) => t.unlocked && t.som >= 50 && t.moisture >= 25).reduce((s, t) => s + t.areaHa, 0);
  const worldCellCount = Math.max(1, state.unlockedWorldCells.size);

  state.farmCanvas?.setState({
    farm: f,
    profiles: state.profiles,
    selectedTileIdx: state.selectedTileIdx,
    lang: L,
    viewOverlay: state.viewOverlay,
    resLevel: state.isFreeCoord ? 1 : state.resLevel,
  });

  document.getElementById('farm-hud').innerHTML = `
    <div class="cozy-hud-site">
      <span class="cozy-leaf-badge">🌿</span>
      <div>
        <strong>${f.station.name[L]}</strong>
        <div class="muted" style="font-size:0.72rem">📅 ${formattedDate} · ${L === 'vi' ? 'Tuần' : 'Week'} <strong>${f.currentWeek || 1}/${f.totalWeeks || 12}</strong> · ${weatherIcon} ${obs.t2m}°C</div>
      </div>
    </div>
    <div class="cozy-hud-chips">
      <span class="cozy-stat-pill pill-cream">🪙 ${f.coins} ${L === 'vi' ? 'Xu' : 'Coins'}</span>
      <span class="cozy-stat-pill pill-sky ${(f.waterBudgetM3 ?? 1200) < 250 ? 'pill-water-low' : ''}">💧 ${L === 'vi' ? 'Quỹ nước' : 'Water'}: ${f.waterBudgetM3 ?? 1200} m³</span>
      <span class="cozy-stat-pill pill-slate">🌿 ${healthyHa} ha</span>
      <span class="cozy-stat-pill pill-mint">🍃 ${L === 'vi' ? 'Bền vững' : 'Sust.'} ×${sust.mult}</span>
    </div>
  `;

  const cropsMap = Object.fromEntries(state.profiles.crops.map((c) => [c.id, c]));
  const flowersMap = Object.fromEntries(state.profiles.flowers.map((fl) => [fl.id, fl]));
  const sel = f.grid[state.selectedTileIdx];
  const unc = sel.groundTruthDaysLeft > 0 ? 3 : computeUncertaintyBand(sel.areaHa, state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel));
  const fc = simulatedForecast(f.dailyRows, f.dayIdx);
  const rain7d = fc.reduce((s, d) => s + (d.rainMm || 0), 0).toFixed(0);
  const smapPct = Math.round(obs.gwettop * 100);
  const smapGap = Math.abs(smapPct - sel.moisture) >= 20 && sel.groundTruthDaysLeft <= 0;
  const outside = Boolean(state.farmCanvas?.animalsOutside);

  // LEFT PANEL: Weekly Decisions
  const leftEl = document.getElementById('weekly-decision-panel');
  if (leftEl) {
    const selCrop = sel.cropId ? cropsMap[sel.cropId] : null;
    const isRipe = sel.stage === 'ripe';
    leftEl.innerHTML = `
      <div class="cockpit-panel-head">
        <span>📝 ${L === 'vi' ? `Quyết định Tuần ${f.currentWeek || 1}` : `Week ${f.currentWeek || 1} Decisions`}</span>
        <span class="muted" style="font-size:0.72rem">#${sel.tileNum} (${sel.areaHa} ha)</span>
      </div>
      <div class="crop-shop-card" style="background:var(--surface-2)">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
          <strong>${selCrop ? `${selCrop.icon} ${selCrop.name[L]}` : (L === 'vi' ? '🟫 Đất trống' : '🟫 Empty Plot')}</strong>
          ${isRipe
            ? `<button type="button" class="cozy-chip-btn" id="dec-harvest-btn" style="background:#16a34a;color:#fff">🌾 ${L === 'vi' ? 'Thu hoạch!' : 'Harvest!'}</button>`
            : `<button type="button" class="cozy-chip-btn" id="dec-pick-crop">🌱 ${L === 'vi' ? 'Chọn giống' : 'Pick Crop'}</button>`}
        </div>
        <div class="muted" style="font-size:0.72rem">💧 ${L === 'vi' ? 'Ẩm rễ' : 'Root'}: <strong>${Math.round(sel.moisture)}%</strong> (±${unc}%) · SOM: <strong>${sel.som.toFixed(0)}</strong></div>
      </div>

      <div>
        <div class="cozy-sec-head" style="margin-bottom:4px"><span>💧 ${L === 'vi' ? 'Tưới nước (Quỹ nước)' : 'Irrigate (Budget)'}</span><strong>${state.weekIrrigMm} mm</strong></div>
        <div class="dec-seg-row">
          ${[0, 20, 40].map((mm) => `<button type="button" class="dec-seg-btn dec-irr-btn ${state.weekIrrigMm === mm ? 'active' : ''}" data-mm="${mm}">${mm} mm</button>`).join('')}
        </div>
      </div>

      <div>
        <div class="cozy-sec-head" style="margin-bottom:4px"><span>🧪 ${L === 'vi' ? 'Bón đạm (kg/ha)' : 'Fertilizer (kg/ha)'}</span><span class="muted">${fc[1]?.rainMm >= 35 ? (L === 'vi' ? '⚠️ Sắp mưa!' : '⚠️ Rain soon!') : (L === 'vi' ? 'An toàn' : 'Safe')}</span></div>
        <div class="dec-seg-row">
          ${[0, 30, 60].map((kg) => `<button type="button" class="dec-seg-btn dec-fert-btn ${state.weekFertKg === kg ? 'active' : ''}" data-kg="${kg}">${kg === 0 ? (L === 'vi' ? 'Không' : '0') : `${kg} kg`}</button>`).join('')}
        </div>
      </div>

      <div>
        <div class="cozy-sec-head" style="margin-bottom:4px"><span>🐄 ${L === 'vi' ? 'Đàn vật nuôi' : 'Livestock'}</span><span class="${obs.thi >= 80 ? 'err-txt' : 'ok-txt'}">THI ${obs.thi}</span></div>
        <div class="res-toggle-row">
          <button type="button" class="dec-seg-btn ${outside ? 'active' : ''}" id="dec-barn-out">🌿 ${L === 'vi' ? 'Bãi cỏ' : 'Pasture'}</button>
          <button type="button" class="dec-seg-btn ${!outside ? 'active' : ''}" id="dec-barn-in">🏠 ${L === 'vi' ? 'Về chuồng' : 'In Barn'}</button>
        </div>
      </div>

      <button type="button" class="btn-outline" id="dec-gt-btn">🔍 ${L === 'vi' ? 'Thăm đồng Ô #' + sel.tileNum + ' (±3%)' : 'Ground-Truth #' + sel.tileNum + ' (±3%)'}</button>
      <button type="button" class="cozy-primary-btn" id="btn-end-week" style="margin-top:auto">✅ ${L === 'vi' ? `Kết thúc tuần ${f.currentWeek || 1}` : `End Week ${f.currentWeek || 1}`}</button>
    `;

    leftEl.querySelector('#dec-pick-crop').onclick = () => {
      const ranked = state.profiles.crops
        .map((c) => ({ crop: c, ...evaluateTerrainCropSuitability(f.station.climatology, sel.elevationM, sel.slopeDeg, c, sel.areaHa) }))
        .sort((a, b) => b.score - a.score);
      showModal(L === 'vi' ? `🌱 Chọn giống cho Thửa #${sel.tileNum}` : `🌱 Pick Seed for Plot #${sel.tileNum}`, `
        <div class="dict-list" style="max-height:360px">
          ${ranked.map((r) => `
            <div class="crop-shop-card ${r.tier === 'best' ? 'best' : ''}" style="flex-direction:row;justify-content:space-between;align-items:center">
              <div><strong>${r.crop.icon} ${r.crop.name[L]}</strong> (${r.score}%)<br/><span class="muted">${r.terrainNote[L]}</span></div>
              <button type="button" class="btn-primary-sm modal-sow-btn" data-cid="${r.crop.id}" data-cost="${r.seedCost}">${r.seedCost} Xu</button>
            </div>
          `).join('')}
        </div>
      `);
      document.querySelectorAll('.modal-sow-btn').forEach((b) => {
        b.onclick = () => {
          sowCropOnSelectedTile(b.dataset.cid, Number(b.dataset.cost), false);
          document.getElementById('action-modal').classList.add('hidden');
        };
      });
    };
    const hBtn = leftEl.querySelector('#dec-harvest-btn');
    if (hBtn) hBtn.onclick = harvestSelectedTile;
    leftEl.querySelectorAll('.dec-irr-btn').forEach((b) => {
      b.onclick = () => { state.weekIrrigMm = Number(b.dataset.mm); renderFarmScreen(); };
    });
    leftEl.querySelectorAll('.dec-fert-btn').forEach((b) => {
      b.onclick = () => { state.weekFertKg = Number(b.dataset.kg); renderFarmScreen(); };
    });
    leftEl.querySelector('#dec-barn-out').onclick = () => { state.farmCanvas?.setAnimalsOutside(true); renderFarmScreen(); };
    leftEl.querySelector('#dec-barn-in').onclick = () => { state.farmCanvas?.setAnimalsOutside(false); renderFarmScreen(); };
    leftEl.querySelector('#dec-gt-btn').onclick = performGroundTruthing;
    leftEl.querySelector('#btn-end-week').onclick = advanceOneWeek;
  }

  // RIGHT PANEL: Fixed Read-Only NASA Satellite Data
  const rightEl = document.getElementById('nasa-sat-panel');
  if (rightEl) {
    let hint = L === 'vi' ? '🛰️ Thời tiết ổn định. Quan sát NDVI & SMAP trước khi tưới!' : '🛰️ Weather stable. Check NDVI & SMAP before irrigating!';
    if (fc[1]?.rainMm >= 35) hint = L === 'vi' ? `🌧️ Sắp mưa lớn (~${fc[1].rainMm} mm)! Không bón đạm kẻo rửa trôi.` : `🌧️ Heavy rain soon (~${fc[1].rainMm} mm)! Skip Urea to stop runoff.`;
    else if (obs.thi >= 80) hint = L === 'vi' ? `🔥 Trời rất nóng (THI ${obs.thi})! Đưa vật nuôi về chuồng ngay.` : `🔥 High heat (THI ${obs.thi})! Move livestock inside barn.`;
    else if (smapGap) hint = L === 'vi' ? `⚠️ SMAP 5cm (${smapPct}%) khác ẩm rễ (${Math.round(sel.moisture)}%)! Bấm Thăm đồng.` : `⚠️ SMAP 5cm (${smapPct}%) differs from root! Ground-Truth.`;

    rightEl.innerHTML = `
      <div class="cockpit-panel-head">
        <span>🛰️ ${L === 'vi' ? 'Dữ liệu Vệ tinh NASA' : 'NASA Satellite Data'}</span>
        <span class="suit-badge suit-best">${L === 'vi' ? 'Cố định' : 'Read-Only'}</span>
      </div>
      <div class="nasa-layer-grid">
        <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'ndvi' ? 'active' : ''}" data-ov="ndvi">🌿 NDVI</button>
        <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'smap' ? 'active' : ''}" data-ov="smap">💧 ${L === 'vi' ? 'Độ ẩm đất' : 'SMAP'}</button>
        <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'gpm' ? 'active' : ''}" data-ov="gpm">🌧️ ${L === 'vi' ? 'Mưa 7 ngày' : 'GPM 7d'}</button>
        <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'thermal' ? 'active' : ''}" data-ov="thermal">🌡️ ${L === 'vi' ? 'Nhiệt THI' : 'Thermal'}</button>
      </div>
      <div class="tablet-legend-box" style="margin:0">
        <div style="display:flex;justify-content:space-between;font-weight:700"><span>NDVI</span><span class="muted">0.2 → 0.8+</span></div>
        <div class="tablet-legend-bar" style="background:linear-gradient(90deg,#eab308,#84cc16,#16a34a)"></div>
      </div>
      <div class="res-toggle-row">
        <button type="button" class="dec-seg-btn ${state.resLevel === 3 ? 'active' : ''}" id="sat-res-30">HLS 30 m</button>
        <button type="button" class="dec-seg-btn ${state.resLevel !== 3 ? 'active' : ''}" id="sat-res-250">MODIS 250 m</button>
      </div>
      <div class="cozy-specs" style="font-size:0.75rem">
        <div class="cozy-spec-row"><span>SMAP (5 cm)</span><strong>${smapPct}%</strong></div>
        <div class="cozy-spec-row"><span>GPM (${L === 'vi' ? 'Mưa 7 ngày' : '7d Rain'})</span><strong>~${rain7d} mm</strong></div>
        <div class="cozy-spec-row"><span>NASA POWER (T2M)</span><strong>${obs.t2m}°C · THI ${obs.thi}</strong></div>
        <div class="cozy-spec-row"><span>NASADEM (30 m)</span><strong>${sel.scanned ? `${sel.elevationM}m / ${sel.slopeDeg}°` : '🌫️ ±' + unc + '%'}</strong></div>
      </div>
      <div class="trap-banner" style="margin-top:auto;font-size:0.74rem">${hint}</div>
    `;
    rightEl.querySelectorAll('.nasa-layer-btn').forEach((b) => {
      b.onclick = () => { state.viewOverlay = b.dataset.ov; renderFarmScreen(); };
    });
    rightEl.querySelector('#sat-res-30').onclick = () => { state.resLevel = 3; renderFarmScreen(); };
    rightEl.querySelector('#sat-res-250').onclick = () => { state.resLevel = 2; renderFarmScreen(); };
  }

  // BOTTOM: Weekly Timeline Bar
  const tlEl = document.getElementById('weekly-timeline-bar');
  if (tlEl) {
    const curW = f.currentWeek || 1;
    const totW = f.totalWeeks || 12;
    const stageNames = L === 'vi'
      ? (curW <= 2 ? 'Gieo sạ' : curW <= 5 ? 'Đẻ nhánh' : curW <= 8 ? 'Làm đòng' : curW <= 10 ? 'Trổ bông' : 'Chín & Thu hoạch')
      : (curW <= 2 ? 'Sprouting' : curW <= 5 ? 'Vegetative' : curW <= 8 ? 'Booting' : curW <= 10 ? 'Flowering' : 'Ripe');
    tlEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.76rem">
        <span><strong>${L === 'vi' ? 'Giai đoạn hiện tại:' : 'Current Stage:'}</strong> <span style="color:var(--primary);font-weight:800">${stageNames}</span></span>
        <span class="muted">${L === 'vi' ? 'Mỗi tuần = 7 ngày dữ liệu NASA' : 'Each week = 7 days of NASA data'}</span>
      </div>
      <div class="week-pills-row">
        ${Array.from({ length: totW }, (_, i) => {
          const w = i + 1;
          const cls = w < curW ? 'done' : w === curW ? 'current' : '';
          return `<div class="week-pill ${cls}">${w}</div>`;
        }).join('')}
      </div>
    `;
  }

  // Quick 3-Step Mission Progress Pill (ONLY shown in Quick Demo mode)
  const qmEl = document.getElementById('quick-mission-bar');
  if (qmEl) {
    if (!state.isDemoMode) {
      qmEl.classList.add('hidden');
    } else {
      qmEl.classList.remove('hidden');
      const s1 = f.grid.some((t) => Boolean(t.cropId)) || f.harvestedCount > 0;
      const s2 = f.trapsAvoided > 0 || f.grid.some((t, i) => i !== 4 && t.scanned);
      const s3 = f.harvestedCount > 0;
      qmEl.innerHTML = `
        <span class="qm-step ${s1 ? 'done' : 'current'}">${s1 ? '✓' : '1.'} 🌱 ${L === 'vi' ? 'Gieo giống' : 'Plant'}</span>
        <span>→</span>
        <span class="qm-step ${s2 ? 'done' : s1 ? 'current' : ''}">${s2 ? '✓' : '2.'} 🔍 ${L === 'vi' ? 'Thăm đồng (±3%)' : 'Ground-Truth'}</span>
        <span>→</span>
        <span class="qm-step clickable ${s3 ? 'done' : s2 ? 'current' : ''}" id="qm-report-link">${s3 ? '✓' : '3.'} 📊 ${L === 'vi' ? 'Thu hoạch & Báo cáo' : 'Harvest & Report'}</span>
      `;
      const rLink = qmEl.querySelector('#qm-report-link');
      if (rLink) rLink.onclick = openReportScreen;
    }
  }

  // Sync left iconic rail labels & active state
  const railMap = L === 'vi'
    ? { 'rail-lbl-sat': 'Vệ tinh', 'rail-lbl-crops': 'Cây trồng', 'rail-lbl-live': 'Vật nuôi', 'rail-lbl-def': 'Công trình', 'rail-lbl-story': 'Cốt truyện', 'rail-lbl-site': 'Vị trí', 'rail-lbl-map': 'Bản đồ' }
    : { 'rail-lbl-sat': 'Satellite', 'rail-lbl-crops': 'Crops', 'rail-lbl-live': 'Animals', 'rail-lbl-def': 'Structures', 'rail-lbl-story': 'Story', 'rail-lbl-site': 'Site', 'rail-lbl-map': 'Map' };
  Object.entries(railMap).forEach(([id, txt]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  });
  document.querySelectorAll('#left-icon-rail .rail-btn[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === state.activeDrawerTab);
  });

  const cropsMap = Object.fromEntries(state.profiles.crops.map((c) => [c.id, c]));
  const flowersMap = Object.fromEntries(state.profiles.flowers.map((fl) => [fl.id, fl]));
  const liveMap = Object.fromEntries(state.profiles.livestock.map((lv) => [lv.id, lv]));
  const sel = f.grid[state.selectedTileIdx];
  const unc = sel.groundTruthDaysLeft > 0 ? 3 : computeUncertaintyBand(sel.areaHa, state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel));
  const fc = simulatedForecast(f.dailyRows, f.dayIdx);

  // Render Collapsible Drawer if open
  const drawerEl = document.getElementById('cozy-drawer');
  const bodyEl = document.getElementById('drawer-body');
  if (!state.activeDrawerTab) {
    drawerEl.classList.add('hidden');
  } else {
    drawerEl.classList.remove('hidden');
    const titles = L === 'vi'
      ? { sat: '🛰️ Chỉ số Vệ tinh NASA', crops: '🌱 Chọn Giống Cây & Đất', livestock: '🐾 Vật nuôi & Hệ thống Chuồng', defense: '🏗️ Công trình Nông trại', story: '📖 Tiến độ & Cốt truyện', terrain: '📍 Vị trí & Địa hình' }
      : { sat: '🛰️ NASA Metrics & Maps', crops: '🌱 Seeds & Soil', livestock: '🐾 Livestock & Barns', defense: '🏗️ Farm Structures', story: '📖 Story & Progress', terrain: '📍 Site & Terrain' };
    document.getElementById('drawer-title').textContent = titles[state.activeDrawerTab] || 'Farm';
    if (state.activeDrawerTab === 'sat') renderSatDrawer(bodyEl, f, L, obs, sel, unc, fc);
    else if (state.activeDrawerTab === 'crops') renderCropsDrawer(bodyEl, f, L, sel, cropsMap, flowersMap, fc);
    else if (state.activeDrawerTab === 'livestock') renderLivestockDrawer(bodyEl, f, L, obs, sel, liveMap);
    else if (state.activeDrawerTab === 'defense') renderDefenseDrawer(bodyEl, f, L, sel);
    else if (state.activeDrawerTab === 'story') renderStoryDrawer(bodyEl, f, L, sel, sust, cropsMap);
    else if (state.activeDrawerTab === 'terrain') renderTerrainDrawer(bodyEl, f, L, sel);
  }

  // Persistent AI Farmer Disaster Warning Bubble (stays until clicked)
  const bubbleEl = document.getElementById('ai-hello-bubble');
  if (bubbleEl) {
    let disasterMsg = '';
    let disasterType = '';
    if (fc[1] && fc[1].rainMm >= 35) {
      disasterType = 'rain';
      disasterMsg = L === 'vi'
        ? `⚠️ Sắp mưa lớn (~${fc[1].rainMm}mm)! Bấm xem hướng dẫn!`
        : `⚠️ Heavy rain soon (~${fc[1].rainMm}mm)! Click for guide!`;
    } else if (obs.thi >= 80) {
      disasterType = 'heat';
      disasterMsg = L === 'vi'
        ? `🔥 Nắng nóng THI ${obs.thi}! Bấm xem hướng dẫn!`
        : `🔥 Heat stress THI ${obs.thi}! Click for guide!`;
    } else if (obs.t2m <= 2) {
      disasterType = 'frost';
      disasterMsg = L === 'vi'
        ? `❄️ Rét đậm ${obs.t2m}°C! Bấm xem hướng dẫn!`
        : `❄️ Freezing ${obs.t2m}°C! Click for guide!`;
    } else if (f.waterTankPct < 15) {
      disasterType = 'drought';
      disasterMsg = L === 'vi'
        ? `💧 Cạn nước (${f.waterTankPct}%)! Bấm xem hướng dẫn!`
        : `💧 Water low (${f.waterTankPct}%)! Click for guide!`;
    }
    const dKey = disasterType ? `${f.dateStr}_${disasterType}` : '';
    state.currentDisasterKey = dKey;
    if (dKey && state.disasterAckKey !== dKey) {
      bubbleEl.textContent = disasterMsg;
      bubbleEl.classList.add('alert-active');
    } else {
      bubbleEl.textContent = L === 'vi' ? 'Xin chào! 👋' : 'Hello! 👋';
      bubbleEl.classList.remove('alert-active');
    }
  }

  // Notification toast inside stage
  const toastEl = document.getElementById('farm-alerts');
  toastEl.textContent = f.alerts.length ? f.alerts[0].text : (L === 'vi' ? '🛰️ Đồng ruộng ổn định' : '🛰️ All fields stable');
  document.getElementById('tablet-dot').classList.toggle('hidden', f.alerts.length === 0 && obs.thi < 72);

  // Compact Bottom Bar inside #canvas-stage
  const plotLabel = `<strong>${L === 'vi' ? 'Thửa' : 'Plot'} #${sel.tileNum}</strong> (${sel.areaHa} ha · ${sel.elevationM}m/${sel.slopeDeg}°) · ${
    sel.cropId
      ? `${cropsMap[sel.cropId].icon} ${cropsMap[sel.cropId].name[L]}`
      : (L === 'vi' ? 'Đất trống — chọn giống!' : 'Empty — pick seeds!')
  } · 💧${Math.round(sel.moisture)}%`;
  document.getElementById('bottom-plot-summary').innerHTML = plotLabel;

  const qAct = document.getElementById('bottom-quick-actions');
  const isRipe = sel.unlocked && sel.stage === 'ripe';
  qAct.innerHTML = `
    ${isRipe ? `<button type="button" class="cozy-harvest-btn" style="width:auto;padding:5px 10px;font-size:0.74rem" id="btm-harv">${L === 'vi' ? '🌾 THU HOẠCH!' : '🌾 HARVEST!'}</button>` : ''}
    <button type="button" class="cozy-chip-btn" id="btm-crops">🌱 ${L === 'vi' ? 'Chọn giống' : 'Seeds'}</button>
    <button type="button" class="cozy-chip-btn" id="btm-irr">💧 ${L === 'vi' ? 'Tưới' : 'Water'}</button>
    <button type="button" class="cozy-chip-btn" id="btm-gt">🔍 ±3%</button>
  `;
  const bh = qAct.querySelector('#btm-harv');
  if (bh) bh.onclick = harvestSelectedTile;
  qAct.querySelector('#btm-crops').onclick = () => { state.activeDrawerTab = 'crops'; renderFarmScreen(); };
  qAct.querySelector('#btm-irr').onclick = irrigateSelectedTile;
  qAct.querySelector('#btm-gt').onclick = performGroundTruthing;

  document.getElementById('btn-smart-skip').textContent = L === 'vi' ? '⏩ +1 Tuần >>' : '⏩ +1 Week >>';

  // Quick 3-Step Mission Progress Pill
  const qmEl = document.getElementById('quick-mission-bar');
  if (qmEl) {
    const s1 = f.grid.some((t) => Boolean(t.cropId)) || f.harvestedCount > 0;
    const s2 = f.trapsAvoided > 0 || f.grid.some((t, i) => i !== 4 && t.scanned);
    const s3 = f.harvestedCount > 0;
    qmEl.innerHTML = `
      <span class="qm-step ${s1 ? 'done' : 'current'}">${s1 ? '✓' : '1.'} 🌱 ${L === 'vi' ? 'Gieo giống' : 'Plant'}</span>
      <span>→</span>
      <span class="qm-step ${s2 ? 'done' : s1 ? 'current' : ''}">${s2 ? '✓' : '2.'} 🔍 ${L === 'vi' ? 'Thăm đồng (±3%)' : 'Ground-Truth'}</span>
      <span>→</span>
      <span class="qm-step clickable ${s3 ? 'done' : s2 ? 'current' : ''}" id="qm-report-link">${s3 ? '✓' : '3.'} 📊 ${L === 'vi' ? 'Thu hoạch & Báo cáo' : 'Harvest & Report'}</span>
    `;
    const rLink = qmEl.querySelector('#qm-report-link');
    if (rLink) rLink.onclick = openReportScreen;
  }

  // Update AI Farmer Assistant bubble
  const aiBubble = document.getElementById('ai-farmer-bubble');
  if (aiBubble) {
    let advice = L === 'vi'
      ? `T2M ${obs.t2m}°C · SMAP 5cm ${Math.round(obs.gwettop * 100)}%. Bấm tôi để xem Từ điển & Cảnh báo!`
      : `T2M ${obs.t2m}°C · SMAP 5cm ${Math.round(obs.gwettop * 100)}%. Click for AI Guide & Encyclopedia!`;
    if (f.waterTankPct < 15) {
      advice = L === 'vi' ? '⚠️ Bình nước sắp cạn! Ấn dòng sông để lấy nước ngay.' : '⚠️ Water tank low! Click the river to fetch water.';
    } else if (fc[1] && fc[1].rainMm >= 40) {
      advice = L === 'vi' ? `🌧️ Cảnh báo mưa lớn ~${fc[1].rainMm}mm! Hoãn bón Urea, dựng bờ bao.` : `🌧️ Heavy rain ~${fc[1].rainMm}mm forecast! Avoid Urea, build levees.`;
    } else if (obs.thi >= 80) {
      advice = L === 'vi' ? `🔥 THI=${obs.thi} nắng nóng! Bật làm mát chuồng ngay.` : `🔥 Heat THI=${obs.thi}! Cool livestock barns now.`;
    }
    aiBubble.textContent = advice;
  }
}

function irrigateSelectedTile() {
  const f = state.farm;
  const tile = f.grid[state.selectedTileIdx];
  if (!tile.unlocked) return;
  if (f.waterTankPct < 10) {
    const msg = state.lang === 'vi'
      ? 'Bình nước đã cạn! Hãy nhấn chuột vào dòng sông 3D phía trước để người nông dân ra lấy nước.'
      : 'Water tank empty! Click the 3D river in front of the farm to send your farmer for water.';
    f.alerts.unshift({ type: 'water', text: `🌊 ${msg}` });
    renderFarmScreen();
    openRiverWaterModal();
    return;
  }
  const used = f.irrigLevel === 3 ? 6 : 10;
  f.waterTankPct = Math.max(0, Number((f.waterTankPct - used).toFixed(1)));
  if (tile.moisture > 70) {
    f.waterScore = Math.max(10, f.waterScore - 2);
  } else {
    f.waterScore = Math.min(100, f.waterScore + 3);
  }
  tile.moisture = Math.min(82, Number((tile.moisture + 18).toFixed(1)));
  state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '+18% 💧', '#38bdf8');
  renderFarmScreen();
}

function openRiverWaterModal() {
  const f = state.farm;
  const L = state.lang;
  if (!f) return;
  const options = [
    { id: 'bucket', gain: 25, cost: 0, title: L === 'vi' ? '🪣 Múc Xô Tay (+25% · Miễn phí)' : '🪣 Hand Bucket (+25% · Free)', desc: L === 'vi' ? 'Nông dân tự múc nước sông bằng xô.' : 'Farmer scoops river water by hand.' },
    { id: 'cart', gain: 55, cost: 15, title: L === 'vi' ? '🛒 Xe Kéo Nước (+55% · 15 Xu)' : '🛒 Water Cart (+55% · 15 Coins)', desc: L === 'vi' ? 'Chở thùng nước lớn đổ đầy bình chứa.' : 'Haul a full barrel to the water tank.' },
    { id: 'pump', gain: 100, cost: 30, title: L === 'vi' ? '⛽ Bơm Nước Sông (+100% · 30 Xu)' : '⛽ River Pump (+100% · 30 Coins)', desc: L === 'vi' ? 'Bơm đầy ngay 100% bình nước trang trại.' : 'Refills farm water tank to 100%.' },
  ];
  showModal(L === 'vi' ? `🌊 Lấy nước từ Dòng sông (Hiện có ${f.waterTankPct}%)` : `🌊 Fetch Water from River (${f.waterTankPct}%)`, `
    <div class="dict-list">
      ${options.map((o) => `
        <button type="button" class="choice-card river-opt" data-gain="${o.gain}" data-cost="${o.cost}">
          <strong>${o.title}</strong><br/>
          <span class="muted">${o.desc}</span>
        </button>
      `).join('')}
    </div>
  `);
  document.querySelectorAll('.river-opt').forEach((btn) => {
    btn.onclick = () => {
      const cost = Number(btn.dataset.cost);
      const gain = Number(btn.dataset.gain);
      if (f.coins < cost) {
        alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!');
        return;
      }
      f.coins -= cost;
      f.waterTankPct = Math.min(100, Number((f.waterTankPct + gain).toFixed(1)));
      document.getElementById('action-modal').classList.add('hidden');
      state.farmCanvas?.spawnPopupAtWorld(-9.0, 4.2, 1.8, `+${gain}% 💧`, '#0284c7');
      renderFarmScreen();
    };
  });
}

function handlePastureClick(biome) {
  const f = state.farm;
  const L = state.lang;
  if (!f) return;
  const names = {
    tropical: L === 'vi' ? '🌴 Vườn cây ăn quả & Ao bèo ven kênh (Hợp vùng Nhiệt đới ẩm)' : '🌴 Tropical Orchard & Duck Pond (Humid Delta)',
    mediterranean: L === 'vi' ? '🫒 Vườn Ô-liu & Đồng cỏ bậc thang (Hợp sườn dốc Địa Trung Hải)' : '🫒 Terraced Olive Meadow (Sloped Mediterranean)',
    forest: L === 'vi' ? '🌳 Vườn rừng sinh thái & Cỏ bóng râm (Hợp cao nguyên/rừng)' : '🌳 Agroforestry Grazing Glade (Forest Highland)',
    temperate: L === 'vi' ? '🌾 Đồng cỏ thảo nguyên & Cỏ ba lá (Hợp vùng Ôn đới đồng bằng)' : '🌾 Prairie Clover Pasture (Temperate Plains)',
    dryland: L === 'vi' ? '🌵 Bãi cỏ chịu hạn & Cây keo che mát (Hợp vùng Khô hạn)' : '🌵 Dryland Acacia Paddock (Semi-Arid)',
  };
  const label = names[biome] || names.temperate;
  state.farmCanvas?.spawnPopupAtWorld(10.2, 2.2, 3.2, L === 'vi' ? '🌿 Bãi chăn thả' : '🌿 Pasture', '#15803d');
  f.alerts.unshift({ type: 'pasture', text: label });
  renderFarmScreen();
}

function openWaterTankModal() {
  const f = state.farm;
  const L = state.lang;
  if (!f) return;
  const sel = f.grid[state.selectedTileIdx];
  const irrigNames = L === 'vi' ? ['Thủ công', 'Mương dẫn', 'Nhỏ giọt'] : ['Manual', 'Canal', 'Drip'];
  const upgCost = f.irrigLevel === 1 ? 180 : 350;
  showModal(L === 'vi' ? '💧 Hệ thống Thủy lợi & Bình nước' : '💧 Water Tank & Irrigation System', `
    <div class="dict-item">
      <strong>${L === 'vi' ? 'Mực nước hiện tại:' : 'Current Water Level:'}</strong> ${f.waterTankPct}%<br/>
      <strong>${L === 'vi' ? 'Hệ thống tưới:' : 'Irrigation System:'}</strong> ${irrigNames[f.irrigLevel - 1]}<br/>
      <span class="muted">${L === 'vi' ? 'Bình nước tự nạp thêm khi trời mưa. Khi mực nước thấp, hãy ra sông lấy thêm nước!' : 'Tank refills automatically with rain. Fetch river water when low!'}</span>
    </div>
    <div class="cozy-btn-row" style="margin-top:10px">
      <button type="button" class="btn-primary-sm" id="tank-irrigate">💧 ${L === 'vi' ? 'Tưới Ô #' + sel.tileNum : 'Irrigate #' + sel.tileNum}</button>
      <button type="button" class="btn-outline" id="modal-go-river">🌊 ${L === 'vi' ? 'Ra sông lấy nước' : 'Fetch River Water'}</button>
      ${f.irrigLevel < 3 ? `<button type="button" class="btn-outline" id="tank-upg-irrig">⬆️ ${L === 'vi' ? 'Nâng cấp' : 'Upgrade'} (-${upgCost} Xu)</button>` : ''}
    </div>
  `);
  document.getElementById('tank-irrigate').onclick = () => {
    irrigateSelectedTile();
    openWaterTankModal();
  };
  document.getElementById('modal-go-river').onclick = () => {
    document.getElementById('action-modal').classList.add('hidden');
    openRiverWaterModal();
  };
  const upgBtn = document.getElementById('tank-upg-irrig');
  if (upgBtn) {
    upgBtn.onclick = () => {
      if (f.coins < upgCost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
      f.coins -= upgCost;
      f.irrigLevel++;
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, L === 'vi' ? '💧 Đã nâng cấp!' : '💧 Upgraded!', '#0284c7');
      renderFarmScreen();
      openWaterTankModal();
    };
  }
}

function harvestSelectedTile() {
  const f = state.farm;
  const tile = f.grid[state.selectedTileIdx];
  const ripe1 = tile.unlocked && tile.cropId && tile.stage === 'ripe';
  const ripe2 = tile.unlocked && tile.intercropId && tile.stage2 === 'ripe';
  if (!ripe1 && !ripe2) return;

  const flower = tile.flowerId ? state.profiles.flowers.find((fl) => fl.id === tile.flowerId) : null;
  const sust = computeFarmSustainability(f);
  const lerScale = tile.cropId && tile.intercropId ? 0.62 : 1.0;

  const calcSlotReward = (cId, health) => {
    const crop = state.profiles.crops.find((c) => c.id === cId);
    let pollBonus = 1.0;
    if (flower && crop.needs_pollination) pollBonus += flower.pollination_bonus_pct / 100;
    const kg = crop.base_yield_kg_per_ha * tile.areaHa * health * pollBonus * lerScale;
    const reward = Math.round(kg * crop.price_per_kg_usd * 0.28 * sust.mult);
    if (crop.soil_n_bonus) tile.som = Math.min(100, tile.som + crop.soil_n_bonus);
    return reward;
  };

  let totalReward = 0;
  if (ripe1) {
    totalReward += calcSlotReward(tile.cropId, tile.yieldHealth);
    tile.cropId = null; tile.gdd = 0; tile.stage = 'fallow'; tile.yieldHealth = 1.0;
  }
  if (ripe2) {
    totalReward += calcSlotReward(tile.intercropId, tile.yieldHealth2 || 1.0);
    tile.intercropId = null; tile.gdd2 = 0; tile.stage2 = 'empty'; tile.yieldHealth2 = 1.0;
  }
  // Promote secondary crop into primary slot if only Slot 1 harvested
  if (!tile.cropId && tile.intercropId) {
    tile.cropId = tile.intercropId;
    tile.gdd = tile.gdd2 || 0;
    tile.stage = tile.stage2 || 'sprouting';
    tile.yieldHealth = tile.yieldHealth2 || 1.0;
    tile.intercropId = null; tile.gdd2 = 0; tile.stage2 = 'empty'; tile.yieldHealth2 = 1.0;
  }

  f.coins += totalReward;
  f.harvestedCount++;
  f.alerts.unshift({
    type: 'harvest',
    text: state.lang === 'vi'
      ? `🎉 Thu hoạch Ô #${tile.tileNum}: +${totalReward} Xu (×${sust.mult} Bền vững)!`
      : `🎉 Harvested Plot #${tile.tileNum}: +${totalReward} Coins (×${sust.mult} Sustainability)!`,
  });
  state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `+${totalReward} 🪙`, '#facc15');
  renderFarmScreen();
}

function toggleBarnCooler() {
  const tile = state.farm.grid[state.selectedTileIdx];
  if (!tile.unlocked || !tile.livestockId) {
    alert(state.lang === 'vi' ? 'Ô này chưa có vật nuôi!' : 'No livestock on this tile!');
    return;
  }
  tile.hasBarnCooler = !tile.hasBarnCooler;
  state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, tile.hasBarnCooler ? '❄️ Barn ON' : '❄️ Barn OFF', '#7dd3fc');
  renderFarmScreen();
}

function performGroundTruthing() {
  const f = state.farm;
  const tile = f.grid[state.selectedTileIdx];
  if (!tile.unlocked) return;
  const unlockedCount = f.grid.filter((t) => t.unlocked).length;
  const cost = unlockedCount <= 3 ? 0 : 15;
  if (f.coins < cost) return;
  f.coins -= cost;
  tile.groundTruthDaysLeft = 4;
  tile.scanned = true;
  if (Math.abs(f.lastObs.gwettop * 100 - tile.moisture) >= 20) {
    f.trapsAvoided++;
  }
  f.alerts.unshift({
    type: 'groundtruth',
    text: state.lang === 'vi'
      ? `🔍 Đã Thăm đồng Ô #${tile.tileNum}: lộ NASADEM (${tile.elevationM}m/${tile.slopeDeg}°), ẩm rễ thật ${Math.round(tile.moisture)}% (±3% trong 4 ngày).`
      : `🔍 Ground-Truthed Plot #${tile.tileNum}: NASADEM (${tile.elevationM}m/${tile.slopeDeg}°), true root moisture ${Math.round(tile.moisture)}% (±3% for 4 days).`,
  });
  state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `🔍 ${Math.round(tile.moisture)}% (±3%)`, '#4ade80');
  renderFarmScreen();
  if (!document.getElementById('tablet-modal').classList.contains('hidden')) renderTabletContent();
}

function openUnlockTileModal(idx) {
  const f = state.farm;
  const L = state.lang;
  const tile = f.grid[idx];
  const sust = computeFarmSustainability(f);
  const unlockedCount = f.grid.filter((t) => t.unlocked).length;
  let reqSust = 0;
  if (unlockedCount >= 4 && unlockedCount < 9) reqSust = 1.1;
  else if (unlockedCount >= 9 && unlockedCount < 18) reqSust = 1.15;
  else if (unlockedCount >= 18) reqSust = 1.2;

  showModal(L === 'vi' ? `Mở khóa Ô #${tile.tileNum} (${tile.areaHa} ha)` : `Unlock Tile #${tile.tileNum} (${tile.areaHa} ha)`, `
    <div class="info-banner">
      <p>${L === 'vi' ? 'Giá mở khóa' : 'Unlock Cost'}: <strong>${tile.unlockCost} ${L === 'vi' ? 'Xu' : 'Coins'}</strong></p>
      <p>${L === 'vi' ? 'Yêu cầu Hệ số Bền vững' : 'Required Sustainability'}: <strong>${reqSust > 0 ? `${reqSust}×` : (L === 'vi' ? 'Không yêu cầu' : 'None')}</strong> (${L === 'vi' ? 'Hiện tại' : 'Current'}: ${sust.mult}×)</p>
      ${f.hasSatStation ? `<p>🛰️ NASADEM Scan: <strong>${tile.elevationM} m · ${tile.slopeDeg}°</strong></p>` : `<p class="muted">🌫️ ${L === 'vi' ? 'Địa hình bị sương che (xây Trạm Vệ tinh ở cấp 10+ ô để quét trước).' : 'Terrain hidden under Fog of War.'}</p>`}
    </div>
    <button id="confirm-unlock" class="btn-primary" type="button">${L === 'vi' ? 'Xác nhận Mở khóa' : 'Confirm Unlock'}</button>
  `);
  document.getElementById('confirm-unlock').onclick = () => {
    if (f.coins < tile.unlockCost) {
      alert(L === 'vi' ? 'Chưa đủ Xu!' : 'Not enough Coins!');
      return;
    }
    if (sust.mult < reqSust) {
      alert(L === 'vi' ? `Cần Hệ số Bền vững >= ${reqSust}×!` : `Need Sustainability >= ${reqSust}×!`);
      return;
    }
    f.coins -= tile.unlockCost;
    tile.unlocked = true;
    tile.scanned = true;
    document.getElementById('action-modal').classList.add('hidden');
    state.farmCanvas?.spawnPopupOnTile(idx, `🔓 +${tile.areaHa}ha`, '#facc15');
    renderFarmScreen();
  };
}

function openPlantModal() {
  const f = state.farm;
  const L = state.lang;
  const tile = f.grid[state.selectedTileIdx];
  if (!tile.unlocked) return;

  const cropHtml = state.profiles.crops.map((c) => {
    const winterBlocked = f.lastObs.t2m < c.gdd_base_c;
    const cost = f.antiSoftlockReady && c.id === 'soybean' ? 0 : Math.round(c.seed_cost_per_ha_usd * tile.areaHa * 0.85);
    return `
      <button type="button" class="choice-card plant-opt" data-kind="crop" data-id="${c.id}" data-cost="${cost}">
        <strong>${c.icon} ${c.name[L]}</strong> (${cost === 0 ? 'FREE COVER CROP' : `${cost} ${L === 'vi' ? 'Xu' : 'Coins'}`})<br/>
        <span class="muted">${winterBlocked ? (L === 'vi' ? '❄️ Quá lạnh để gieo hôm nay!' : '❄️ Too cold to sow today!') : c.notes[L]}</span>
      </button>
    `;
  }).join('');

  const flowerHtml = state.profiles.flowers.map((fl) => {
    const cost = f.antiSoftlockReady && fl.id === 'sunflower' ? 0 : fl.cost_coins;
    return `
      <button type="button" class="choice-card plant-opt" data-kind="flower" data-id="${fl.id}" data-cost="${cost}">
        <strong>${fl.icon} ${fl.name[L]}</strong> (${cost} ${L === 'vi' ? 'Xu' : 'Coins'})<br/>
        <span class="muted">${fl.notes[L]}</span>
      </button>
    `;
  }).join('');

  showModal(L === 'vi' ? `Gieo trồng trên Ô #${tile.tileNum}` : `Plant on Tile #${tile.tileNum}`, `
    <div class="small-label">${L === 'vi' ? 'Cây trồng chính:' : 'Main Crops:'}</div>
    <div class="choice-grid">${cropHtml}</div>
    <div class="small-label">${L === 'vi' ? 'Hoa sinh thái (Thụ phấn / Bảo vệ đất):' : 'Ecological Flowers:'}</div>
    <div class="choice-grid">${flowerHtml}</div>
  `);

  document.querySelectorAll('.plant-opt').forEach((btn) => {
    btn.onclick = () => {
      const cost = Number(btn.dataset.cost);
      if (f.coins < cost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
      if (btn.dataset.kind === 'crop') {
        const c = state.profiles.crops.find((x) => x.id === btn.dataset.id);
        if (f.lastObs.t2m < c.gdd_base_c) {
          alert(L === 'vi' ? `Nhiệt độ (${f.lastObs.t2m}°C) đang thấp hơn ngưỡng nảy mầm (${c.gdd_base_c}°C). Hãy Smart Skip tới vụ ấm!` : `Too cold (${f.lastObs.t2m}°C < ${c.gdd_base_c}°C base). Use Smart Skip to spring!`);
          return;
        }
        f.coins -= cost;
        tile.cropId = c.id;
        tile.gdd = 0;
        tile.stage = 'sprouting';
        tile.yieldHealth = 1.0;
        state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `+${c.icon}`, '#4ade80');
      } else {
        const fl = state.profiles.flowers.find((x) => x.id === btn.dataset.id);
        f.coins -= cost;
        tile.flowerId = fl.id;
        f.envScore = Math.min(100, f.envScore + fl.env_bonus);
        state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `+${fl.icon}`, '#fde047');
      }
      document.getElementById('action-modal').classList.add('hidden');
      renderFarmScreen();
    };
  });
}

function openLivestockModal() {
  const f = state.farm;
  const L = state.lang;
  const tile = f.grid[state.selectedTileIdx];
  if (!tile.unlocked) return;
  const html = state.profiles.livestock.map((lv) => `
    <button type="button" class="choice-card live-opt" data-id="${lv.id}" data-cost="${lv.cost_coins}">
      <strong>${lv.icon} ${lv.name[L]}</strong> (${lv.cost_coins} ${L === 'vi' ? 'Xu' : 'Coins'})<br/>
      <span class="muted">+${lv.daily_income_coins} Xu/day/ha · THI≤${lv.thi_comfort_max}</span>
    </button>
  `).join('');
  showModal(L === 'vi' ? `Thêm vật nuôi Ô #${tile.tileNum}` : `Add Livestock to Tile #${tile.tileNum}`, `<div class="choice-grid">${html}</div>`);
  document.querySelectorAll('.live-opt').forEach((btn) => {
    btn.onclick = () => {
      const cost = Number(btn.dataset.cost);
      if (f.coins < cost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
      f.coins -= cost;
      tile.livestockId = btn.dataset.id;
      const lv = state.profiles.livestock.find((x) => x.id === btn.dataset.id);
      document.getElementById('action-modal').classList.add('hidden');
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `+${lv ? lv.icon : '🐾'}`, '#fde047');
      renderFarmScreen();
    };
  });
}

function openFertilizeModal() {
  const f = state.farm;
  const L = state.lang;
  const tile = f.grid[state.selectedTileIdx];
  if (!tile.unlocked) return;
  const fc = simulatedForecast(f.dailyRows, f.dayIdx);
  const rainSoon = fc[1]?.rainMm || 0;

  showModal(L === 'vi' ? `Bón phân Ô #${tile.tileNum}` : `Fertilize Tile #${tile.tileNum}`, `
    ${rainSoon >= 40 ? `<div class="trap-banner">⚠️ ${L === 'vi' ? `Cảnh báo: Dự báo mô phỏng có mưa ~${rainSoon} mm trong 2 ngày tới — bón Đạm vô cơ sẽ bị rửa trôi theo sườn dốc (${tile.slopeDeg}°)!` : `Warning: Forecast shows ~${rainSoon} mm rain in 2 days — synthetic urea risks runoff down ${tile.slopeDeg}° slope!`}</div>` : ''}
    <div class="choice-grid" style="margin-top:8px">
      <button type="button" class="choice-card" id="fert-urea"><strong>🧪 ${L === 'vi' ? 'Phân Đạm (Urea) — 60 Xu' : 'Synthetic Urea — 60 Coins'}</strong><br/><span class="muted">${L === 'vi' ? 'Tăng năng suất nhanh, dễ rửa trôi khi mưa lớn.' : 'Fast yield boost; leaches if heavy rain hits.'}</span></button>
      <button type="button" class="choice-card" id="fert-organic"><strong>♻️ ${L === 'vi' ? 'Phân Hữu cơ chuồng trại — 0 Xu' : 'Farmyard Organic Manure — 0 Coins'}</strong><br/><span class="muted">${L === 'vi' ? 'Tăng Chất hữu cơ đất (+6 SOM), không gây ô nhiễm.' : 'Builds Soil Organic Matter (+6 SOM), zero runoff.'}</span></button>
    </div>
  `);
  document.getElementById('fert-urea').onclick = () => {
    if (f.coins < 60) return;
    f.coins -= 60;
    tile.ureaDaysSince.push({ amount: 50, daysAgo: 0 });
    tile.yieldHealth = Math.min(1.28, tile.yieldHealth + 0.08);
    document.getElementById('action-modal').classList.add('hidden');
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '+Yield 🧪', '#38bdf8');
    renderFarmScreen();
  };
  document.getElementById('fert-organic').onclick = () => {
    tile.som = Math.min(100, tile.som + 6);
    tile.yieldHealth = Math.min(1.25, tile.yieldHealth + 0.04);
    if (rainSoon >= 40) f.trapsAvoided++;
    document.getElementById('action-modal').classList.add('hidden');
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '+6 SOM ♻️', '#4ade80');
    renderFarmScreen();
  };
}

function openDefenseModal() {
  const f = state.farm;
  const L = state.lang;
  const tile = f.grid[state.selectedTileIdx];
  if (!tile.unlocked) return;
  const items = [
    { key: 'hasMulch', cost: 60, name: L === 'vi' ? '🌾 Phủ rơm giữ ẩm (60 Xu)' : '🌾 Mulching Cover (60 Coins)', desc: L === 'vi' ? 'Giảm 22% bốc hơi & chống xói mòn.' : 'Cuts evaporation 22% & stops erosion.' },
    { key: 'hasLevee', cost: 220, name: L === 'vi' ? '🛡️ Bờ bao sinh thái (220 Xu)' : '🛡️ Ecological Levee (220 Coins)', desc: L === 'vi' ? 'Giảm ngập úng & chặn 40% rửa trôi đạm.' : 'Cuts flood damage & 40% N runoff.' },
    { key: 'hasDrip', cost: 350, name: L === 'vi' ? '💧 Tưới nhỏ giọt tự động (350 Xu)' : '💧 Auto Precision Drip (350 Coins)', desc: L === 'vi' ? 'Tự động tưới tiết kiệm đúng ngưỡng.' : 'Auto-irrigates efficiently from tank.' },
    { key: 'satStation', cost: 1200, name: L === 'vi' ? '🛰️ Trạm Phân tích Vệ tinh (1.200 Xu)' : '🛰️ Satellite Analysis Station (1,200 Coins)', desc: L === 'vi' ? 'Quét NASADEM xuyên sương trước khi mua đất!' : 'Scan NASADEM through fog before buying!' },
  ];
  showModal(L === 'vi' ? `Xây Công trình Phòng thủ Ô #${tile.tileNum}` : `Build Defense on Tile #${tile.tileNum}`, `
    <div class="choice-grid">${items.map((it) => `
      <button type="button" class="choice-card def-opt" data-key="${it.key}" data-cost="${it.cost}">
        <strong>${it.name}</strong><br/><span class="muted">${it.desc}</span>
      </button>`).join('')}</div>
  `);
  document.querySelectorAll('.def-opt').forEach((b) => {
    b.onclick = () => {
      const cost = Number(b.dataset.cost);
      if (f.coins < cost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
      f.coins -= cost;
      if (b.dataset.key === 'satStation') {
        f.hasSatStation = true;
        f.grid.forEach((t) => { t.scanned = true; });
      } else {
        tile[b.dataset.key] = true;
      }
      document.getElementById('action-modal').classList.add('hidden');
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '🛡️ Built!', '#38bdf8');
      renderFarmScreen();
    };
  });
}

function openBarnControlModal() {
  const f = state.farm;
  const L = state.lang;
  if (!f) return;
  const obs = f.lastObs;
  const outside = Boolean(state.farmCanvas?.animalsOutside);
  f.barnUpgrades = f.barnUpgrades || { hasCooler: false, hasAutoFeeder: false, hasStormRoof: false };
  const upg = f.barnUpgrades;
  const liveMap = Object.fromEntries(state.profiles.livestock.map((lv) => [lv.id, lv]));
  const barns = f.barns || [];

  const heatPenalty = obs.thi >= 80 && !upg.hasCooler ? 18 : 0;
  const stormPenalty = obs.rainMm >= 35 && outside && !upg.hasStormRoof ? 14 : 0;
  const healthPct = Math.max(45, Math.min(100, 96 - heatPenalty - stormPenalty + (upg.hasAutoFeeder ? 4 : 0)));

  const barnUpgrades = [
    { key: 'hasCooler', cost: 150, built: upg.hasCooler, name: L === 'vi' ? '❄️ Làm mát chuồng & Quạt thông gió (150 Xu)' : '❄️ Barn Cooler & Ventilation Fans (150 Coins)', desc: L === 'vi' ? 'Giữ vật nuôi khỏe mạnh khi chỉ số nhiệt THI ≥ 80.' : 'Protects herd when heat index THI ≥ 80.' },
    { key: 'hasAutoFeeder', cost: 180, built: upg.hasAutoFeeder, name: L === 'vi' ? '🌾 Máng ăn tự động (180 Xu)' : '🌾 Automatic Feeder Trough (180 Coins)', desc: L === 'vi' ? 'Tăng sức khỏe đàn +4% và ổn định sản lượng hằng ngày.' : 'Boosts herd health +4% & stabilizes daily output.' },
    { key: 'hasStormRoof', cost: 220, built: upg.hasStormRoof, name: L === 'vi' ? '🛡️ Mái che cách nhiệt chống mưa bão (220 Xu)' : '🛡️ Insulated Storm-Proof Roof (220 Coins)', desc: L === 'vi' ? 'Chống rét đậm, mưa lớn và gió mạnh cho chuồng trại.' : 'Shields livestock from heavy storms & cold snaps.' },
  ];

  showModal(L === 'vi' ? '🏠 Quản lý Chuồng chăn nuôi' : '🏠 Livestock Barn Control', `
    <div class="dict-item" style="background:var(--surface-2)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span>❤️ <strong>${L === 'vi' ? 'Sức khỏe đàn:' : 'Herd Health:'}</strong> <strong class="${healthPct >= 80 ? 'ok-txt' : 'warn-txt'}">${healthPct}%</strong> · THI <strong>${obs.thi}</strong></span>
        <span>${L === 'vi' ? `Số chuồng: ${barns.length}/6` : `Barns: ${barns.length}/6`}</span>
      </div>
      <div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span>${outside ? (L === 'vi' ? '🌿 Trạng thái: <strong>Đang ở ngoài chuồng</strong> (bãi cỏ)' : '🌿 Status: <strong>Outside in Pasture</strong>') : (L === 'vi' ? '🏠 Trạng thái: <strong>Đang ở trong chuồng</strong> (an toàn)' : '🏠 Status: <strong>Inside Barn</strong> (sheltered)')}</span>
        <button type="button" class="btn-primary-sm" id="btn-toggle-barn-animals">
          ${outside ? (L === 'vi' ? '🏠 Đưa vật nuôi vào chuồng' : '🏠 Move Animals Inside') : (L === 'vi' ? '🐾 Thả vật nuôi ra bãi cỏ' : '🐾 Let Animals Out')}
        </button>
      </div>
    </div>
    ${barns.length ? `<div class="muted" style="font-size:0.78rem">${barns.map((b) => { const lv = liveMap[b.livestockId]; return `${lv ? lv.icon : '🐾'} ${lv ? lv.name[L] : b.livestockId}`; }).join(' · ')}</div>` : ''}
    <div class="small-label">${L === 'vi' ? '🏗️ Công trình nâng cấp riêng cho Chuồng trại:' : '🏗️ Barn-Specific Constructions:'}</div>
    <div class="choice-grid">
      ${barnUpgrades.map((it) => `
        <button type="button" class="choice-card barn-upg-opt" data-key="${it.key}" data-cost="${it.cost}" ${it.built ? 'disabled' : ''}>
          <strong>${it.name}</strong> ${it.built ? `<span class="suit-badge suit-best">${L === 'vi' ? '✅ Đã lắp' : '✅ Installed'}</span>` : ''}<br/>
          <span class="muted">${it.desc}</span>
        </button>
      `).join('')}
    </div>
  `);

  document.getElementById('btn-toggle-barn-animals').onclick = () => {
    state.farmCanvas?.setAnimalsOutside(!outside);
    openBarnControlModal();
  };
  document.querySelectorAll('.barn-upg-opt').forEach((b) => {
    b.onclick = () => {
      const key = b.dataset.key;
      const cost = Number(b.dataset.cost);
      if (upg[key]) return;
      if (f.coins < cost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
      f.coins -= cost;
      upg[key] = true;
      if (key === 'hasCooler') {
        (f.barns || []).forEach((br) => { br.hasCooler = true; });
      }
      state.farmCanvas?.spawnPopupAtWorld(10.2, 2.8, -2.0, '🏠 Upgraded!', '#0284c7');
      renderFarmScreen();
      openBarnControlModal();
    };
  });
}

function openDictionaryModal() {
  const L = state.lang;
  const terms = L === 'vi'
    ? [
        ['NASA POWER', 'Bộ dữ liệu khí tượng nông nghiệp toàn cầu (T2M, T2M_MAX, T2M_MIN, PRECTOTCORR, RH2M) theo ngày trên lưới 0.5° × 0.5° (~50 km).'],
        ['SMAP L3 / GWETTOP', 'Độ ẩm đất lớp mặt 0–5 cm và vùng rễ từ vệ tinh NASA SMAP. Dùng để quyết định tưới tiết kiệm hay giữ ẩm.'],
        ['NASADEM', 'Mô hình số độ cao (Elevation m) và độ dốc (Slope °) toàn cầu độ phân giải 30 m, quyết định nguy cơ rửa trôi phân bón & ngập úng.'],
        ['NOAA THI (Temperature-Humidity Index)', 'Chỉ số Nhiệt–Ẩm cho vật nuôi. Khi THI ≥ 80, gia súc gia cầm bị stress nhiệt, cần bật làm mát chuồng.'],
        ['GDD (Growing Degree Days)', 'Tổng tích ôn hữu hiệu tích lũy hằng ngày trên ngưỡng nhiệt cơ bản để cây chuyển qua các giai đoạn nảy mầm → trổ bông → chín.'],
        ['SOM (Soil Organic Matter)', 'Chất hữu cơ trong đất (%). Bón phân hữu cơ & trồng hoa bờ ruộng giúp tăng SOM, giữ nước và nâng Hệ số Bền vững.'],
        ['NDVI (Normalized Difference Vegetation Index)', 'Chỉ số khác biệt thực vật chuẩn hóa đo độ xanh & sinh khối tán lá từ ảnh vệ tinh MODIS/Landsat.'],
        ['GPM IMERG', 'Dữ liệu lượng mưa vệ tinh toàn cầu (mm/ngày) giúp cảnh báo sớm mưa lớn để tránh bón phân Urea trước bão.'],
      ]
    : [
        ['NASA POWER', 'Global agro-meteorology dataset (T2M, T2M_MAX, T2M_MIN, PRECTOTCORR, RH2M) at daily 0.5° × 0.5° (~50 km) resolution.'],
        ['SMAP L3 / GWETTOP', 'Top 0–5 cm and root-zone soil moisture from NASA SMAP, guiding precision irrigation timing.'],
        ['NASADEM', 'Global 30 m elevation and slope dataset controlling runoff and flood risk on your plots.'],
        ['NOAA THI', 'Temperature-Humidity Index for livestock. At THI ≥ 80, animals face heat stress and need barn cooling.'],
        ['GDD (Growing Degree Days)', 'Daily accumulated thermal units above base temperature driving crop growth stages.'],
        ['SOM (Soil Organic Matter)', 'Organic carbon fraction in soil. Organic manure & border flowers build SOM and water retention.'],
        ['NDVI', 'Normalized Difference Vegetation Index measuring canopy greenness and biomass from MODIS/Landsat.'],
        ['GPM IMERG', 'Global satellite precipitation estimates (mm/day) used to warn against Urea runoff before heavy rain.'],
      ];
  showModal(L === 'vi' ? '📖 Từ điển Thuật ngữ NASA & Nông nghiệp' : '📖 NASA & Agroecology Dictionary', `
    <div class="dict-list">
      ${terms.map(([k, v]) => `<div class="dict-item"><strong>${k}</strong><br/><span class="muted">${v}</span></div>`).join('')}
    </div>
  `);
}

function openSpeciesCard() {
  const L = state.lang;
  const tile = state.farm.grid[state.selectedTileIdx];
  const c = tile.cropId ? state.profiles.crops.find((x) => x.id === tile.cropId) : null;
  const fl = tile.flowerId ? state.profiles.flowers.find((x) => x.id === tile.flowerId) : null;
  showModal(L === 'vi' ? 'Thẻ Bách khoa Loài' : 'Species Encyclopedia Card', `
    ${c ? `<div class="dict-item"><strong>${c.icon} ${c.name[L]}</strong> (${c.source})<br/>GDD: ${c.gdd_maturity} (Base ${c.gdd_base_c}°C) · Root: ${c.root_depth_cm} cm<br/><span class="muted">${c.notes[L]}</span></div>` : ''}
    ${fl ? `<div class="dict-item"><strong>${fl.icon} ${fl.name[L]}</strong><br/><span class="muted">${fl.notes[L]}</span></div>` : ''}
  `);
}

function openTablet() {
  document.getElementById('tablet-modal').classList.remove('hidden');
  document.getElementById('lens-slider').value = String(state.isFreeCoord ? 1 : state.resLevel);
  document.querySelectorAll('#tablet-layers .layer-btn').forEach((x) => {
    x.classList.toggle('active', x.dataset.layer === state.activeLayer);
  });
  setTimeout(() => {
    initTabletMap();
    state.tabletMap?.invalidateSize();
    renderTabletContent();
  }, 50);
}

function renderTabletContent() {
  const f = state.farm;
  const L = state.lang;
  const obs = f.lastObs;
  const tile = f.grid[state.selectedTileIdx];
  const effRes = state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel);
  const resNames = { 50000: '50 km (NASA POWER)', 375: '375 m (VIIRS/MODIS)', 30: '30 m (HLS/Landsat)' };
  document.getElementById('lens-value').textContent = state.isFreeCoord ? '50 km (Free Mode Only)' : resNames[effRes];
  const unc = tile.groundTruthDaysLeft > 0 ? 3 : computeUncertaintyBand(tile.areaHa, effRes);

  document.getElementById('tablet-uncertainty').innerHTML = L === 'vi'
    ? `<strong>Dải bất định Ô #${tile.tileNum} (${tile.areaHa} ha): ±${unc}%</strong>${state.isFreeCoord ? '<br/><span class="muted">Ở Chế độ Tự do chỉ có lưới 50 km; hãy Thăm đồng!</span>' : ''}`
    : `<strong>Tile #${tile.tileNum} Uncertainty (${tile.areaHa} ha): ±${unc}%</strong>${state.isFreeCoord ? '<br/><span class="muted">Free Mode uses 50 km POWER only; use Ground-Truthing!</span>' : ''}`;

  document.getElementById('tablet-real-obs').innerHTML = L === 'vi'
    ? `<strong>1. DỮ LIỆU QUAN TRẮC THẬT (NASA)</strong><br/>• Mưa 24h (GPM/POWER): <strong>${obs.rainMm} mm</strong> (có độ trễ)<br/>• Ẩm lớp mặt 5 cm (SMAP GWETTOP): <strong>${Math.round(obs.gwettop * 100)}%</strong><br/>• Nhiệt 2m (T2M): <strong>${obs.t2m}°C</strong> · RH2M: <strong>${obs.rhPct}%</strong> · THI: <strong>${obs.thi}</strong>`
    : `<strong>1. REAL NASA OBSERVATIONS</strong><br/>• 24h Rain (GPM/POWER): <strong>${obs.rainMm} mm</strong> (w/ latency)<br/>• Top 5 cm Moisture (SMAP GWETTOP): <strong>${Math.round(obs.gwettop * 100)}%</strong><br/>• 2m Air Temp (T2M): <strong>${obs.t2m}°C</strong> · RH2M: <strong>${obs.rhPct}%</strong> · THI: <strong>${obs.thi}</strong>`;

  const fc = simulatedForecast(f.dailyRows, f.dayIdx);
  const legendBox = document.getElementById('tablet-color-legend');
  if (legendBox) {
    const legMap = {
      ndvi: {
        title: L === 'vi' ? '🌿 Chú thích màu NDVI (Độ xanh thực vật)' : '🌿 NDVI Color Legend (Vegetation)',
        grad: 'linear-gradient(90deg, #eab308, #84cc16, #16a34a)',
        labels: L === 'vi' ? ['Vàng: Cây thưa / khô (0.2)', 'Xanh nhạt: Trung bình (0.5)', 'Xanh đậm: Tán lá rất tốt (0.8+)'] : ['Yellow: Sparse (0.2)', 'Lime: Moderate (0.5)', 'Dark Green: Lush (0.8+)'],
      },
      gpm: {
        title: L === 'vi' ? '🌧️ Chú thích màu GPM (Lượng mưa 24h)' : '🌧️ GPM Rainfall Color Legend',
        grad: 'linear-gradient(90deg, #bae6fd, #0ea5e9, #1d4ed8)',
        labels: L === 'vi' ? ['Xanh nhạt: Ít mưa (<5 mm)', 'Xanh vừa: Mưa vừa (8–25 mm)', 'Xanh đậm: Mưa lớn (>25 mm)'] : ['Light Blue: Dry (<5 mm)', 'Sky: Moderate (8–25 mm)', 'Deep Blue: Heavy (>25 mm)'],
      },
      smap: {
        title: L === 'vi' ? '💧 Chú thích màu SMAP (Độ ẩm đất mặt 5 cm)' : '💧 SMAP 5cm Soil Moisture Legend',
        grad: 'linear-gradient(90deg, #d97706, #22c55e, #0284c7)',
        labels: L === 'vi' ? ['Cam/Nâu: Khô hạn (<38%)', 'Xanh lá: Độ ẩm lý tưởng (38–75%)', 'Xanh dương: Rất ẩm/Úng (>75%)'] : ['Amber: Dry (<38%)', 'Green: Optimal (38–75%)', 'Blue: Saturated (>75%)'],
      },
    };
    const lg = legMap[state.activeLayer] || legMap.ndvi;
    legendBox.innerHTML = `
      <strong>${lg.title}</strong>
      <div class="tablet-legend-bar" style="background:${lg.grad}"></div>
      <div class="tablet-legend-labels">${lg.labels.map((s) => `<span>${s}</span>`).join('')}</div>
    `;
  }

  document.getElementById('tablet-sim-forecast').innerHTML = L === 'vi'
    ? `<strong>2. DỰ BÁO & TRẠNG THÁI MÔ PHỎNG [GAME MODEL — KHÔNG PHẢI NASA]</strong><br/>• Dự báo mưa 2 ngày tới: <strong>~${fc[1].rainMm} mm</strong> (nhiễu ±${fc[1].errPct}%)<br/>• Ẩm tầng rễ Ô #${tile.tileNum} (mô phỏng): <strong>${tile.moisture}%</strong>`
    : `<strong>2. MODELED FORECAST & FIELD STATE [NOT NASA PRODUCT]</strong><br/>• Day +2 Rain Forecast: <strong>~${fc[1].rainMm} mm</strong> (±${fc[1].errPct}% noise)<br/>• Modeled Root Moisture (Tile #${tile.tileNum}): <strong>${tile.moisture}%</strong>`;

  let cue = L === 'vi' ? 'Chú ý: SMAP chỉ đo 5 cm lớp mặt và T2M đo ở độ cao 2 m.' : 'Note: SMAP senses top 5 cm only and T2M is measured at 2 m height.';
  if (fc[1].rainMm >= 45) cue = L === 'vi' ? '⚠️ Dự báo mưa lớn trong 2 ngày tới! Hoãn bón đạm vô cơ và kiểm tra Bờ bao sinh thái.' : '⚠️ Heavy rain forecast in 2 days! Delay synthetic urea and check Ecological Levees.';
  else if (obs.thi >= 80) cue = L === 'vi' ? `⚠️ THI=${obs.thi} (>=80)! Bật làm mát chuồng ngay để tránh giảm 30% sản lượng vật nuôi.` : `⚠️ THI=${obs.thi} (>=80)! Cool livestock barns now to avoid 30% output loss.`;
  document.getElementById('tablet-navigator-cue').innerHTML = `<strong>🤖 Navigator:</strong> ${cue}`;
}

function openReportScreen() {
  showScreen('report');
  const f = state.farm;
  const L = state.lang;
  const sust = computeFarmSustainability(f);
  const unlocked = f.grid.filter((t) => t.unlocked).length;
  const sustScore100 = Math.max(0, Math.min(100, Math.round((sust.mult / 1.5) * 100)));
  const yieldScore = Math.min(100, Math.round(58 + f.harvestedCount * 10 + (sust.mult - 1) * 40));
  const estYieldT = (4.2 + f.harvestedCount * 0.8 + (sust.mult - 1) * 3.1).toFixed(1).replace('.', L === 'vi' ? ',' : '.');
  const irrigMm = Math.round(280 + (100 - sust.waterScore) * 4.5);
  const nLeach = Math.max(0, Math.round((100 - sust.envScore) * 0.35));
  const rankBadge = sustScore100 >= 80
    ? (L === 'vi' ? 'Danh hiệu: Bậc thầy Nông sinh thái' : 'Title: Agroecology Master')
    : sustScore100 >= 65
      ? (L === 'vi' ? 'Danh hiệu: Nhà nông dữ liệu' : 'Title: Data-Driven Farmer')
      : (L === 'vi' ? 'Danh hiệu: Người gieo hạt bền vững' : 'Title: Sustainable Grower');

  document.getElementById('report-title').textContent = L === 'vi' ? 'Kết thúc mùa vụ' : 'Season Summary';
  document.getElementById('report-subtitle').textContent = L === 'vi'
    ? `${f.station.name.vi} · ${f.totalUnlockedHa} ha (${unlocked}/9 thửa) · ${f.harvestedCount} vụ đã thu · Số liệu tổng hợp từ mô phỏng`
    : `${f.station.name.en} · ${f.totalUnlockedHa} ha (${unlocked}/9 plots) · ${f.harvestedCount} harvests · Simulation summary`;
  const shareBtn = document.getElementById('btn-share-report');
  const nextBtn = document.getElementById('btn-next-season');
  if (shareBtn) shareBtn.textContent = L === 'vi' ? '🔗 Chia sẻ kết quả' : '🔗 Share Results';
  if (nextBtn) nextBtn.textContent = L === 'vi' ? 'Mùa vụ tiếp theo' : 'Next Season';

  const r = 54;
  const circ = 2 * Math.PI * r;
  const dashOff = circ * (1 - sustScore100 / 100);
  document.getElementById('report-sust-card').innerHTML = `
    <strong style="font-size:0.95rem">${L === 'vi' ? 'Điểm bền vững' : 'Sustainability Score'}</strong>
    <div class="sust-ring-wrap">
      <svg width="138" height="138" viewBox="0 0 138 138">
        <circle cx="69" cy="69" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="11" />
        <circle cx="69" cy="69" r="${r}" fill="none" stroke="#15803d" stroke-width="11" stroke-linecap="round"
          stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOff.toFixed(1)}" transform="rotate(-90 69 69)" />
      </svg>
      <div class="sust-ring-center">
        <span class="sust-ring-score">${sustScore100}</span>
        <span class="muted" style="font-size:0.75rem">/ 100</span>
      </div>
    </div>
    <div class="sust-badge-pill">${rankBadge}</div>
    <div class="sust-bars">
      <div>
        <div class="sust-bar-head"><span>${L === 'vi' ? 'Năng suất' : 'Yield'}</span><span>${yieldScore}</span></div>
        <div class="sust-bar-track"><div class="sust-bar-fill" style="width:${yieldScore}%;background:#15803d"></div></div>
      </div>
      <div>
        <div class="sust-bar-head"><span>${L === 'vi' ? 'Tiết kiệm nước' : 'Water Saving'}</span><span>${sust.waterScore}</span></div>
        <div class="sust-bar-track"><div class="sust-bar-fill" style="width:${sust.waterScore}%;background:#0284c7"></div></div>
      </div>
      <div>
        <div class="sust-bar-head"><span>${L === 'vi' ? 'Môi trường (đạm)' : 'Environment (N)'}</span><span>${sust.envScore}</span></div>
        <div class="sust-bar-track"><div class="sust-bar-fill" style="width:${sust.envScore}%;background:#a16207"></div></div>
      </div>
    </div>
  `;

  document.getElementById('report-kpis').innerHTML = `
    <div class="report-kpi-box">
      <div class="muted" style="font-size:0.75rem">${L === 'vi' ? 'Năng suất' : 'Crop Yield'}</div>
      <div class="report-kpi-val">${estYieldT} t/ha</div>
      <div class="ok-txt" style="font-size:0.72rem">${L === 'vi' ? `Hệ số ×${sust.mult}` : `Mult ×${sust.mult}`}</div>
    </div>
    <div class="report-kpi-box">
      <div class="muted" style="font-size:0.75rem">${L === 'vi' ? 'Nước tưới' : 'Irrigation'}</div>
      <div class="report-kpi-val">${irrigMm} mm</div>
      <div style="color:#0284c7;font-size:0.72rem">${L === 'vi' ? `Còn ${f.waterTankPct}% bình nước` : `${f.waterTankPct}% tank left`}</div>
    </div>
    <div class="report-kpi-box">
      <div class="muted" style="font-size:0.75rem">${L === 'vi' ? 'Đạm rửa trôi' : 'N Runoff'}</div>
      <div class="report-kpi-val">${nLeach} kg N/ha</div>
      <div style="color:#b45309;font-size:0.72rem">${L === 'vi' ? `Né ${f.trapsAvoided} bẫy dữ liệu` : `${f.trapsAvoided} traps avoided`}</div>
    </div>
    <div class="report-kpi-box">
      <div class="muted" style="font-size:0.75rem">${L === 'vi' ? 'Quỹ Xu' : 'Coins'}</div>
      <div class="report-kpi-val">${f.coins} ${L === 'vi' ? 'Xu' : 'Coins'}</div>
      <div class="muted" style="font-size:0.72rem">${L === 'vi' ? `${f.harvestedCount} vụ thu hoạch` : `${f.harvestedCount} harvests`}</div>
    </div>
  `;

  // Build real weekly simulated NDVI curve from player's actual farm history
  const hist = (f.weeklyNdviHistory && f.weeklyNdviHistory.length >= 2) ? f.weeklyNdviHistory : [0.24, 0.31, 0.42];
  const xStep = hist.length > 1 ? 520 / (hist.length - 1) : 520;
  const simPts = hist.map((v, i) => {
    const x = 24 + i * xStep;
    const y = 148 - Math.min(0.95, Math.max(0.1, v)) * 125;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const hlsPts = hist.map((_, i) => {
    const base = 0.24 + Math.sin((i / Math.max(1, hist.length - 1)) * Math.PI) * 0.48;
    const x = 24 + i * xStep;
    const y = 148 - base * 125;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  document.getElementById('report-ndvi-card').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
      <strong>${L === 'vi' ? 'Đối chiếu thực tế: NDVI mô phỏng và NDVI vệ tinh' : 'Reality Check: Modeled NDVI vs Regional HLS 30 m NDVI'}</strong>
      <div style="display:flex;gap:14px;font-size:0.75rem">
        <span><strong style="color:#15803d">━━</strong> ${L === 'vi' ? 'Ruộng của bạn' : 'Your Plots'}</span>
        <span><strong style="color:#b45309">╌╌</strong> ${L === 'vi' ? 'HLS 30 m thực tế của vùng' : 'Regional HLS 30 m'}</span>
      </div>
    </div>
    <svg viewBox="0 0 580 165" style="width:100%;height:155px;display:block">
      <rect x="352" y="8" width="112" height="142" fill="#fef3c7" rx="4" />
      <text x="360" y="22" font-size="10" font-weight="700" fill="#92400e">${L === 'vi' ? 'Cửa sổ rủi ro tuần 8–10' : 'Risk window wk 8–10'}</text>
      <line x1="20" y1="40" x2="565" y2="40" stroke="#e2e8f0" stroke-width="1" />
      <line x1="20" y1="80" x2="565" y2="80" stroke="#e2e8f0" stroke-width="1" />
      <line x1="20" y1="120" x2="565" y2="120" stroke="#e2e8f0" stroke-width="1" />
      <line x1="20" y1="150" x2="565" y2="150" stroke="#cbd5e1" stroke-width="1" />
      <polyline fill="none" stroke="#15803d" stroke-width="3" points="${simPts}" />
      <polyline fill="none" stroke="#b45309" stroke-width="2.2" stroke-dasharray="6,5" points="${hlsPts}" />
    </svg>
    <div class="muted" style="font-size:0.72rem;margin-top:4px">${L === 'vi' ? 'Trục ngang: tuần của mùa vụ · Trục dọc: NDVI trung bình của trang trại' : 'X-axis: season weeks · Y-axis: farm-wide mean NDVI'}</div>
  `;

  document.getElementById('report-insights').innerHTML = `
    <div class="insight-card insight-green">
      <strong>${L === 'vi' ? 'Quyết định tốt nhất' : 'Best Decision'}</strong><br/>
      ${L === 'vi'
        ? `Ưu tiên phân hữu cơ & chọn giống hợp địa hình ${f.station.name.vi}, giữ Hệ số Bền vững ×${sust.mult}.`
        : `Prioritizing organic manure and terrain-matched seeds kept Sustainability at ×${sust.mult}.`}
    </div>
    <div class="insight-card insight-blue">
      <strong>${L === 'vi' ? 'Dữ liệu đã giúp gì' : 'How Data Helped'}</strong><br/>
      ${L === 'vi'
        ? `Lớp ảnh HLS 30 m và SMAP 5 cm giúp phát hiện sớm chênh lệch độ ẩm rễ giữa các thửa đất.`
        : `HLS 30 m & SMAP 5 cm layers revealed root-zone moisture differences across plots early.`}
    </div>
    <div class="insight-card insight-amber">
      <strong>${L === 'vi' ? 'Lần sau hãy thử' : 'Try Next Time'}</strong><br/>
      ${L === 'vi'
        ? `Kết hợp Thăm đồng (±3%) trước khi bón Urea và xây Bờ bao sinh thái ở thửa dốc cao để giảm rửa trôi.`
        : `Pair Ground-Truthing (±3%) before Urea and build Ecological Levees on sloped plots.`}
    </div>
  `;

  document.getElementById('stress-title').textContent = L === 'vi' ? '⏳ Stress-Test 10 Năm Độc lập (2006–2015)' : '⏳ 10-Year Independent Stress-Test (2006–2015)';
  document.getElementById('btn-run-stress').textContent = L === 'vi' ? 'Chạy 2006–2015' : 'Run 2006–2015 Test';
  document.getElementById('btn-new-world').textContent = L === 'vi' ? '↺ Đổi vị trí' : '↺ Change Site';
  document.getElementById('stress-desc').textContent = L === 'vi'
    ? 'Kiểm chứng chiến thuật hiện tại trên 10 năm dữ liệu NASA POWER độc lập (2006–2015), tách biệt hoàn toàn với giai đoạn chơi chính 2016–2025:'
    : 'Tests your strategy across 10 independent historical NASA POWER years (2006–2015), completely separate from 2016–2025 play:';

  renderIndependentStressTest();
}

function renderIndependentStressTest() {
  const f = state.farm;
  const L = state.lang;
  const cropId = f.station.recommended_crops[0] || 'rice';
  const liveId = f.station.recommended_livestock[0] || 'duck';
  const crop = state.profiles.crops.find((c) => c.id === cropId);
  const livestock = state.profiles.livestock.find((l) => l.id === liveId);

  // Build 10 independent seasons from 2006..2015 using daily_2006_2025.json
  const seasons0615 = {};
  const mmdd = f.station.season_start_mmdd || '0501';
  for (let yr = 2006; yr <= 2015; yr++) {
    const startStr = `${yr}${mmdd}`;
    const slice = f.dailyRows.filter((r) => r[0] >= startStr).slice(0, 84);
    const weeks = [];
    for (let w = 0; w < 12; w++) {
      const ch = slice.slice(w * 7, (w + 1) * 7);
      if (!ch.length) break;
      weeks.push({
        week: w + 1,
        t2m_c: ch.reduce((s, r) => s + r[1], 0) / ch.length,
        rain_mm: ch.reduce((s, r) => s + r[4], 0),
        solar_mj_m2: 18,
        rh_pct: ch.reduce((s, r) => s + r[5], 0) / ch.length,
        gwetroot: ch.reduce((s, r) => s + r[7], 0) / ch.length,
      });
    }
    seasons0615[String(yr)] = weeks;
  }

  const centerTile = f.grid[Math.floor(f.grid.length / 2)];
  const config = {
    scaleMode: f.totalUnlockedHa >= 39 ? 'commercial' : 'smallholder',
    hasDrainage: centerTile.hasLevee,
    hasDrip: centerTile.hasDrip || f.irrigLevel === 3,
    hasMulch: centerTile.hasMulch,
    hasShelter: centerTile.hasBarnCooler,
  };
  const decs = Array.from({ length: 12 }, (_, i) => ({ irrigate: i === 5, drain: false, fertilizer: i % 4 === 0 ? 'organic' : 'none', coolLivestock: centerTile.hasBarnCooler }));
  const res = runStressTestJS(seasons0615, decs, crop, livestock, config);

  document.getElementById('stress-grid').innerHTML = res.results
    .map((r) => `<div class="stress-card"><div class="muted">${r.year}</div><div class="${r.ok ? 'ok-txt' : 'err-txt'}">$${Math.round(r.finalReward)}</div><div>×${r.sustMult}</div></div>`)
    .join('');
  document.getElementById('stress-summary').innerHTML = L === 'vi'
    ? `✅ <strong>Kết quả trên 10 năm độc lập (2006–2015): ${res.profitableYears}/${res.yearsTested} năm có lãi (${res.survivalPct}%).</strong>`
    : `✅ <strong>Independent 2006–2015 Resilience: ${res.profitableYears}/${res.yearsTested} profitable years (${res.survivalPct}%).</strong>`;
}

function showModal(title, html, opts = {}) {
  const card = document.querySelector('#action-modal .modal-card');
  if (card) card.classList.toggle('wide', Boolean(opts.wide));
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('action-modal').classList.remove('hidden');
}

function answerAiFarmerQuestion(query, allEntries, f, obs, sel, fc) {
  const L = state.lang;
  const q = query.trim().toLowerCase();
  const topCrops = allEntries.filter((e) => e.kind === 'crop').slice(0, 3);
  const topLive = allEntries.filter((e) => e.kind === 'live').slice(0, 2);
  const st = f.station;

  // Achievement / milestone guidance tailored to current plot & site
  if (q.includes('thành tựu') || q.includes('huy hiệu') || q.includes('achievement') || q.includes('milestone') || q.includes('điểm') || q.includes('score')) {
    const needCrop = !sel.cropId
      ? (L === 'vi' ? `gieo <strong>${topCrops[0].icon} ${topCrops[0].name} (${topCrops[0].score}%)</strong> lên Thửa #${sel.tileNum}` : `plant <strong>${topCrops[0].icon} ${topCrops[0].name}</strong> on Plot #${sel.tileNum}`)
      : (L === 'vi' ? `chăm Thửa #${sel.tileNum} tới chín để tăng số vụ thu hoạch` : `harvest Plot #${sel.tileNum} when ripe`);
    const needFlower = !sel.flowerId
      ? (L === 'vi' ? 'trồng thêm 🌸 Hoa sinh thái viền bờ (+điểm Môi trường)' : 'plant 🌸 Border Flowers (+Env score)')
      : (L === 'vi' ? 'giữ hoa viền bờ & bón phân hữu cơ để nâng SOM' : 'keep border flowers & organic manure for SOM');
    return L === 'vi'
      ? `🏅 <strong>Cách đạt Thành tựu tại ${st.name.vi} (Thửa #${sel.tileNum}, ${sel.areaHa} ha, dốc ${sel.slopeDeg}°):</strong><br/>1) Hãy ${needCrop}.<br/>2) ${needFlower}.<br/>3) Giữ độ ẩm rễ ≥ 40% (hiện ${Math.round(sel.moisture)}%) và xây chuồng <strong>${topLive[0].icon} ${topLive[0].name}</strong> để đạt Hệ số Bền vững ≥ 1.25× (hiện đã thu ${f.harvestedCount} vụ, mở ${f.totalUnlockedHa} ha).`
      : `🏅 <strong>How to earn Achievements at ${st.name.en} (Plot #${sel.tileNum}, ${sel.areaHa} ha, slope ${sel.slopeDeg}°):</strong><br/>1) ${needCrop}.<br/>2) ${needFlower}.<br/>3) Keep root moisture ≥ 40% (now ${Math.round(sel.moisture)}%) and build a <strong>${topLive[0].icon} ${topLive[0].name}</strong> barn to reach Sustainability ≥ 1.25×.`;
  }

  // Data-trap avoidance guidance tailored to current plot & climate risk
  if (q.includes('bẫy') || q.includes('cạm bẫy') || q.includes('trap') || q.includes('rủi ro') || q.includes('risk') || q.includes('lỗi')) {
    const slopeWarn = sel.slopeDeg >= 3
      ? (L === 'vi' ? `Thửa #${sel.tileNum} có độ dốc ${sel.slopeDeg}° — tuyệt đối không bón Urea khi sắp mưa lớn và nên xây 🛡️ Bờ bao sinh thái.` : `Plot #${sel.tileNum} has ${sel.slopeDeg}° slope — avoid Urea before rain and build 🛡️ Ecological Levees.`)
      : (L === 'vi' ? `Thửa #${sel.tileNum} địa hình thấp (${sel.elevationM}m) — rủi ro chính là ${st.primary_risk.vi}.` : `Plot #${sel.tileNum} is low-lying (${sel.elevationM}m) — main risk is ${st.primary_risk.en}.`);
    const smapTip = L === 'vi'
      ? `Đừng chỉ nhìn SMAP 5 cm (${Math.round(obs.gwettop * 100)}%) mà bỏ quên ẩm rễ (${Math.round(sel.moisture)}%) — hãy dùng 🔍 Thăm đồng (±3%) trước khi tưới!`
      : `Don't rely only on 5 cm SMAP (${Math.round(obs.gwettop * 100)}%) while ignoring root moisture (${Math.round(sel.moisture)}%) — use 🔍 Ground-Truthing (±3%)!`;
    return L === 'vi'
      ? `⚠️ <strong>Cách né Cạm bẫy Dữ liệu tại ${st.name.vi} (Thửa #${sel.tileNum}):</strong><br/>• ${slopeWarn}<br/>• ${smapTip}<br/>• Khi THI ≥ 80 (hiện ${obs.thi}), bật ❄️ Làm mát chuồng hoặc đưa vật nuôi vào chuồng.`
      : `⚠️ <strong>Avoiding Data Traps at ${st.name.en} (Plot #${sel.tileNum}):</strong><br/>• ${slopeWarn}<br/>• ${smapTip}<br/>• When THI ≥ 80 (now ${obs.thi}), turn on ❄️ Barn Cooling.`;
  }

  // Check if user asks about a specific plant or animal by name
  const matched = allEntries.find((e) => q.includes(e.name.toLowerCase()) || q.includes(e.id.toLowerCase()));
  if (matched) {
    return L === 'vi'
      ? `${matched.icon} <strong>${matched.name}</strong> đạt <strong>${matched.score}%</strong> độ hợp trên Thửa #${sel.tileNum} (${sel.elevationM}m, dốc ${sel.slopeDeg}°). ${matched.detail}. 🌍 ${matched.note}`
      : `${matched.icon} <strong>${matched.name}</strong> scores <strong>${matched.score}%</strong> on Plot #${sel.tileNum}. ${matched.detail}. 🌍 ${matched.note}`;
  }

  if (q.includes('trồng') || q.includes('cây') || q.includes('giống') || q.includes('crop') || q.includes('plant')) {
    return L === 'vi'
      ? `🌱 Với khí hậu ${f.station.name.vi} (T2M ${obs.t2m}°C, dốc ${sel.slopeDeg}°), giống hợp nhất là: ${topCrops.map((c) => `<strong>${c.icon} ${c.name} (${c.score}%)</strong>`).join(', ')}.`
      : `🌱 Best crops for ${f.station.name.en} (${obs.t2m}°C, slope ${sel.slopeDeg}°): ${topCrops.map((c) => `<strong>${c.icon} ${c.name} (${c.score}%)</strong>`).join(', ')}.`;
  }

  if (q.includes('nuôi') || q.includes('chuồng') || q.includes('vật') || q.includes('animal') || q.includes('barn')) {
    return L === 'vi'
      ? `🐾 Với THI=${obs.thi} hôm nay, bạn nên xây chuồng nuôi: ${topLive.map((l) => `<strong>${l.icon} ${l.name} (${l.score}%)</strong>`).join(', ')}. Nhớ ấn vào chuồng để thả vật nuôi ra bãi cỏ ăn!`
      : `🐾 At THI=${obs.thi}, recommended barns: ${topLive.map((l) => `<strong>${l.icon} ${l.name} (${l.score}%)</strong>`).join(', ')}. Click the barn to let them graze!`;
  }

  if (q.includes('nước') || q.includes('tưới') || q.includes('sông') || q.includes('water') || q.includes('smap')) {
    return L === 'vi'
      ? `💧 Bình nước hiện còn <strong>${f.waterTankPct}%</strong>; độ ẩm rễ Thửa #${sel.tileNum} là <strong>${Math.round(sel.moisture)}%</strong> (SMAP 5cm: ${Math.round(obs.gwettop * 100)}%). Nếu bình dưới 15%, hãy ấn vào dòng sông để lấy thêm nước!`
      : `💧 Tank is at <strong>${f.waterTankPct}%</strong>; Plot #${sel.tileNum} root moisture is <strong>${Math.round(sel.moisture)}%</strong> (SMAP 5cm: ${Math.round(obs.gwettop * 100)}%). Click the river when low!`;
  }

  if (q.includes('mưa') || q.includes('bão') || q.includes('thiên tai') || q.includes('nóng') || q.includes('thi') || q.includes('rain') || q.includes('heat')) {
    return L === 'vi'
      ? `🛰️ Hôm nay: ${obs.t2m}°C, mưa ${obs.rainMm}mm, THI=${obs.thi}. Dự báo 2 ngày tới mưa ~${fc[1]?.rainMm ?? 0}mm (±${fc[1]?.errPct ?? 18}%). Khi mưa ≥40mm: hoãn Urea & xây bờ bao; khi THI ≥80: bật làm mát chuồng!`
      : `🛰️ Today: ${obs.t2m}°C, rain ${obs.rainMm}mm, THI=${obs.thi}. 2d forecast ~${fc[1]?.rainMm ?? 0}mm. Hold Urea before heavy rain and cool barns if THI ≥80!`;
  }

  return L === 'vi'
    ? `👨‍🌾 Tại ${f.station.name.vi} (${obs.t2m}°C, SMAP ${Math.round(obs.gwettop * 100)}%, THI ${obs.thi}), bạn nên ưu tiên <strong>${topCrops[0].icon} ${topCrops[0].name} (${topCrops[0].score}%)</strong> và <strong>${topLive[0].icon} ${topLive[0].name}</strong>. Bạn có thể hỏi tôi về cây trồng, vật nuôi, tưới nước hoặc thiên tai!`
    : `👨‍🌾 At ${f.station.name.en} (${obs.t2m}°C, SMAP ${Math.round(obs.gwettop * 100)}%), top picks are <strong>${topCrops[0].icon} ${topCrops[0].name} (${topCrops[0].score}%)</strong> and <strong>${topLive[0].icon} ${topLive[0].name}</strong>. Ask me about crops, animals, water, or disasters!`;
}

function openAiFarmerModal() {
  const f = state.farm;
  const L = state.lang;
  if (!f) return;
  if (state.currentDisasterKey) {
    state.disasterAckKey = state.currentDisasterKey;
    const bubbleEl = document.getElementById('ai-hello-bubble');
    if (bubbleEl) {
      bubbleEl.textContent = L === 'vi' ? 'Xin chào! 👋' : 'Hello! 👋';
      bubbleEl.classList.remove('alert-active');
    }
  }
  const obs = f.lastObs;
  const sel = f.grid[state.selectedTileIdx];
  const fc = simulatedForecast(f.dailyRows, f.dayIdx);
  const clim = f.station.climatology;

  const warnings = [];
  if (fc[1] && fc[1].rainMm >= 40) {
    warnings.push(L === 'vi'
      ? `⚠️ <strong>Cảnh báo mưa lớn (~${fc[1].rainMm} mm trong 2 ngày):</strong> Không bón phân Urea để tránh rửa trôi; hãy xây Bờ bao sinh thái.`
      : `⚠️ <strong>Heavy rain alert (~${fc[1].rainMm} mm in 2d):</strong> Hold Urea to stop leaching; build Ecological Levees.`);
  }
  if (obs.thi >= 80) {
    warnings.push(L === 'vi'
      ? `🔥 <strong>Cảnh báo sốc nhiệt vật nuôi (THI = ${obs.thi}):</strong> Mở mục Vật nuôi và bật làm mát chuồng ngay.`
      : `🔥 <strong>Livestock Heat Stress (THI = ${obs.thi}):</strong> Turn on Barn Cooling now.`);
  }
  if (f.waterTankPct < 20) {
    warnings.push(L === 'vi'
      ? `💧 <strong>Bình nước thấp (${f.waterTankPct}%):</strong> Nhấn vào dòng sông 3D để lấy thêm nước.`
      : `💧 <strong>Water tank low (${f.waterTankPct}%):</strong> Click the 3D river to refill.`);
  }
  if (!warnings.length) {
    warnings.push(L === 'vi'
      ? '✅ Thời tiết hôm nay ổn định. Kết hợp SMAP (lớp mặt 5 cm) với Thăm đồng (±3%) để tưới đúng lúc.'
      : '✅ Weather stable today. Pair SMAP (top 5 cm) with Ground-Truthing (±3%) for accurate irrigation.');
  }

  const cropsList = state.profiles.crops.map((c) => {
    const suit = evaluateTerrainCropSuitability(clim, sel.elevationM, sel.slopeDeg, c, sel.areaHa);
    return { kind: 'crop', id: c.id, icon: c.icon, name: c.name[L], score: suit.score, note: c.notes[L], detail: `GDD ${c.gdd_maturity} · Rễ ${c.root_depth_cm} cm · Nhiệt tối ưu ${c.temp_opt_c[0]}–${c.temp_opt_c[1]}°C` };
  }).sort((a, b) => b.score - a.score);

  const liveList = state.profiles.livestock.map((lv) => {
    const okHeat = obs.t2m <= 28 || lv.thi_comfort_max >= 78;
    const score = okHeat ? 85 : 58;
    return { kind: 'live', id: lv.id, icon: lv.icon, name: lv.name[L], score, note: lv.notes ? lv.notes[L] : '', detail: `THI thoải mái ≤ ${lv.thi_comfort_max} · Thu nhập +${lv.daily_income_coins} Xu/ngày` };
  });

  const allEntries = [...cropsList, ...liveList];

  showModal(L === 'vi' ? '👨‍🌾 Trợ lý Nông dân AI · Từ điển & Chatbot' : '👨‍🌾 AI Farmer Chatbot & Encyclopedia', `
    <div class="dict-item" style="background:#f0fdf4;border-color:#86efac;color:#0f172a">
      <strong>🛰️ ${L === 'vi' ? 'Thông số NASA & Phòng chống thiên tai:' : 'NASA Metrics & Disaster Prevention:'}</strong><br/>
      • T2M: <strong>${obs.t2m}°C</strong> · ${L === 'vi' ? 'Mưa 24h' : '24h Rain'}: <strong>${obs.rainMm} mm</strong> · SMAP 5cm: <strong>${Math.round(obs.gwettop * 100)}%</strong> · THI: <strong>${obs.thi}</strong><br/>
      <div style="margin-top:4px">${warnings.join('<br/>')}</div>
    </div>
    <div class="small-label">${L === 'vi' ? '📚 Đề xuất & Từ điển Thực vật / Vật nuôi:' : '📚 Recommended Plants & Animals Encyclopedia:'}</div>
    <div class="cozy-btn-row ai-dict-chips">
      ${allEntries.map((item, idx) => `
        <button type="button" class="cozy-mini-btn ai-dict-btn" data-didx="${idx}" style="flex:0 1 auto">
          ${item.icon} ${item.name} (${item.score}%)
        </button>
      `).join('')}
    </div>
    <div id="ai-dict-detail" class="dict-item" style="margin-top:6px">
      <strong>${allEntries[0].icon} ${allEntries[0].name}</strong> — <span class="suit-badge suit-best">${allEntries[0].score}% ${L === 'vi' ? 'hợp mảnh đất hiện tại' : 'fit here'}</span><br/>
      <div class="muted" style="margin-top:2px">${allEntries[0].detail}</div>
      <div style="margin-top:3px">🌍 <strong>${L === 'vi' ? 'Vùng đề xuất & Lý do:' : 'Recommended Regions & Why:'}</strong> ${allEntries[0].note}</div>
    </div>
    <div class="ai-chat-box">
      <div class="small-label" style="margin:0">${L === 'vi' ? '💬 Hỏi Nông dân AI (dựa trên dữ liệu giống & NASA hiện tại):' : '💬 Ask AI Farmer (uses live NASA & catalog data):'}</div>
      <div id="ai-chat-messages" class="ai-chat-messages">
        <div class="ai-msg-bot">👋 ${L === 'vi' ? 'Chào bạn! Hãy hỏi tôi về giống cây phù hợp, vật nuôi, thành tựu, cách né cạm bẫy hoặc phòng thiên tai nhé.' : 'Hello! Ask me about best crops, livestock, achievements, data traps, or disaster prevention.'}</div>
      </div>
      <form id="ai-chat-form" class="ai-chat-form">
        <input id="ai-chat-input" class="ai-chat-input" type="text" placeholder="${L === 'vi' ? 'VD: Làm sao đạt thành tựu? Cách né cạm bẫy?...' : 'e.g. How to earn achievements? Avoid data traps?'}" autocomplete="off" />
        <button type="submit" class="btn-primary-sm">${L === 'vi' ? 'Hỏi' : 'Ask'}</button>
      </form>
    </div>
  `, { wide: true });

  if (state.autoAnimate) {
    const chatBox = document.getElementById('ai-chat-messages');
    if (chatBox) state.autoAnimate(chatBox);
  }

  document.querySelectorAll('.ai-dict-btn').forEach((b) => {
    b.onclick = () => {
      const it = allEntries[Number(b.dataset.didx)];
      const badgeCls = it.score >= 70 ? 'suit-best' : it.score >= 50 ? 'suit-good' : 'suit-poor';
      document.getElementById('ai-dict-detail').innerHTML = `
        <strong>${it.icon} ${it.name}</strong> — <span class="suit-badge ${badgeCls}">${it.score}% ${L === 'vi' ? 'hợp mảnh đất hiện tại' : 'fit here'}</span><br/>
        <div class="muted" style="margin-top:2px">${it.detail}</div>
        <div style="margin-top:3px">🌍 <strong>${L === 'vi' ? 'Vùng đề xuất & Lý do:' : 'Recommended Regions & Why:'}</strong> ${it.note}</div>
      `;
    };
  });

  document.getElementById('ai-chat-form').onsubmit = (e) => {
    e.preventDefault();
    const inp = document.getElementById('ai-chat-input');
    const q = inp.value.trim();
    if (!q) return;
    const msgs = document.getElementById('ai-chat-messages');
    const uDiv = document.createElement('div');
    uDiv.className = 'ai-msg-user';
    uDiv.textContent = q;
    msgs.appendChild(uDiv);

    const bDiv = document.createElement('div');
    bDiv.className = 'ai-msg-bot';
    bDiv.innerHTML = answerAiFarmerQuestion(q, allEntries, f, obs, sel, fc);
    msgs.appendChild(bDiv);
    inp.value = '';
    msgs.scrollTop = msgs.scrollHeight;
    bDiv.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
}

function openDataLimitsModal() {
  const L = state.lang;
  showModal(L === 'vi' ? '🛰️ Nguồn dữ liệu & Giới hạn Mô hình' : '🛰️ Data Sources & Model Limits', `
    <div class="dict-item"><strong>${L === 'vi' ? 'Dữ liệu thật (NASA):' : 'Real Observations (NASA):'}</strong> POWER (2006–2025), GIBS, GPM, SMAP L3, Global ESI/MOD16, NASADEM.</div>
    <div class="dict-item"><strong>${L === 'vi' ? 'Mô phỏng của game:' : 'Game Simulations:'}</strong> ${L === 'vi' ? 'Dự báo 1–5 ngày (±10%–±40% nhiễu), GDD, SOM, và vi mô 1 ha đồng bằng phẳng. Không thay thế khuyến cáo thực địa.' : 'Noisy 1–5d forecasts (±10%–±40%), GDD, SOM, and flat-delta micro-slope parameterization. Educational use only.'}</div>
  `);
}

init();
