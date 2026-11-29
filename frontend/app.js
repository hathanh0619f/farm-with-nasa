import {
  computeTHI,
  computeUncertaintyBand,
  detectDataTraps,
  evaluateSuitability,
  finalizeSeason,
  findClimateTwin,
  resolutionMetersForLevel,
  runStressTestJS,
  stepWeek,
} from './sim-core.js';

const I18N = {
  vi: {
    subtitle: 'Trò chơi Nông nghiệp Bền vững dùng Dữ liệu NASA Mở',
    dictBtn: '📖 Từ điển Khoa học',
    steps: ['1. Chọn vùng & Quy mô', '2. Hộ chiếu Khí hậu', '3. Mùa vụ Tuần hoàn', '4. Tổng kết & 10 năm'],
    s1MapTitle: 'Chọn Trạm 5 Châu lục hoặc Điểm bất kỳ trên Bản đồ',
    geolocate: '📍 Vị trí của tôi',
    s1ScaleTitle: 'Chọn Quy mô Canh tác',
    s1ScaleDesc: 'Cùng dữ liệu vệ tinh nhưng tác động rất khác nhau giữa nông hộ nhỏ và trang trại lớn:',
    yearLbl: 'Năm dữ liệu lịch sử NASA POWER:',
    toStep2: 'Phân tích Hộ chiếu Khí hậu →',
    s2Passport: 'Hộ chiếu Khí hậu (NASA POWER)',
    monthlyRain: 'Lượng mưa trung bình theo tháng (mm/ngày)',
    s2SelectTitle: 'Đề xuất Cây trồng & Vật nuôi (FAO EcoCrop)',
    s2SelectDesc: 'Chọn cặp cây trồng & vật nuôi tuần hoàn, kèm công trình phòng hộ nếu cần:',
    cropsLbl: 'Cây trồng:',
    livestockLbl: 'Vật nuôi (tạo phân hữu cơ):',
    upgradesLbl: 'Công trình Thích ứng đầu mùa:',
    back1: '← Chọn lại vùng',
    toStep3: 'Bắt đầu Mùa vụ (12 Tuần) →',
    s3SatTitle: '🛰️ Bản đồ Vệ tinh (NASA GIBS)',
    latencyTag: 'Quan trắc có độ trễ',
    lensLbl: 'Ống kính Độ phân giải:',
    s3FarmTitle: '🌱 Thửa ruộng 2.5D của bạn',
    s3DecTitle: '📊 Dữ liệu NASA & Quyết định Tuần',
    nextWeek: 'Sang tuần tiếp theo ▶',
    finishNow: 'Tổng kết',
    s4ReportTitle: 'Báo cáo Tác động Cuối mùa',
    s4StressTitle: '⏳ Cỗ máy Thời gian Khí hậu (2015–2024)',
    runStress: 'Chạy Stress-Test 10 năm',
    s4StressDesc: 'Chạy lại đúng chiến thuật tuần của bạn qua 10 năm dữ liệu NASA POWER thật để kiểm chứng độ bền vững.',
    replay: '↺ Chơi lại / Đổi châu lục',
    disclaimer: '*Sản lượng & dự báo là mô phỏng nông học dựa trên dữ liệu quan trắc NASA POWER.',
  },
  en: {
    subtitle: 'Sustainable Farming Game Powered by NASA Open Data',
    dictBtn: '📖 Science Dictionary',
    steps: ['1. Site & Scale', '2. Climate Passport', '3. Weekly Season', '4. Report & 10-Yr Test'],
    s1MapTitle: 'Pick a 5-Continent Station or Any Map Point',
    geolocate: '📍 Use My Location',
    s1ScaleTitle: 'Choose Farming Scale',
    s1ScaleDesc: 'The same satellite pixel affects smallholders and large farms very differently:',
    yearLbl: 'Historical NASA POWER Year:',
    toStep2: 'Analyze Climate Passport →',
    s2Passport: 'Climate Passport (NASA POWER)',
    monthlyRain: 'Mean Monthly Rainfall (mm/day)',
    s2SelectTitle: 'Crop & Livestock Recommendations (FAO EcoCrop)',
    s2SelectDesc: 'Select a circular crop + livestock pair and optional resilience upgrades:',
    cropsLbl: 'Crops:',
    livestockLbl: 'Livestock (provides organic manure):',
    upgradesLbl: 'Pre-Season Adaptation Upgrades:',
    back1: '← Back to Map',
    toStep3: 'Start 12-Week Season →',
    s3SatTitle: '🛰️ Satellite Imagery (NASA GIBS)',
    latencyTag: 'Observed w/ latency',
    lensLbl: 'Resolution Lens:',
    s3FarmTitle: '🌱 Interactive 2.5D Farm Plot',
    s3DecTitle: '📊 NASA Telemetry & Weekly Decision',
    nextWeek: 'Advance Week ▶',
    finishNow: 'Finish',
    s4ReportTitle: 'End-of-Season Impact Report',
    s4StressTitle: '⏳ Climate Time Machine (2015–2024)',
    runStress: 'Run 10-Year Stress-Test',
    s4StressDesc: 'Replays your weekly strategy across 10 real NASA POWER years to test resilience.',
    replay: '↺ Play Again / Switch Continent',
    disclaimer: '*Yields and forecasts are modeled simulations grounded in NASA POWER observations.',
  },
};

const savedLang = typeof localStorage !== 'undefined' ? localStorage.getItem('farm_with_nasa_lang') : null;
const state = {
  lang: savedLang === 'vi' ? 'vi' : 'en',
  step: 1,
  regions: [],
  profiles: null,
  selectedRegion: null,
  scaleMode: 'smallholder',
  selectedYear: '2022',
  selectedCropId: 'rice',
  selectedLivestockId: 'duck',
  config: { scaleMode: 'smallholder', hasDrainage: false, hasDrip: false, hasMulch: false, hasShelter: false },
  weekIdx: 0,
  resLevel: 1,
  activeLayer: 'ndvi',
  currentDecision: { irrigate: false, drain: false, fertilizer: 'none', coolLivestock: false },
  decisionHistory: [],
  sim: null,
  setupMap: null,
  playMap: null,
  gibsLayer: null,
  pixelCircle: null,
};

const GIBS_DATE = '2024-08-15';
const GIBS_LAYERS = {
  ndvi: 'MODIS_Terra_NDVI_8Day',
  gpm: 'IMERG_Precipitation_Rate',
  smap: 'SMAP_L4_Analyzed_Root_Zone_Soil_Moisture',
};

async function init() {
  const [regRes, profRes] = await Promise.all([
    fetch('./data/regions.json').then((r) => r.json()),
    fetch('./data/profiles.json').then((r) => r.json()),
  ]);
  state.regions = regRes.regions;
  state.profiles = profRes;
  state.selectedRegion = state.regions[0];
  populateYearSelect();
  initMaps();
  bindEvents();
  renderAll();
}

function populateYearSelect() {
  const sel = document.getElementById('year-select');
  sel.innerHTML = '';
  for (let y = 2024; y >= 2015; y--) {
    const opt = document.createElement('option');
    opt.value = String(y);
    opt.textContent = String(y);
    if (y === 2022) opt.selected = true;
    sel.appendChild(opt);
  }
}

function initMaps() {
  if (typeof L === 'undefined') return;
  state.setupMap = L.map('setup-map').setView([state.selectedRegion.lat, state.selectedRegion.lon], 3);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap' }).addTo(state.setupMap);
  state.regions.forEach((r) => {
    L.marker([r.lat, r.lon])
      .addTo(state.setupMap)
      .bindPopup(`${r.continent.en}: ${r.name.en}`)
      .on('click', () => selectRegion(r));
  });
  state.setupMap.on('click', (e) => loadCustomCoordinate(e.latlng.lat, e.latlng.lng));

  state.playMap = L.map('play-map').setView([state.selectedRegion.lat, state.selectedRegion.lon], 9);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OSM' }).addTo(state.playMap);
  updateGibsOverlay();
}

function updateGibsOverlay() {
  if (!state.playMap || typeof L === 'undefined') return;
  if (state.gibsLayer) state.playMap.removeLayer(state.gibsLayer);
  if (state.pixelCircle) state.playMap.removeLayer(state.pixelCircle);

  const layerName = GIBS_LAYERS[state.activeLayer];
  const gibsUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${layerName}/default/${GIBS_DATE}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.png`;
  state.gibsLayer = L.tileLayer(gibsUrl, { opacity: 0.65, maxNativeZoom: 9 }).addTo(state.playMap);

  const radiusM = resolutionMetersForLevel(state.resLevel) / 2;
  state.pixelCircle = L.circle([state.selectedRegion.lat, state.selectedRegion.lon], {
    radius: radiusM,
    color: '#38bdf8',
    fillOpacity: 0.12,
  }).addTo(state.playMap);
  state.playMap.setView([state.selectedRegion.lat, state.selectedRegion.lon], state.resLevel === 1 ? 8 : state.resLevel === 2 ? 11 : 13);
}

async function loadCustomCoordinate(lat, lon) {
  const latR = Number(lat.toFixed(2));
  const lonR = Number(lon.toFixed(2));
  const cacheKey = `terrapulse_clim_${latR}_${lonR}`;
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
      clim = {
        t2m_monthly: months.map((m) => Number(p.T2M[m].toFixed(2))),
        rain_monthly_mm_day: months.map((m) => Number(p.PRECTOTCORR[m].toFixed(2))),
        solar_monthly: months.map((m) => Number(p.ALLSKY_SFC_SW_DWN[m].toFixed(2))),
        rh_monthly: months.map((m) => Number(p.RH2M[m].toFixed(1))),
        t2m_annual: Number(p.T2M.ANN.toFixed(2)),
        rain_annual_mm: Math.round(p.PRECTOTCORR.ANN * 365),
      };
      localStorage.setItem(cacheKey, JSON.stringify(clim));
    } catch (_) {
      alert(state.lang === 'vi' ? 'Không gọi được NASA POWER live; dùng trạm gần nhất.' : 'Live NASA POWER unavailable; keeping nearest station.');
      return;
    }
  }

  // Pair live climatology with closest fallback seasonal profile for 12-week simulation
  const twin = findClimateTwin(clim, state.regions);
  state.selectedRegion = {
    ...twin.region,
    id: `custom_${latR}_${lonR}`,
    name: { en: `Custom Site (${latR}°, ${lonR}°)`, vi: `Vị trí tự chọn (${latR}°, ${lonR}°)` },
    lat: latR,
    lon: lonR,
    climatology: clim,
  };
  renderStep1();
}

function selectRegion(reg) {
  state.selectedRegion = reg;
  state.selectedCropId = reg.recommended_crops[0];
  state.selectedLivestockId = reg.recommended_livestock[0];
  if (state.setupMap) state.setupMap.setView([reg.lat, reg.lon], 5);
  renderStep1();
}

function bindEvents() {
  document.getElementById('btn-lang').onclick = () => {
    state.lang = state.lang === 'vi' ? 'en' : 'vi';
    localStorage.setItem('farm_with_nasa_lang', state.lang);
    renderAll();
  };
  document.querySelectorAll('.step-pill').forEach((btn) => {
    btn.onclick = () => goToStep(Number(btn.dataset.step));
  });
  document.getElementById('btn-geolocate').onclick = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => loadCustomCoordinate(pos.coords.latitude, pos.coords.longitude));
  };
  document.querySelectorAll('.scale-card').forEach((btn) => {
    btn.onclick = () => {
      state.scaleMode = btn.dataset.scale;
      state.config.scaleMode = state.scaleMode;
      renderStep1();
    };
  });
  document.getElementById('year-select').onchange = (e) => {
    state.selectedYear = e.target.value;
  };
  document.getElementById('btn-to-step2').onclick = () => goToStep(2);
  document.getElementById('btn-back-1').onclick = () => goToStep(1);
  document.getElementById('btn-to-step3').onclick = () => {
    startNewSeason();
    goToStep(3);
  };
  document.querySelectorAll('.layer-btn').forEach((b) => {
    b.onclick = () => {
      state.activeLayer = b.dataset.layer;
      document.querySelectorAll('.layer-btn').forEach((x) => x.classList.toggle('active', x === b));
      updateGibsOverlay();
    };
  });
  document.getElementById('lens-slider').oninput = (e) => {
    state.resLevel = Number(e.target.value);
    updateGibsOverlay();
    renderStep3();
  };
  document.getElementById('btn-next-week').onclick = advanceWeek;
  document.getElementById('btn-finish-now').onclick = () => goToStep(4);
  document.getElementById('btn-run-stress').onclick = renderStressTest;
  document.getElementById('btn-replay').onclick = () => goToStep(1);
  document.getElementById('btn-dict').onclick = openDict;
  document.getElementById('btn-close-dict').onclick = () => document.getElementById('dict-modal').classList.add('hidden');
}

function goToStep(step) {
  state.step = step;
  for (let i = 1; i <= 4; i++) {
    document.getElementById(`step-${i}`).classList.toggle('hidden', i !== step);
    document.getElementById(`pill-${i}`).classList.toggle('active', i === step);
  }
  if (step === 1 && state.setupMap) setTimeout(() => state.setupMap.invalidateSize(), 50);
  if (step === 3 && state.playMap) {
    setTimeout(() => {
      state.playMap.invalidateSize();
      updateGibsOverlay();
    }, 50);
  }
  renderAll();
}

function startNewSeason() {
  state.weekIdx = 0;
  state.decisionHistory = [];
  state.currentDecision = { irrigate: false, drain: false, fertilizer: 'none', coolLivestock: false };
  state.sim = {
    soilMoisture: 55,
    soilHealth: 82,
    pollution: 0,
    waterEfficiency: 90,
    gdd: 0,
    yieldFactor: 1,
    livestockFactor: 1,
    cashUsd: state.scaleMode === 'smallholder' ? 1200 : 18000,
    events: [],
    lastThi: 72,
  };
}

function advanceWeek() {
  const weeks = state.selectedRegion.seasons_by_year[state.selectedYear];
  const crop = state.profiles.crops.find((c) => c.id === state.selectedCropId);
  const livestock = state.profiles.livestock.find((l) => l.id === state.selectedLivestockId);
  state.decisionHistory.push({ ...state.currentDecision });
  state.sim = stepWeek(state.sim, weeks[state.weekIdx], state.weekIdx, state.currentDecision, crop, livestock, state.config);
  state.currentDecision = { irrigate: false, drain: false, fertilizer: 'none', coolLivestock: false };
  state.weekIdx++;
  if (state.weekIdx >= weeks.length) {
    goToStep(4);
  } else {
    renderStep3();
  }
}

function renderAll() {
  const t = I18N[state.lang];
  document.getElementById('subtitle').textContent = t.subtitle;
  document.getElementById('btn-dict').textContent = t.dictBtn;
  const homeLink = document.getElementById('btn-home-link');
  if (homeLink) homeLink.textContent = state.lang === 'vi' ? '← Trang chủ' : '← Home';
  t.steps.forEach((lbl, idx) => (document.getElementById(`pill-${idx + 1}`).textContent = lbl));
  renderStep1();
  renderStep2();
  if (state.sim) renderStep3();
  if (state.step === 4 && state.sim) renderStep4();
}

function renderStep1() {
  const t = I18N[state.lang];
  const L = state.lang;
  document.getElementById('s1-map-title').textContent = t.s1MapTitle;
  document.getElementById('btn-geolocate').textContent = t.geolocate;
  document.getElementById('s1-scale-title').textContent = t.s1ScaleTitle;
  document.getElementById('s1-scale-desc').textContent = t.s1ScaleDesc;
  document.getElementById('lbl-year').textContent = t.yearLbl;
  document.getElementById('btn-to-step2').textContent = t.toStep2;

  const sGrid = document.getElementById('station-buttons');
  sGrid.innerHTML = '';
  state.regions.forEach((r) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `station-btn ${state.selectedRegion.id === r.id ? 'active' : ''}`;
    btn.innerHTML = `<strong>${r.continent[L]}</strong><br/><span class="muted">${r.name[L]}</span>`;
    btn.onclick = () => selectRegion(r);
    sGrid.appendChild(btn);
  });

  document.getElementById('selected-region-info').innerHTML = `
    <strong>${state.selectedRegion.name[L]} (${state.selectedRegion.lat}°, ${state.selectedRegion.lon}°)</strong><br/>
    <span class="muted">${state.selectedRegion.summary[L]}</span><br/>
    <span>🛰️ ${state.selectedRegion.focus_datasets.join(' • ')}</span>
  `;

  document.getElementById('scale-smallholder').classList.toggle('active', state.scaleMode === 'smallholder');
  document.getElementById('scale-commercial').classList.toggle('active', state.scaleMode === 'commercial');
  document.getElementById('scale-smallholder').innerHTML = L === 'vi'
    ? '<strong>👨‍🌾 Nông hộ nhỏ (~1 ha) — Vốn $1,200</strong><br/><span class="muted">Phụ thuộc dữ liệu mở NASA, dải bất định lớn ở lưới 50 km.</span>'
    : '<strong>👨‍🌾 Smallholder (~1 ha) — Capital $1,200</strong><br/><span class="muted">Relies on free NASA data; high pixel-scale uncertainty at 50 km.</span>';
  document.getElementById('scale-commercial').innerHTML = L === 'vi'
    ? '<strong>🚜 Trang trại lớn (50 ha) — Vốn $18,000</strong><br/><span class="muted">Doanh thu lớn nhưng bị phạt nặng nếu rửa trôi phân bón hay lãng phí nước.</span>'
    : '<strong>🚜 Commercial Farm (50 ha) — Capital $18,000</strong><br/><span class="muted">Higher revenue, but strict environmental penalties for runoff or waste.</span>';
}

function renderStep2() {
  const t = I18N[state.lang];
  const L = state.lang;
  const reg = state.selectedRegion;
  const clim = reg.climatology;

  document.getElementById('s2-passport-title').textContent = t.s2Passport;
  document.getElementById('s2-region-tag').textContent = reg.continent[L];
  document.getElementById('lbl-monthly-rain').textContent = t.monthlyRain;
  document.getElementById('s2-select-title').textContent = t.s2SelectTitle;
  document.getElementById('s2-select-desc').textContent = t.s2SelectDesc;
  document.getElementById('lbl-crops').textContent = t.cropsLbl;
  document.getElementById('lbl-livestock').textContent = t.livestockLbl;
  document.getElementById('lbl-upgrades').textContent = t.upgradesLbl;
  document.getElementById('btn-back-1').textContent = t.back1;
  document.getElementById('btn-to-step3').textContent = t.toStep3;

  document.getElementById('passport-kpis').innerHTML = `
    <div class="kpi-card"><span class="muted">T2M (2m)</span><div class="kpi-val">${clim.t2m_annual}°C</div></div>
    <div class="kpi-card"><span class="muted">${L === 'vi' ? 'Mưa năm' : 'Annual Rain'}</span><div class="kpi-val">${clim.rain_annual_mm} mm</div></div>
    <div class="kpi-card"><span class="muted">DEM</span><div class="kpi-val">${reg.elevation_m} m / ${reg.slope_deg}°</div></div>
    <div class="kpi-card"><span class="muted">${L === 'vi' ? 'Rủi ro' : 'Primary Risk'}</span><div class="kpi-val warn-txt">${reg.primary_risk[L]}</div></div>
  `;

  const bars = document.getElementById('monthly-rain-bars');
  const maxR = Math.max(...clim.rain_monthly_mm_day, 1);
  bars.innerHTML = clim.rain_monthly_mm_day
    .map((r, i) => `<div class="bar" style="height:${Math.max(8, (r / maxR) * 100)}%" title="M${i + 1}: ${r} mm/d"></div>`)
    .join('');

  const twin = findClimateTwin(clim, state.regions, reg.id);
  document.getElementById('climate-twin-box').innerHTML = twin
    ? `🌍 <strong>${L === 'vi' ? 'Cặp song sinh khí hậu' : 'Climate Twin'}:</strong> ${twin.region.name[L]} (${Math.round(twin.similarity * 100)}% ${L === 'vi' ? 'tương đồng' : 'match'})`
    : '';

  const cBox = document.getElementById('crop-options');
  cBox.innerHTML = '';
  const liveRef = state.profiles.livestock[0];
  state.profiles.crops.forEach((c) => {
    const suit = evaluateSuitability(clim, c, liveRef);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `choice-card ${state.selectedCropId === c.id ? 'active' : ''}`;
    btn.innerHTML = `<strong>${c.icon} ${c.name[L]}</strong><br/><span class="${suit.cropScore >= 75 ? 'ok-txt' : suit.cropScore >= 55 ? 'warn-txt' : 'err-txt'}">${L === 'vi' ? 'Phù hợp' : 'Fit'}: ${suit.cropScore}%</span> • $${c.price_per_kg_usd}/kg`;
    btn.onclick = () => { state.selectedCropId = c.id; renderStep2(); };
    cBox.appendChild(btn);
  });

  const lBox = document.getElementById('livestock-options');
  lBox.innerHTML = '';
  const cropRef = state.profiles.crops.find((c) => c.id === state.selectedCropId);
  state.profiles.livestock.forEach((lv) => {
    const suit = evaluateSuitability(clim, cropRef, lv);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `choice-card ${state.selectedLivestockId === lv.id ? 'active' : ''}`;
    btn.innerHTML = `<strong>${lv.icon} ${lv.name[L]}</strong><br/><span class="${suit.livestockScore >= 75 ? 'ok-txt' : suit.livestockScore >= 55 ? 'warn-txt' : 'err-txt'}">${L === 'vi' ? 'Phù hợp' : 'Fit'}: ${suit.livestockScore}%</span> • THI≤${lv.thi_comfort_max}`;
    btn.onclick = () => { state.selectedLivestockId = lv.id; renderStep2(); };
    lBox.appendChild(btn);
  });

  const upgList = [
    { key: 'hasDrainage', vi: '🌊 Bờ bao & Thoát nước', en: '🌊 Drainage Levee' },
    { key: 'hasDrip', vi: '💧 Tưới nhỏ giọt', en: '💧 Precision Drip' },
    { key: 'hasMulch', vi: '🌾 Che phủ rơm giữ ẩm', en: '🌾 Mulching Cover' },
    { key: 'hasShelter', vi: '🏠 Chuồng thông gió', en: '🏠 Ventilated Barn' },
  ];
  const uBox = document.getElementById('upgrade-options');
  uBox.innerHTML = '';
  upgList.forEach((u) => {
    const lbl = document.createElement('label');
    lbl.className = 'upgrade-pill';
    lbl.innerHTML = `<input type="checkbox" ${state.config[u.key] ? 'checked' : ''} /> <span>${u[L]}</span>`;
    lbl.querySelector('input').onchange = (e) => { state.config[u.key] = e.target.checked; };
    uBox.appendChild(lbl);
  });
}

function renderStep3() {
  const t = I18N[state.lang];
  const L = state.lang;
  const weeks = state.selectedRegion.seasons_by_year[state.selectedYear];
  const w = weeks[Math.min(state.weekIdx, weeks.length - 1)];
  const nextW = weeks[Math.min(state.weekIdx + 1, weeks.length - 1)];
  const crop = state.profiles.crops.find((c) => c.id === state.selectedCropId);
  const livestock = state.profiles.livestock.find((l) => l.id === state.selectedLivestockId);
  const resM = resolutionMetersForLevel(state.resLevel);
  const areaHa = state.scaleMode === 'smallholder' ? 1 : 50;
  const uncert = computeUncertaintyBand(areaHa, resM);

  document.getElementById('s3-sat-title').textContent = t.s3SatTitle;
  document.getElementById('tag-latency').textContent = t.latencyTag;
  document.getElementById('lbl-lens').textContent = t.lensLbl;
  document.getElementById('s3-farm-title').textContent = `${crop.icon} ${crop.name[L]} + ${livestock.icon}`;
  document.getElementById('s3-dec-title').textContent = t.s3DecTitle;
  document.getElementById('btn-next-week').textContent = t.nextWeek;
  document.getElementById('btn-finish-now').textContent = t.finishNow;

  const resNames = { 1: '50 km (POWER)', 2: '375 m (MODIS)', 3: '30 m (HLS/Landsat)' };
  document.getElementById('lens-value').textContent = resNames[state.resLevel];
  document.getElementById('uncertainty-banner').innerHTML = L === 'vi'
    ? `<strong>Dải bất định (${areaHa} ha @ ${resNames[state.resLevel]}): ±${uncert}%</strong><br/><span class="muted">Nhiệt độ T2M ước tính: ${(w.t2m_c - uncert * 0.15).toFixed(1)}–${(w.t2m_c + uncert * 0.15).toFixed(1)}°C</span>`
    : `<strong>Uncertainty Band (${areaHa} ha @ ${resNames[state.resLevel]}): ±${uncert}%</strong><br/><span class="muted">Estimated T2M range: ${(w.t2m_c - uncert * 0.15).toFixed(1)}–${(w.t2m_c + uncert * 0.15).toFixed(1)}°C</span>`;

  const cleanWater = Math.max(0, 100 - state.sim.pollution);
  const sustMult = (0.5 + (0.35 * state.sim.waterEfficiency + 0.35 * state.sim.soilHealth + 0.3 * cleanWater) / 100).toFixed(2);
  document.getElementById('hud-bar').innerHTML = `
    <div class="hud-item"><span class="muted">${L === 'vi' ? 'Tuần' : 'Week'}</span><strong>${w.week} / ${weeks.length}</strong></div>
    <div class="hud-item"><span class="muted">${L === 'vi' ? 'Ngân sách' : 'Cash'}</span><strong>$${Math.round(state.sim.cashUsd)}</strong></div>
    <div class="hud-item"><span class="muted">${L === 'vi' ? 'Ẩm vùng rễ' : 'Root Moisture'}</span><strong>${state.sim.soilMoisture}%</strong></div>
    <div class="hud-item"><span class="muted">${L === 'vi' ? 'Sức khỏe Đất' : 'Soil Health'}</span><strong class="ok-txt">${state.sim.soilHealth.toFixed(0)}</strong></div>
    <div class="hud-item"><span class="muted">${L === 'vi' ? 'Ô nhiễm' : 'Pollution'}</span><strong class="${state.sim.pollution > 15 ? 'err-txt' : 'ok-txt'}">${state.sim.pollution.toFixed(0)}</strong></div>
    <div class="hud-item"><span class="muted">${L === 'vi' ? 'Hệ số Bền vững' : 'Sust. Mult'}</span><strong>${sustMult}x</strong></div>
  `;

  const thi = computeTHI(w.t2m_c, w.rh_pct);
  document.getElementById('farm-weather-tag').textContent = `${w.t2m_c}°C • ${w.rain_mm}mm`;
  const fg = document.getElementById('farm-grid');
  fg.innerHTML = '';
  for (let i = 0; i < 9; i++) {
    const tile = document.createElement('div');
    tile.className = 'farm-tile';
    const isAnimal = i === 4 || i === 7;
    const cropEmoji = state.sim.soilMoisture < 35 ? '🥀' : state.sim.soilMoisture > 85 ? '🌊' : crop.icon;
    const animalEmoji = thi > livestock.thi_comfort_max ? `${livestock.icon}🥵` : livestock.icon;
    tile.innerHTML = `<div class="emoji">${isAnimal ? animalEmoji : cropEmoji}</div><div class="meta">${state.sim.soilMoisture}%</div>`;
    fg.appendChild(tile);
  }

  document.getElementById('farm-status-list').innerHTML = `
    <div>📈 GDD: <strong>${Math.round(state.sim.gdd)} / ${crop.gdd_maturity}</strong></div>
    <div>🐾 THI: <strong class="${thi > livestock.thi_comfort_max ? 'warn-txt' : 'ok-txt'}">${thi}</strong> (${L === 'vi' ? 'Ngưỡng thoải mái' : 'Comfort'} ≤ ${livestock.thi_comfort_max})</div>
  `;

  document.getElementById('season-log').innerHTML = state.sim.events.length
    ? state.sim.events.slice(-4).map((ev) => `<div>• W${ev.week}: ${ev.type}</div>`).join('')
    : `<div>${L === 'vi' ? 'Chưa có sự cố bất thường.' : 'No extreme events logged yet.'}</div>`;

  // Noisy forecast preview
  const forecastRain = Math.max(0, Number((nextW.rain_mm * 0.92).toFixed(0)));
  document.getElementById('telemetry-box').innerHTML = L === 'vi'
    ? `<strong>Quan trắc NASA POWER (${w.start_date}):</strong><br/>T2M: ${w.t2m_c}°C • Mưa: ${w.rain_mm} mm • Ẩm không khí: ${w.rh_pct}%<br/><span class="warn-txt">Dự báo mô phỏng tuần tới (có nhiễu): Mưa ~${forecastRain} mm</span>`
    : `<strong>Observed NASA POWER (${w.start_date}):</strong><br/>T2M: ${w.t2m_c}°C • Rain: ${w.rain_mm} mm • RH: ${w.rh_pct}%<br/><span class="warn-txt">Simulated Next-Week Forecast (noisy): ~${forecastRain} mm rain</span>`;

  const acts = [
    { key: 'irrigate', label: L === 'vi' ? '💧 Tưới nước' : '💧 Irrigate', toggle: () => { state.currentDecision.irrigate = !state.currentDecision.irrigate; }, active: () => state.currentDecision.irrigate },
    { key: 'drain', label: L === 'vi' ? '🌊 Xả nước' : '🌊 Drain Field', toggle: () => { state.currentDecision.drain = !state.currentDecision.drain; }, active: () => state.currentDecision.drain },
    { key: 'urea', label: L === 'vi' ? '🧪 Bón Đạm (N)' : '🧪 Synthetic Urea', toggle: () => { state.currentDecision.fertilizer = state.currentDecision.fertilizer === 'urea' ? 'none' : 'urea'; }, active: () => state.currentDecision.fertilizer === 'urea' },
    { key: 'organic', label: L === 'vi' ? '♻️ Phân hữu cơ' : '♻️ Organic Manure', toggle: () => { state.currentDecision.fertilizer = state.currentDecision.fertilizer === 'organic' ? 'none' : 'organic'; }, active: () => state.currentDecision.fertilizer === 'organic' },
    { key: 'cool', label: L === 'vi' ? '❄️ Làm mát chuồng' : '❄️ Cool Barn', toggle: () => { state.currentDecision.coolLivestock = !state.currentDecision.coolLivestock; }, active: () => state.currentDecision.coolLivestock },
  ];
  const ab = document.getElementById('action-buttons');
  ab.innerHTML = '';
  acts.forEach((a) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `action-btn ${a.active() ? 'active' : ''}`;
    btn.textContent = a.label;
    btn.onclick = () => { a.toggle(); renderStep3(); };
    ab.appendChild(btn);
  });

  const traps = detectDataTraps({
    weekObs: w,
    nextRainForecastMm: forecastRain,
    decision: state.currentDecision,
    crop,
    livestock,
    soilMoisture: state.sim.soilMoisture,
    resolutionM: resM,
    lang: L,
  });
  const trapBox = document.getElementById('trap-box');
  if (traps.length) {
    trapBox.classList.remove('hidden');
    trapBox.innerHTML = traps.map((tr) => `<div><strong>⚠️ ${tr.title}</strong><br/>${tr.message}</div>`).join('<hr style="border-color:var(--border);margin:6px 0"/>');
  } else {
    trapBox.classList.add('hidden');
  }
}

function renderStep4() {
  const t = I18N[state.lang];
  const L = state.lang;
  const crop = state.profiles.crops.find((c) => c.id === state.selectedCropId);
  const livestock = state.profiles.livestock.find((l) => l.id === state.selectedLivestockId);
  const fin = finalizeSeason(state.sim, crop, livestock, state.config);

  document.getElementById('s4-report-title').textContent = t.s4ReportTitle;
  document.getElementById('s4-badge').textContent = fin.sustMult >= 1.1 ? (L === 'vi' ? 'Bền vững Cao' : 'High Sustainability') : (L === 'vi' ? 'Cần cải thiện' : 'Needs Improvement');
  document.getElementById('s4-stress-title').textContent = t.s4StressTitle;
  document.getElementById('btn-run-stress').textContent = t.runStress;
  document.getElementById('s4-stress-desc').textContent = t.s4StressDesc;
  document.getElementById('btn-replay').textContent = t.replay;
  document.getElementById('s4-disclaimer').textContent = t.disclaimer;

  document.getElementById('s4-summary').innerHTML = `
    <div class="summary-row"><span>${L === 'vi' ? 'Sản lượng thu hoạch' : 'Harvested Yield'}</span><strong>${fin.cropKg} kg</strong></div>
    <div class="summary-row"><span>${L === 'vi' ? 'Doanh thu thô' : 'Gross Revenue'}</span><strong>$${fin.grossRevenue}</strong></div>
    <div class="summary-row"><span>${L === 'vi' ? 'Điểm Bền vững' : 'Sustainability Score'}</span><strong>${fin.sustScore} / 100 (×${fin.sustMult})</strong></div>
    <div class="summary-row summary-total"><span>${L === 'vi' ? 'Tổng điểm / Thưởng cuối mùa' : 'Final Sustainability-Adjusted Reward'}</span><span>$${fin.finalReward}</span></div>
  `;

  document.getElementById('s4-lessons').innerHTML = `
    <div class="info-banner">
      <strong>${L === 'vi' ? 'Phân tích tác động:' : 'Impact Breakdown:'}</strong><br/>
      • ${L === 'vi' ? 'Hiệu quả nước' : 'Water Efficiency'}: ${state.sim.waterEfficiency.toFixed(0)}/100<br/>
      • ${L === 'vi' ? 'Sức khỏe đất' : 'Soil Health'}: ${state.sim.soilHealth.toFixed(0)}/100<br/>
      • ${L === 'vi' ? 'Ô nhiễm dòng chảy' : 'Runoff Pollution'}: ${state.sim.pollution.toFixed(0)}/100
    </div>
  `;
  renderStressTest();
}

function renderStressTest() {
  const L = state.lang;
  const crop = state.profiles.crops.find((c) => c.id === state.selectedCropId);
  const livestock = state.profiles.livestock.find((l) => l.id === state.selectedLivestockId);
  const res = runStressTestJS(state.selectedRegion.seasons_by_year, state.decisionHistory, crop, livestock, state.config);

  document.getElementById('stress-grid').innerHTML = res.results
    .map((r) => `<div class="stress-card"><div class="muted">${r.year}</div><div class="${r.ok ? 'ok-txt' : 'err-txt'}">$${Math.round(r.finalReward)}</div><div>×${r.sustMult}</div></div>`)
    .join('');

  document.getElementById('stress-summary').innerHTML = L === 'vi'
    ? `✅ <strong>Tỷ lệ bền vững qua 10 năm NASA POWER: ${res.profitableYears}/${res.yearsTested} năm có lãi (${res.survivalPct}%).</strong>`
    : `✅ <strong>10-Year NASA POWER Survival Rate: ${res.profitableYears}/${res.yearsTested} profitable years (${res.survivalPct}%).</strong>`;
}

function openDict() {
  const L = state.lang;
  document.getElementById('dict-title').textContent = I18N[L].dictBtn;
  const items = L === 'vi'
    ? [
        ['NASA POWER (T2M, PRECTOTCORR, GWETROOT)', 'Bộ dữ liệu khí hậu mô hình lưới ~50 km. T2M đo ở độ cao 2 m, không phải nhiệt độ mặt đất hay tán cây.'],
        ['SMAP (Soil Moisture Active Passive)', 'Đo độ ẩm lớp đất mặt (~5 cm). Cây rễ sâu (ngô, nho, cacao) cần xem thêm lượng mưa tích lũy nhiều ngày.'],
        ['ESI / OpenET (Evaporative Stress Index)', 'Chỉ số căng thẳng bay hơi, cảnh báo cây thiếu nước trước khi lá héo trên ảnh NDVI.'],
        ['GDD (Growing Degree Days)', 'Nhiệt độ tích lũy quyết định tốc độ sinh trưởng và thời điểm ra hoa nhạy cảm của cây.'],
        ['THI (Temperature-Humidity Index)', 'Chỉ số nhiệt-ẩm đo mức độ stress nhiệt của vật nuôi (>72 bắt đầu stress nhẹ, >89 rất nguy hiểm).'],
      ]
    : [
        ['NASA POWER (T2M, PRECTOTCORR, GWETROOT)', 'Gridded ~50 km agro-climatology dataset. T2M is 2 m air temperature, not leaf or ground temperature.'],
        ['SMAP (Soil Moisture Active Passive)', 'Measures top ~5 cm surface soil moisture. Deep-rooted crops require multi-day rainfall & root-zone tracking.'],
        ['ESI / OpenET (Evaporative Stress Index)', 'Detects crop water stress days or weeks before visible wilting appears in NDVI.'],
        ['GDD (Growing Degree Days)', 'Accumulated thermal units driving phenology and critical flowering windows.'],
        ['THI (Temperature-Humidity Index)', 'Combines temperature and humidity to quantify livestock heat stress (>72 mild, >89 severe).'],
      ];
  document.getElementById('dict-content').innerHTML = items
    .map(([k, v]) => `<div class="dict-item"><strong>${k}</strong><br/><span class="muted">${v}</span></div>`)
    .join('');
  document.getElementById('dict-modal').classList.remove('hidden');
}

init();
