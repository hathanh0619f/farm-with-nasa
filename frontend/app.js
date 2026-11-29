import { COUNTRY_LANGUAGES, resolveHomeTranslation } from './languages.js?v=20261130f';
import { IsometricFarmCanvas } from './farm-canvas.js?v=20261130f';
import {
  classifyClimateGroup,
  computeFarmSustainability,
  computeTHI,
  computeUncertaintyBand,
  createInitialGrid,
  evaluateSuitability,
  findClimateTwin,
  isAdjacentToUnlocked,
  resolutionMetersForLevel,
  runStressTestJS,
  simulatedForecast,
  stepOneDay,
} from './sim-core.js?v=20261130f';

const savedLang = typeof localStorage !== 'undefined' ? localStorage.getItem('farm_with_nasa_lang') : null;

const state = {
  langCode: savedLang || 'en',
  lang: savedLang === 'vi' ? 'vi' : 'en',
  regions: [],
  dailyStations: {},
  profiles: null,
  selectedStation: null,
  isFreeCoord: false,
  startYear: '2018',
  farm: null,
  farmCanvas: null,
  selectedTileIdx: 12, // Center tile (row 2, col 2)
  resLevel: 3, // Default 30m HLS lens
  activeLayer: 'ndvi',
  viewOverlay: 'ndvi', // Canvas heatmap overlay
  lastFertAction: 'none',
  setupMap: null,
  tabletMap: null,
  gibsLayer: null,
  pixelCircle: null,
  manualTheme: null,
};

const GIBS_DATE = '2024-08-15';
const GIBS_LAYERS = {
  ndvi: 'MODIS_Terra_CorrectedReflectance_TrueColor',
  gpm: 'IMERG_Precipitation_Rate',
  smap: 'SMAP_L4_Analyzed_Root_Zone_Soil_Moisture',
};

function applyTheme() {
  const isCozyGame = document.body?.classList.contains('game-body');
  const h = new Date().getHours();
  const autoTheme = isCozyGame ? 'day' : (h >= 6 && h < 18 ? 'day' : 'night');
  const theme = state.manualTheme || autoTheme;
  document.documentElement.setAttribute('data-theme', theme);
  document.getElementById('theme-icon').textContent = theme === 'day' ? '☀️' : '🌙';
}

async function init() {
  applyTheme();
  const starsEl = document.getElementById('game-stars');
  for (let i = 0; i < 45; i++) {
    const s = document.createElement('span');
    s.className = 'star';
    s.style.cssText = `left:${((i * 73 + 17) % 98) + 1}%;top:${((i * 41 + 11) % 72) + 2}%;width:${(i % 3) + 1.5}px;height:${(i % 3) + 1.5}px;animation-delay:${((i * 0.37) % 4).toFixed(2)}s`;
    starsEl.appendChild(s);
  }

  const [regRes, profRes, dailyRes] = await Promise.all([
    fetch('./data/regions.json?v=20261130f', { cache: 'no-store' }).then((r) => r.json()),
    fetch('./data/profiles.json?v=20261130f', { cache: 'no-store' }).then((r) => r.json()),
    fetch('./data/daily_2006_2025.json?v=20261130f', { cache: 'no-store' }).then((r) => r.json()),
  ]);
  state.regions = regRes.regions;
  state.profiles = profRes;
  state.dailyStations = dailyRes.stations;
  state.selectedStation = state.regions[0];

  populateStartYears();
  initSetupMap();
  bindEvents();
  renderSetup();
  startFarmGame({ preSeed: true });
}

function populateStartYears() {
  const sel = document.getElementById('start-year-select');
  sel.innerHTML = '';
  for (let y = 2016; y <= 2022; y++) {
    const opt = document.createElement('option');
    opt.value = String(y);
    opt.textContent = `${y}-01-01${y === 2018 ? ' (Official Leaderboard)' : ''}`;
    if (y === 2018) opt.selected = true;
    sel.appendChild(opt);
  }
}

function initSetupMap() {
  if (typeof L === 'undefined') return;
  state.setupMap = L.map('setup-map').setView([state.selectedStation.lat, state.selectedStation.lon], 2);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OSM' }).addTo(state.setupMap);
  state.regions.forEach((r) => {
    L.marker([r.lat, r.lon])
      .addTo(state.setupMap)
      .bindPopup(`${r.climate_group_name.en}: ${r.name.en}`)
      .on('click', () => {
        state.selectedStation = r;
        state.isFreeCoord = false;
        renderSetup();
      });
  });
  state.setupMap.on('click', (e) => loadCustomCoordinate(e.latlng.lat, e.latlng.lng));
}

function initTabletMap() {
  if (typeof L === 'undefined') return;
  if (!state.tabletMap) {
    state.tabletMap = L.map('tablet-map').setView([state.selectedStation.lat, state.selectedStation.lon], 8);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OSM' }).addTo(state.tabletMap);
  }
  updateTabletMapLayer();
}

function updateTabletMapLayer() {
  if (!state.tabletMap || typeof L === 'undefined') return;
  if (state.gibsLayer) state.tabletMap.removeLayer(state.gibsLayer);
  if (state.pixelCircle) state.tabletMap.removeLayer(state.pixelCircle);

  const layerName = GIBS_LAYERS[state.activeLayer];
  const ext = state.activeLayer === 'ndvi' ? 'jpg' : 'png';
  const maxZ = state.activeLayer === 'ndvi' ? 9 : 6;
  const gibsUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layerName}/default/${GIBS_DATE}/GoogleMapsCompatible_Level${maxZ}/{z}/{y}/{x}.${ext}`;
  state.gibsLayer = L.tileLayer(gibsUrl, { opacity: 0.65, maxNativeZoom: maxZ }).addTo(state.tabletMap);

  const effectiveRes = state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel);
  state.pixelCircle = L.circle([state.selectedStation.lat, state.selectedStation.lon], {
    radius: effectiveRes / 2,
    color: '#38bdf8',
    fillOpacity: 0.14,
  }).addTo(state.tabletMap);
  state.tabletMap.setView([state.selectedStation.lat, state.selectedStation.lon], effectiveRes >= 50000 ? 8 : effectiveRes >= 375 ? 11 : 13);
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
  document.getElementById('theme-toggle-btn').onclick = () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'night';
    state.manualTheme = cur === 'day' ? 'night' : 'day';
    applyTheme();
  };
  const langBtn = document.getElementById('home-lang-btn');
  const langDropdown = document.getElementById('lang-dropdown');
  const langSearch = document.getElementById('lang-search');
  const langList = document.getElementById('lang-list');

  function updateLangLabel(expanded) {
    const { entry } = resolveHomeTranslation(state.langCode);
    document.getElementById('current-lang-label').textContent = expanded ? `${entry.flag} ${entry.label}` : entry.code.toUpperCase();
  }

  function renderLangOptions(filter = '') {
    const q = filter.trim().toLowerCase();
    const filtered = COUNTRY_LANGUAGES.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.country.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q)
    );
    langList.innerHTML = '';
    filtered.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `lang-option ${item.code === state.langCode ? 'active' : ''}`;
      btn.setAttribute('role', 'option');
      btn.innerHTML = `<span>${item.flag} <strong>${item.label}</strong></span><span class="muted">${item.country}</span>`;
      btn.onclick = () => {
        state.langCode = item.code;
        state.lang = item.code === 'vi' ? 'vi' : 'en';
        localStorage.setItem('farm_with_nasa_lang', state.langCode);
        langDropdown.classList.add('hidden');
        langBtn.setAttribute('aria-expanded', 'false');
        updateLangLabel(false);
        renderSetup();
        if (state.farm) renderFarmScreen();
      };
      langList.appendChild(btn);
    });
  }

  langBtn.onclick = (e) => {
    e.stopPropagation();
    const isHidden = langDropdown.classList.contains('hidden');
    if (isHidden) {
      langDropdown.classList.remove('hidden');
      langBtn.setAttribute('aria-expanded', 'true');
      updateLangLabel(true);
      langSearch.value = '';
      renderLangOptions('');
      setTimeout(() => langSearch.focus(), 20);
    } else {
      langDropdown.classList.add('hidden');
      langBtn.setAttribute('aria-expanded', 'false');
      updateLangLabel(false);
    }
  };
  langDropdown.onclick = (e) => e.stopPropagation();
  langSearch.oninput = (e) => renderLangOptions(e.target.value);
  document.addEventListener('click', () => {
    langDropdown.classList.add('hidden');
    langBtn.setAttribute('aria-expanded', 'false');
    updateLangLabel(false);
  });
  updateLangLabel(false);
  document.getElementById('btn-geolocate').onclick = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => loadCustomCoordinate(pos.coords.latitude, pos.coords.longitude));
  };
  document.getElementById('start-year-select').onchange = (e) => { state.startYear = e.target.value; };
  document.getElementById('btn-start-game').onclick = startFarmGame;
  document.getElementById('btn-next-day').onclick = () => advanceDays(1);
  document.getElementById('btn-smart-skip').onclick = smartSkipDays;
  document.getElementById('btn-open-tablet').onclick = openTablet;
  const tabletModalEl = document.getElementById('tablet-modal');
  const actionModalEl = document.getElementById('action-modal');
  document.getElementById('btn-close-tablet').onclick = () => tabletModalEl.classList.add('hidden');
  document.getElementById('btn-close-modal').onclick = () => actionModalEl.classList.add('hidden');
  tabletModalEl.onclick = (e) => { if (e.target === tabletModalEl) tabletModalEl.classList.add('hidden'); };
  actionModalEl.onclick = (e) => { if (e.target === actionModalEl) actionModalEl.classList.add('hidden'); };
  document.getElementById('btn-open-report').onclick = openReportScreen;
  document.getElementById('btn-back-farm').onclick = () => showScreen('farm');
  const backSetupBtn = document.getElementById('btn-back-setup');
  if (backSetupBtn) backSetupBtn.onclick = () => showScreen('setup');
  document.getElementById('btn-new-world').onclick = () => showScreen('setup');
  document.getElementById('btn-run-stress').onclick = renderIndependentStressTest;
  document.getElementById('btn-dict').onclick = openDictionaryModal;
  document.getElementById('btn-limits').onclick = openDataLimitsModal;
  document.getElementById('btn-tablet-groundtruth').onclick = performGroundTruthing;

  document.querySelectorAll('#overlay-tabs .cozy-pill-opt').forEach((b) => {
    b.onclick = () => {
      state.viewOverlay = b.dataset.overlay;
      if (b.dataset.overlay !== 'thermal') state.activeLayer = b.dataset.overlay;
      if (state.farm) renderFarmScreen();
    };
  });
  document.querySelectorAll('#res-switch .cozy-res-btn').forEach((b) => {
    b.onclick = () => {
      state.resLevel = state.isFreeCoord ? 1 : Number(b.dataset.res);
      if (state.farm) renderFarmScreen();
    };
  });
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
        advanceDays(1);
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

  document.getElementById('btn-home-link').textContent = L === 'vi' ? '← Trang chủ' : '← Home';
  document.getElementById('btn-dict').textContent = L === 'vi' ? '📖 Từ điển' : '📖 Dictionary';
  document.getElementById('btn-limits').textContent = L === 'vi' ? '🛰️ Giới hạn Dữ liệu' : '🛰️ Data Limits';
  document.getElementById('setup-map-title').textContent = L === 'vi' ? 'Chọn 1 trong 5 Trạm Học viện Khí hậu hoặc Điểm bất kỳ' : 'Select a 5-Climate Academy Site or Any World Coordinate';
  document.getElementById('btn-geolocate').textContent = L === 'vi' ? '📍 GPS của tôi' : '📍 My GPS';
  document.getElementById('passport-title').textContent = L === 'vi' ? 'Hộ chiếu Khí hậu (NASA POWER)' : 'Climate Passport (NASA POWER)';
  document.getElementById('lbl-monthly-rain').textContent = L === 'vi' ? 'Lượng mưa TB theo tháng (mm/ngày)' : 'Mean Monthly Rainfall (mm/day)';
  document.getElementById('lbl-start-year').textContent = L === 'vi' ? 'Năm bắt đầu (2016–2022):' : 'Start Year (2016–2022):';
  document.getElementById('btn-start-game').textContent = L === 'vi'
    ? '🌱 Khởi nghiệp trên Ô tâm #1 (1 ha · 500 Xu) →'
    : '🌱 Start on Center Tile #1 (1 ha · 500 Coins) →';

  const sGrid = document.getElementById('station-buttons');
  sGrid.innerHTML = '';
  state.regions.forEach((r) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `station-btn ${!state.isFreeCoord && state.selectedStation.id === r.id ? 'active' : ''}`;
    btn.innerHTML = `<strong>${r.climate_group_name[L]}</strong><br/><span class="muted">${r.name[L]}</span>`;
    btn.onclick = () => {
      state.selectedStation = r;
      state.isFreeCoord = false;
      if (state.setupMap) state.setupMap.setView([r.lat, r.lon], 4);
      renderSetup();
    };
    sGrid.appendChild(btn);
  });

  document.getElementById('climate-group-badge').textContent = grp[L];
  document.getElementById('climate-group-banner').innerHTML = grp.group === 0
    ? `<strong class="err-txt">${grp[L]}</strong> — ${L === 'vi' ? 'Tọa độ quá lạnh (<10°C) hoặc cực hạn (<150 mm). Hãy chọn vùng đất canh tác được!' : 'Too cold (<10°C) or hyper-arid (<150 mm). Please pick an arable site!'}`
    : `<strong>${st.name[L]} (${st.lat}°, ${st.lon}°)</strong><br/><span class="muted">${st.summary[L]}</span>`;

  document.getElementById('passport-kpis').innerHTML = `
    <div class="kpi-card"><span class="muted">T_min / T_max</span><div class="kpi-val">${clim.t2m_min_month}° / ${clim.t2m_max_month}°C</div></div>
    <div class="kpi-card"><span class="muted">${L === 'vi' ? 'Mưa năm' : 'Annual Rain'}</span><div class="kpi-val">${clim.rain_annual_mm} mm</div></div>
    <div class="kpi-card"><span class="muted">NASADEM</span><div class="kpi-val">${st.elevation_m} m / ${st.slope_deg}°</div></div>
    <div class="kpi-card"><span class="muted">${L === 'vi' ? 'Rủi ro chính' : 'Primary Risk'}</span><div class="kpi-val warn-txt">${st.primary_risk[L]}</div></div>
  `;

  const maxR = Math.max(...clim.rain_monthly_mm_day, 1);
  document.getElementById('monthly-rain-bars').innerHTML = clim.rain_monthly_mm_day
    .map((r, i) => `<div class="bar" style="height:${Math.max(8, (r / maxR) * 100)}%" title="M${i + 1}: ${r} mm/d"></div>`)
    .join('');

  const twin = findClimateTwin(clim, state.regions, state.isFreeCoord ? null : st.id);
  document.getElementById('climate-twin-box').innerHTML = twin
    ? `🌍 <strong>${L === 'vi' ? 'Cặp song sinh khí hậu' : 'Climate Twin'}:</strong> ${twin.region.name[L]} (${Math.round(twin.similarity * 100)}%)`
    : '';

  const recCrops = st.recommended_crops.map((id) => state.profiles.crops.find((c) => c.id === id)).filter(Boolean);
  const recLive = st.recommended_livestock.map((id) => state.profiles.livestock.find((l) => l.id === id)).filter(Boolean);
  document.getElementById('setup-rec-box').innerHTML = L === 'vi'
    ? `<strong>Đề xuất FAO EcoCrop:</strong> ${recCrops.map((c) => `${c.icon} ${c.name.vi}`).join(', ')} • ${recLive.map((l) => `${l.icon} ${l.name.vi}`).join(', ')}`
    : `<strong>FAO EcoCrop Recommendations:</strong> ${recCrops.map((c) => `${c.icon} ${c.name.en}`).join(', ')} • ${recLive.map((l) => `${l.icon} ${l.name.en}`).join(', ')}`;
}

function startFarmGame({ preSeed = false } = {}) {
  const dailyRows = state.dailyStations[state.selectedStation.id];
  const startPrefix = `${state.startYear}0101`;
  let startIdx = dailyRows.findIndex((r) => r[0] >= startPrefix);
  if (startIdx < 0) startIdx = 0;

  const firstRow = dailyRows[startIdx];
  const grid = createInitialGrid(state.selectedStation);
  if (preSeed && state.profiles?.crops?.length) {
    const starterCropId = state.selectedStation.recommended_crops?.[0] || 'rice';
    const centerTile = grid[12];
    centerTile.cropId = starterCropId;
    centerTile.stage = 'sprouting';
    centerTile.gdd = 210;
  }

  state.farm = {
    station: state.selectedStation,
    dailyRows,
    dayIdx: startIdx,
    dateStr: firstRow[0],
    coins: 500,
    waterTankPct: 75,
    irrigLevel: 1, // 1=Manual, 2=Canal, 3=Precision Drip
    hasSatStation: false,
    waterScore: 100,
    envScore: 100,
    totalUnlockedHa: 1,
    harvestedCount: 0,
    trapsAvoided: 0,
    antiSoftlockReady: false,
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
          ? 'Chào mừng tới Ô #1 (1 ha)! Hãy chọn lớp vệ tinh bên trái hoặc chăm sóc ô bên phải.'
          : 'Welcome to Plot #1 (1 ha)! Switch satellite lenses on the left or manage your farm on the right.',
      },
    ],
  };
  state.selectedTileIdx = 12; // Center Tile #1
  state.lastFertAction = 'none';
  showScreen('farm');
  if (!state.farmCanvas) {
    state.farmCanvas = new IsometricFarmCanvas(document.getElementById('farm-canvas'), {
      onSelectTile: (idx) => {
        state.selectedTileIdx = idx;
        const tile = state.farm.grid[idx];
        const adj = isAdjacentToUnlocked(state.farm.grid, idx);
        if (!tile.unlocked && adj) {
          openUnlockTileModal(idx);
        } else {
          renderFarmScreen();
        }
      },
      onHoverTile: handleCanvasHover,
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
  renderFarmScreen();
}

function smartSkipDays() {
  let steps = 0;
  while (steps < 30 && state.farm.dayIdx < state.farm.dailyRows.length - 6) {
    const dayTuple = state.farm.dailyRows[state.farm.dayIdx];
    const nextTuple = state.farm.dailyRows[state.farm.dayIdx + 1];
    state.farm = stepOneDay(state.farm, dayTuple, nextTuple, state.profiles, state.farm.dailyRows, state.farm.dayIdx);
    steps++;
    if (state.farm.alerts.length > 0) break;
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

function renderLeftSatPanel(f, L, obs, sel, unc, cropsMap, fc) {
  document.getElementById('left-panel-title').textContent = L === 'vi' ? '🛰️ Dữ liệu Vệ tinh' : '🛰️ Satellite Data';
  document.getElementById('btn-open-tablet').textContent = L === 'vi' ? '🗺️ Bản đồ' : '🗺️ Map';

  const layerLabels = L === 'vi'
    ? { ndvi: 'NDVI', smap: 'Độ ẩm đất', gpm: 'Mưa 7 ngày', thermal: 'Nhiệt / THI' }
    : { ndvi: 'NDVI', smap: 'Soil Moisture', gpm: '7d Rain', thermal: 'Temp / THI' };
  document.querySelectorAll('#overlay-tabs .cozy-pill-opt').forEach((b) => {
    b.classList.toggle('active', b.dataset.overlay === state.viewOverlay);
    b.textContent = layerLabels[b.dataset.overlay] || b.textContent;
  });

  const effRes = state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel);
  document.querySelectorAll('#res-switch .cozy-res-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.res) === (effRes === 30 ? 3 : 1));
  });

  const legends = {
    ndvi: {
      grad: 'linear-gradient(90deg, #eab308, #84cc16, #16a34a)',
      l: L === 'vi' ? '0.2 cây yếu' : '0.2 weak',
      r: L === 'vi' ? '0.8 rất xanh' : '0.8 lush',
      src: effRes === 30 ? 'HLS (Landsat/Sentinel)' : 'NASA POWER 50 km',
      metric: L === 'vi' ? 'Độ xanh tán lá' : 'Canopy greenness',
    },
    smap: {
      grad: 'linear-gradient(90deg, #d97706, #22c55e, #0284c7)',
      l: L === 'vi' ? 'Khô (<35%)' : 'Dry (<35%)',
      r: L === 'vi' ? 'Ẩm bão hòa (>80%)' : 'Wet (>80%)',
      src: 'SMAP L3 (Top 5 cm)',
      metric: `${Math.round(obs.gwettop * 100)}% (5 cm)`,
    },
    gpm: {
      grad: 'linear-gradient(90deg, #e0f2fe, #38bdf8, #1d4ed8)',
      l: L === 'vi' ? '0 mm nắng' : '0 mm dry',
      r: L === 'vi' ? '>40 mm mưa to' : '>40 mm heavy',
      src: 'GPM IMERG / POWER',
      metric: `${obs.rainMm} mm / 24h`,
    },
    thermal: {
      grad: 'linear-gradient(90deg, #4ade80, #fbbf24, #fb7185)',
      l: L === 'vi' ? 'Mát (<72 THI)' : 'Cool (<72)',
      r: L === 'vi' ? 'Stress nhiệt ≥80' : 'Heat ≥80 THI',
      src: 'NASA T2M + NOAA THI',
      metric: `${obs.t2m}°C · THI ${obs.thi}`,
    },
  };
  const lg = legends[state.viewOverlay] || legends.ndvi;
  document.getElementById('sat-legend').innerHTML = `
    <div style="font-weight:700">${lg.metric}</div>
    <div class="cozy-legend-bar" style="background:${lg.grad}"></div>
    <div class="cozy-legend-labels"><span>${lg.l}</span><span>${lg.r}</span></div>
  `;

  document.getElementById('sat-specs').innerHTML = `
    <div class="cozy-spec-row"><span>${L === 'vi' ? 'Nguồn' : 'Source'}</span><strong>${lg.src}</strong></div>
    <div class="cozy-spec-row"><span>${L === 'vi' ? 'Độ phân giải' : 'Resolution'}</span><strong>${effRes === 30 ? '30 m' : '50 km'} (±${unc}%)</strong></div>
    <div class="cozy-spec-row"><span>${L === 'vi' ? 'Đo hôm nay' : 'Today Obs'}</span><strong>${obs.t2m}°C · ${obs.rainMm} mm</strong></div>
    <div class="cozy-spec-row"><span>${L === 'vi' ? 'Dự báo 2 ngày*' : '2d Forecast*'}</span><strong>~${fc[1].rainMm} mm (±${fc[1].errPct}%)</strong></div>
  `;

  let tip = L === 'vi'
    ? 'SMAP chỉ đo 5 cm lớp mặt đất. Bấm Thăm đồng để kiểm tra tầng rễ thật (±3%).'
    : 'SMAP senses only top 5 cm soil. Use Ground-Truth to measure true root moisture (±3%).';
  if (fc[1].rainMm >= 40) {
    tip = L === 'vi'
      ? `Cảnh báo: Dự báo mưa ~${fc[1].rainMm} mm trong 2 ngày tới — tránh bón đạm Urea dễ bị rửa trôi!`
      : `Alert: Forecast ~${fc[1].rainMm} mm rain in 2d — avoid synthetic Urea to prevent runoff!`;
  } else if (obs.thi >= 80) {
    tip = L === 'vi'
      ? `Nắng nóng THI=${obs.thi}! Hãy bật làm mát chuồng để bảo vệ vật nuôi.`
      : `Heat stress THI=${obs.thi}! Turn on Barn Cooling to protect livestock yield.`;
  }
  document.getElementById('sat-tip-box').innerHTML = `💡 ${tip}`;

  const adjSel = !sel.unlocked && isAdjacentToUnlocked(f.grid, state.selectedTileIdx);
  const tileWord = L === 'vi' ? 'Ô' : 'Plot';
  const swatchColor = !sel.unlocked ? '#9fd37f' : sel.cropId ? (sel.yieldHealth < 0.78 ? '#eab308' : '#22c55e') : '#9e764e';
  document.getElementById('tile-inspector').innerHTML = !sel.unlocked
    ? `
      <span class="cozy-swatch" style="background:${swatchColor}"></span>
      <div style="flex:1">
        <strong>${tileWord} #${sel.tileNum} (${sel.areaHa} ha)</strong><br/>
        ${adjSel ? `<button type="button" class="btn-primary-sm" id="btn-unlock-inline" style="margin-top:4px;font-size:0.72rem">🔓 ${L === 'vi' ? 'Mở ô' : 'Unlock'} (${sel.unlockCost} ${L === 'vi' ? 'Xu' : 'Coins'})</button>` : `<span class="muted">${L === 'vi' ? 'Mở ô liền kề trước' : 'Unlock neighbor first'}</span>`}
      </div>
    `
    : `
      <span class="cozy-swatch" style="background:${swatchColor}"></span>
      <div style="flex:1">
        <strong>${tileWord} #${sel.tileNum} (${sel.areaHa} ha)</strong> · ${sel.elevationM}m (${sel.slopeDeg}°)<br/>
        <span>${sel.cropId ? `${cropsMap[sel.cropId].icon} ${cropsMap[sel.cropId].name[L]}` : (L === 'vi' ? 'Đất cày sẵn sàng' : 'Tilled soil ready')} · 💧 ${Math.round(sel.moisture)}%</span>
      </div>
      ${sel.cropId || sel.flowerId ? `<button type="button" class="cozy-chip-btn" id="btn-species-info" title="Species">📖</button>` : ''}
    `;
  const spBtn = document.getElementById('btn-species-info');
  if (spBtn) spBtn.onclick = openSpeciesCard;
  const unlBtn = document.getElementById('btn-unlock-inline');
  if (unlBtn) unlBtn.onclick = () => openUnlockTileModal(state.selectedTileIdx);
}

function renderRightDecPanel(f, L, obs, sel, cropsMap, flowersMap, liveMap, fc) {
  document.getElementById('right-panel-title').textContent = L === 'vi'
    ? `🌾 Chăm sóc Ô #${sel.tileNum}`
    : `🌾 Plot #${sel.tileNum} Care`;
  document.getElementById('btn-back-setup').textContent = L === 'vi' ? '🌍 Đổi vùng' : '🌍 Sites';

  const harvWrap = document.getElementById('harvest-cta-wrap');
  harvWrap.innerHTML = sel.unlocked && sel.stage === 'ripe'
    ? `<button type="button" class="cozy-harvest-btn" id="btn-harvest-cta">${L === 'vi' ? '🌾 THU HOẠCH NGAY!' : '🌾 HARVEST NOW!'}</button>`
    : '';
  const harvBtn = document.getElementById('btn-harvest-cta');
  if (harvBtn) harvBtn.onclick = harvestSelectedTile;

  const irrigNames = L === 'vi' ? ['Thủ công', 'Mương dẫn', 'Nhỏ giọt'] : ['Manual', 'Canal', 'Drip'];
  const upgCost = f.irrigLevel === 1 ? 180 : 350;
  document.getElementById('crop-water-box').innerHTML = `
    <div class="cozy-sec-head">
      <span>💧 ${L === 'vi' ? 'Giống & Tưới tiêu' : 'Crop & Irrigation'}</span>
      <span class="muted">${irrigNames[f.irrigLevel - 1]} · ${f.waterTankPct}%</span>
    </div>
    <div class="cozy-btn-row">
      <button type="button" class="cozy-mini-btn" id="btn-act-plant">${L === 'vi' ? '🌱 Gieo / Hoa' : '🌱 Plant / Flower'}</button>
      <button type="button" class="cozy-mini-btn" id="btn-act-irrigate">${L === 'vi' ? '💧 Tưới ô' : '💧 Irrigate'}</button>
    </div>
    <div class="cozy-btn-row">
      <button type="button" class="cozy-mini-btn" id="btn-pump-water">${L === 'vi' ? '🚰 Bơm bể (-30)' : '🚰 Pump (-30)'}</button>
      ${f.irrigLevel < 3 ? `<button type="button" class="cozy-mini-btn" id="btn-upg-irrig">⬆️ Lv.${f.irrigLevel + 1} (-${upgCost})</button>` : ''}
    </div>
  `;
  document.getElementById('btn-act-plant').onclick = openPlantModal;
  document.getElementById('btn-act-irrigate').onclick = irrigateSelectedTile;
  document.getElementById('btn-pump-water').onclick = () => {
    if (f.coins < 30) return;
    f.coins -= 30;
    f.waterTankPct = Math.min(100, f.waterTankPct + 35);
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '+35% 💧', '#0284c7');
    renderFarmScreen();
  };
  const upgBtn = document.getElementById('btn-upg-irrig');
  if (upgBtn) {
    upgBtn.onclick = () => {
      if (f.coins < upgCost) return;
      f.coins -= upgCost;
      f.irrigLevel++;
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `💧 Lv.${f.irrigLevel}`, '#0284c7');
      renderFarmScreen();
    };
  }

  const rainRisk = fc[1]?.rainMm >= 40 ? (L === 'vi' ? 'Rửa trôi: cao' : 'Runoff: high') : (L === 'vi' ? 'Rửa trôi: vừa' : 'Runoff: low');
  document.getElementById('fert-seg-box').innerHTML = `
    <div class="cozy-sec-head">
      <span>🧪 ${L === 'vi' ? 'Bón phân' : 'Fertilizer'}</span>
      <span class="pill-cream" style="padding:2px 7px;border-radius:8px;font-size:0.68rem">${rainRisk}</span>
    </div>
    <div class="cozy-seg-group">
      <button type="button" class="cozy-seg-btn ${state.lastFertAction === 'none' ? 'active-green' : ''}" id="seg-fert-none">${L === 'vi' ? 'Giữ nguyên' : 'Skip'}</button>
      <button type="button" class="cozy-seg-btn ${state.lastFertAction === 'organic' ? 'active-green' : ''}" id="seg-fert-org">${L === 'vi' ? '♻️ Hữu cơ (0)' : '♻️ Organic (0)'}</button>
      <button type="button" class="cozy-seg-btn ${state.lastFertAction === 'urea' ? 'active-earth' : ''}" id="seg-fert-urea">${L === 'vi' ? '🧪 Urea (-60)' : '🧪 Urea (-60)'}</button>
    </div>
  `;
  document.getElementById('seg-fert-none').onclick = () => { state.lastFertAction = 'none'; renderFarmScreen(); };
  document.getElementById('seg-fert-org').onclick = () => {
    if (!sel.unlocked) return;
    sel.som = Math.min(100, sel.som + 6);
    sel.yieldHealth = Math.min(1.25, sel.yieldHealth + 0.04);
    if ((fc[1]?.rainMm || 0) >= 40) f.trapsAvoided++;
    state.lastFertAction = 'organic';
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '+6 SOM ♻️', '#15803d');
    renderFarmScreen();
  };
  document.getElementById('seg-fert-urea').onclick = () => {
    if (!sel.unlocked || f.coins < 60) return;
    f.coins -= 60;
    sel.ureaDaysSince.push({ amount: 50, daysAgo: 0 });
    sel.yieldHealth = Math.min(1.28, sel.yieldHealth + 0.08);
    state.lastFertAction = 'urea';
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, '+Yield 🧪', '#92400e');
    renderFarmScreen();
  };

  const liveLabel = sel.livestockId ? `${liveMap[sel.livestockId].icon} ${liveMap[sel.livestockId].name[L]}` : (L === 'vi' ? '🐾 Thêm vật nuôi' : '🐾 Add Livestock');
  document.getElementById('livestock-defense-box').innerHTML = `
    <div class="cozy-sec-head">
      <span>🐾 ${L === 'vi' ? 'Chăn nuôi & Bảo vệ' : 'Livestock & Defense'}</span>
    </div>
    <div class="cozy-btn-row">
      <button type="button" class="cozy-mini-btn" id="btn-act-live">${liveLabel}</button>
      <button type="button" class="cozy-mini-btn ${sel.hasBarnCooler ? 'active' : ''}" id="btn-act-cool">${sel.hasBarnCooler ? '❄️ ON' : (L === 'vi' ? '❄️ Chuồng mát' : '❄️ Cool Barn')}</button>
    </div>
    <div class="cozy-btn-row">
      <button type="button" class="cozy-mini-btn" id="btn-act-def">${L === 'vi' ? '🛡️ Phòng thủ' : '🛡️ Defend'}</button>
      <button type="button" class="cozy-mini-btn" id="btn-act-gt">${L === 'vi' ? '🔍 Thăm đồng ±3%' : '🔍 Ground-Truth'}</button>
    </div>
    <div class="cozy-thi-pill ${obs.thi >= 80 && !sel.hasBarnCooler ? 'thi-warn' : 'thi-ok'}">
      ${obs.thi >= 80 && !sel.hasBarnCooler
        ? (L === 'vi' ? `🔥 THI ${obs.thi} · stress nhiệt (${obs.t2m}°C, ẩm ${obs.rhPct}%)` : `🔥 THI ${obs.thi} · heat stress (${obs.t2m}°C, RH ${obs.rhPct}%)`)
        : (L === 'vi' ? `✅ THI ${obs.thi} · Thời tiết dễ chịu (${obs.t2m}°C)` : `✅ THI ${obs.thi} · Comfort range (${obs.t2m}°C)`)}
    </div>
  `;
  document.getElementById('btn-act-live').onclick = openLivestockModal;
  document.getElementById('btn-act-cool').onclick = toggleBarnCooler;
  document.getElementById('btn-act-def').onclick = openDefenseModal;
  document.getElementById('btn-act-gt').onclick = performGroundTruthing;

  document.getElementById('farm-alerts').innerHTML = f.alerts.length
    ? f.alerts.slice(0, 2).map((a) => `<div>• ${a.text}</div>`).join('')
    : `<div>🛰️ ${L === 'vi' ? 'Đồng ruộng bình yên.' : 'All fields stable.'}</div>`;

  document.getElementById('btn-next-day').textContent = L === 'vi' ? '▶ +1 Ngày' : '▶ +1 Day';
  document.getElementById('btn-smart-skip').textContent = L === 'vi' ? '⏩ Tua nhanh >>' : '⏩ Smart Skip >>';
  document.getElementById('btn-open-report').textContent = L === 'vi' ? '📊 Báo cáo & Stress-Test 10 năm' : '📊 Milestone & 10-Yr Test';
  document.getElementById('tablet-dot').classList.toggle('hidden', f.alerts.length === 0 && obs.thi < 72);
}

function renderBottomStageBar(L, sel, cropsMap) {
  const bar = document.getElementById('bottom-stage-bar');
  const crop = sel.cropId ? cropsMap[sel.cropId] : null;
  const steps = L === 'vi'
    ? [
        { k: 'fallow', lbl: 'Chuẩn bị' },
        { k: 'sprouting', lbl: 'Gieo sạ' },
        { k: 'vegetative', lbl: 'Sinh trưởng' },
        { k: 'flowering', lbl: 'Trổ bông' },
        { k: 'ripe', lbl: 'Thu hoạch' },
      ]
    : [
        { k: 'fallow', lbl: 'Ready' },
        { k: 'sprouting', lbl: 'Sprouting' },
        { k: 'vegetative', lbl: 'Vegetative' },
        { k: 'flowering', lbl: 'Flowering' },
        { k: 'ripe', lbl: 'Harvest' },
      ];
  const curIdx = Math.max(0, steps.findIndex((s) => s.k === sel.stage));
  const stageName = steps[curIdx]?.lbl || steps[0].lbl;
  const gddStr = crop ? `${Math.round(sel.gdd)}/${crop.gdd_maturity} GDD` : (L === 'vi' ? 'Chọn cây trồng' : 'Ready to plant');

  bar.innerHTML = `
    <div class="stage-bar-meta">
      <span class="muted">${L === 'vi' ? 'GIAI ĐOẠN Ô' : 'PLOT STAGE'} #${sel.tileNum}</span>
      <strong>${stageName}</strong>
      <span class="muted">${gddStr}</span>
    </div>
    <div class="stage-steps">
      ${steps.map((st, idx) => `
        <div class="stage-step ${idx < curIdx ? 'done' : idx === curIdx ? 'current' : ''}">
          <div class="stage-pip"></div>
          <span>${st.lbl}</span>
        </div>
      `).join('')}
    </div>
  `;
}

function renderFarmScreen() {
  const L = state.lang;
  const f = state.farm;
  const obs = f.lastObs;
  const sust = computeFarmSustainability(f);
  const unlockedCount = f.grid.filter((t) => t.unlocked).length;
  const weatherIcon = obs.rainMm >= 20 ? '⛈️' : obs.rainMm > 1 ? '🌦️' : '☀️';
  const formattedDate = `${obs.dateStr.slice(0, 4)}-${obs.dateStr.slice(4, 6)}-${obs.dateStr.slice(6, 8)}`;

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
        <div class="muted" style="font-size:0.72rem">📅 ${formattedDate} · ${weatherIcon} ${obs.t2m}°C</div>
      </div>
    </div>
    <div class="cozy-hud-chips">
      <span class="cozy-stat-pill pill-cream">🪙 ${f.coins} ${L === 'vi' ? 'Xu' : 'Coins'}</span>
      <span class="cozy-stat-pill pill-sky">💧 ${f.waterTankPct}%</span>
      <span class="cozy-stat-pill pill-slate">🗺️ ${unlockedCount}/25 (${f.totalUnlockedHa} ha)</span>
      <span class="cozy-stat-pill pill-mint">🍃 ${L === 'vi' ? 'Bền vững' : 'Sust.'} ×${sust.mult}</span>
    </div>
  `;

  const cropsMap = Object.fromEntries(state.profiles.crops.map((c) => [c.id, c]));
  const flowersMap = Object.fromEntries(state.profiles.flowers.map((fl) => [fl.id, fl]));
  const liveMap = Object.fromEntries(state.profiles.livestock.map((lv) => [lv.id, lv]));
  const sel = f.grid[state.selectedTileIdx];
  const unc = sel.groundTruthDaysLeft > 0 ? 3 : computeUncertaintyBand(sel.areaHa, state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel));
  const fc = simulatedForecast(f.dailyRows, f.dayIdx);

  renderLeftSatPanel(f, L, obs, sel, unc, cropsMap, fc);
  renderRightDecPanel(f, L, obs, sel, cropsMap, flowersMap, liveMap, fc);
  renderBottomStageBar(L, sel, cropsMap);
}

function irrigateSelectedTile() {
  const f = state.farm;
  const tile = f.grid[state.selectedTileIdx];
  if (!tile.unlocked) return;
  if (f.waterTankPct < 10) {
    alert(state.lang === 'vi' ? 'Bể chứa hết nước! Hãy bơm nước hoặc đợi mưa.' : 'Water tank low! Pump water or wait for rain.');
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

function harvestSelectedTile() {
  const f = state.farm;
  const tile = f.grid[state.selectedTileIdx];
  if (!tile.unlocked || !tile.cropId || tile.stage !== 'ripe') return;
  const crop = state.profiles.crops.find((c) => c.id === tile.cropId);
  const flower = tile.flowerId ? state.profiles.flowers.find((fl) => fl.id === tile.flowerId) : null;
  const sust = computeFarmSustainability(f);

  let pollBonus = 1.0;
  if (flower && crop.needs_pollination) pollBonus += flower.pollination_bonus_pct / 100;
  const kg = crop.base_yield_kg_per_ha * tile.areaHa * tile.yieldHealth * pollBonus;
  const gross = kg * crop.price_per_kg_usd * 0.28; // Balanced Coin scale
  const reward = Math.round(gross * sust.mult);

  f.coins += reward;
  f.harvestedCount++;
  tile.cropId = null;
  tile.gdd = 0;
  tile.stage = 'fallow';
  tile.yieldHealth = 1.0;
  if (crop.soil_n_bonus) tile.som = Math.min(100, tile.som + crop.soil_n_bonus);

  f.alerts.unshift({
    type: 'harvest',
    text: state.lang === 'vi'
      ? `🎉 Thu hoạch Ô #${tile.tileNum}: +${reward} Xu (×${sust.mult} Bền vững)!`
      : `🎉 Harvested Tile #${tile.tileNum}: +${reward} Coins (×${sust.mult} Sustainability)!`,
  });
  state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `+${reward} 🪙`, '#facc15');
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
  f.alerts.unshift({
    type: 'groundtruth',
    text: state.lang === 'vi'
      ? `🔍 Đã Thăm đồng Ô #${tile.tileNum}: ẩm rễ thật ${tile.moisture}% (giảm sai số còn ±3% trong 4 ngày).`
      : `🔍 Ground-Truthed Tile #${tile.tileNum}: true root moisture ${tile.moisture}% (±3% for 4 days).`,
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

  document.getElementById('report-title').textContent = L === 'vi' ? 'Báo cáo Thành tích & Bền vững' : 'Farm Sustainability & Milestone Report';
  document.getElementById('btn-back-farm').textContent = L === 'vi' ? '← Quay lại Nông trại' : '← Back to Farm';
  document.getElementById('stress-title').textContent = L === 'vi' ? '⏳ Stress-Test 10 Năm Độc lập (2006–2015)' : '⏳ 10-Year Independent Stress-Test (2006–2015)';
  document.getElementById('btn-run-stress').textContent = L === 'vi' ? 'Chạy 2006–2015' : 'Run 2006–2015 Test';
  document.getElementById('stress-desc').textContent = L === 'vi'
    ? 'Kiểm chứng chiến thuật hiện tại trên 10 năm dữ liệu NASA POWER độc lập (2006–2015), tách biệt hoàn toàn với giai đoạn chơi chính 2016–2025:'
    : 'Tests your strategy across 10 independent historical NASA POWER years (2006–2015), completely separate from 2016–2025 play:';

  document.getElementById('report-summary').innerHTML = `
    <div class="summary-row"><span>${L === 'vi' ? 'Quy mô mở khóa' : 'Unlocked Scale'}</span><strong>${unlocked}/25 tiles (${f.totalUnlockedHa} ha)</strong></div>
    <div class="summary-row"><span>${L === 'vi' ? 'Quỹ Xu hiện tại' : 'Current Coins'}</span><strong>${f.coins} ${L === 'vi' ? 'Xu' : 'Coins'}</strong></div>
    <div class="summary-row"><span>${L === 'vi' ? 'Điểm Nước / Đất SOM / Môi trường' : 'Water / Soil SOM / Env'}</span><strong>${sust.waterScore} / ${sust.soilScore} / ${sust.envScore}</strong></div>
    <div class="summary-row summary-total"><span>${L === 'vi' ? 'Hệ số Bền vững Toàn trang trại' : 'Farm-Wide Sustainability Multiplier'}</span><span>×${sust.mult}</span></div>
  `;
  document.getElementById('report-badges').innerHTML = L === 'vi'
    ? `🏅 <strong>Thành tích:</strong> Thu hoạch: ${f.harvestedCount} vụ · Né bẫy dữ liệu: ${f.trapsAvoided} lần · Mở rộng: ${f.totalUnlockedHa} ha`
    : `🏅 <strong>Achievements:</strong> Harvests: ${f.harvestedCount} · Data Traps Avoided: ${f.trapsAvoided} · Scale: ${f.totalUnlockedHa} ha`;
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

  const centerTile = f.grid[12];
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

function showModal(title, html) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  document.getElementById('action-modal').classList.remove('hidden');
}

function openDictionaryModal() {
  const L = state.lang;
  const rows = [
    ['NASA POWER', L === 'vi' ? 'Dữ liệu khí hậu ngày toàn cầu (lưới ~50 km); T2M là nhiệt độ ở độ cao 2 m.' : 'Global daily agro-climatology (~50 km grid); T2M is 2 m air temperature.'],
    ['SMAP L3', L === 'vi' ? 'Chỉ đo độ ẩm lớp đất mặt ~5 cm; dùng Thăm đồng để kiểm tra tầng rễ sâu.' : 'Senses top ~5 cm topsoil only; use Ground-Truthing for deep roots.'],
    ['NASADEM', L === 'vi' ? 'Địa hình ~30 m hé lộ độ dốc khi mở rộng lưới 5×5 qua sương mù.' : '~30 m terrain elevation/slope revealed when clearing 5×5 Fog of War.'],
    ['NOAA THI', 'THI = (1.8×T + 32) − (0.55 − 0.0055×RH)×(1.8×T − 26). ≥80 = stress nhiệt nặng.'],
  ];
  showModal(L === 'vi' ? '📖 Từ điển Khoa học 1 Chạm' : '📖 Science Dictionary', rows.map(([k, v]) => `<div class="dict-item"><strong>${k}</strong><br/><span class="muted">${v}</span></div>`).join(''));
}

function openDataLimitsModal() {
  const L = state.lang;
  showModal(L === 'vi' ? '🛰️ Nguồn dữ liệu & Giới hạn Mô hình' : '🛰️ Data Sources & Model Limits', `
    <div class="dict-item"><strong>${L === 'vi' ? 'Dữ liệu thật (NASA):' : 'Real Observations (NASA):'}</strong> POWER (2006–2025), GIBS, GPM, SMAP L3, Global ESI/MOD16, NASADEM.</div>
    <div class="dict-item"><strong>${L === 'vi' ? 'Mô phỏng của game:' : 'Game Simulations:'}</strong> ${L === 'vi' ? 'Dự báo 1–5 ngày (±10%–±40% nhiễu), GDD, SOM, và vi mô 1 ha đồng bằng phẳng. Không thay thế khuyến cáo thực địa.' : 'Noisy 1–5d forecasts (±10%–±40%), GDD, SOM, and flat-delta micro-slope parameterization. Educational use only.'}</div>
  `);
}

init();
