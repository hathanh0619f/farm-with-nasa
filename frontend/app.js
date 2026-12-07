import { Farm3DScene } from './farm-3d.js?v=20261202g';
import {
  attachAutoAnimate,
  bindThemeToggle,
  getSavedLangCode,
  initLangPicker,
  playSfx,
  populateStars,
  setAudioTrack,
} from './ui-shell.js?v=20261201p';
import {
  classifyClimateGroup,
  computeFarmSustainability,
  computeTHI,
  computeUncertaintyBand,
  createInitialGrid,
  evaluateSuitability,
  evaluateTerrainCropSuitability,
  findClimateTwin,
  getCropTargetWeeks,
  isAdjacentToUnlocked,
  resolutionMetersForLevel,
  runStressTestJS,
  simulatedForecast,
  stepOneDay,
} from './sim-core.js?v=20261206a';
import {
  buildClimatePassport,
  fetchRealElevationAndSlope,
  getSavedSessionLocation,
  requestBrowserLocation,
} from './climate-passport.js?v=20261202v2';
import { TutorialEngine } from './tutorial-engine.js?v=20261206a';
import { CAMPAIGN_STAGES, getCampaignStageById, isCampaignStageUnlocked } from './campaign-config.js?v=20261202v3';
import {
  ACHIEVEMENT_CATALOG,
  exportProfileSyncCode,
  fetchLeaderboard,
  importProfileSyncCode,
  loadPlayerProfile,
  recordSeasonOutcome,
  savePlayerProfile,
  submitLeaderboardEntry,
} from './leaderboard-service.js?v=20261203b';
import {
  ensureStationDaily,
  fetchLiveNasaPowerClimatology,
  fetchLiveNasaPowerDaily,
  loadCoreMetadata,
} from './data-loader.js?v=20261206a';

const savedLang = getSavedLangCode();
let initialWorldCells = [];
let savedUiMode = 'kid';
try {
  const raw = localStorage.getItem('farm_with_nasa_world_cells');
  if (raw) initialWorldCells = JSON.parse(raw);
  if (localStorage.getItem('farm_with_nasa_ui_mode') === 'expert') savedUiMode = 'expert';
} catch (err) {
  console.warn('[FarmWithNASA] Unable to read saved UI/world preferences:', err);
}

const state = {
  langCode: savedLang,
  lang: savedLang === 'vi' ? 'vi' : 'en',
  uiMode: savedUiMode, // 'kid' (friendly, plain-language) | 'expert' (full NASA scientific metrics)
  setupAdvOpen: false,
  handbookTab: 'dict',
  regions: [],
  dailyStations: {},
  profiles: null,
  selectedStation: null,
  selectedSetupCropId: null,
  isFreeCoord: false,
  selectedClimateTab: 1,
  gameMode: 'sandbox', // 'sandbox' | 'campaign' | 'dynasty'
  activeCampaignStageId: 'stage_1_asia',
  dynastyCarryOver: null,
  tutorialEngine: new TutorialEngine(),
  scaleMode: 'commercial',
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
  weekIrrigMm: 0,
  weekFertMode: 'none',
  currentUser: null,
  currentDisasterKey: '',
  disasterAckKey: '',
  unlockedWorldCells: new Set(Array.isArray(initialWorldCells) ? initialWorldCells : []),
  setupMap: null,
  tabletMap: null,
  tabletGridLayer: null,
  gibsLayer: null,
  pixelCircle: null,
  sfxMuted: false,
  audioCtx: null,
};

function playGameSfx(kind = 'click') {
  playSfx(kind);
}

function computeWeeklyCropETc(f) {
  if (!f || !f.lastObs) return 25;
  const t2m = f.lastObs.t2m ?? 25;
  const sampleStage = f.grid.find((t) => t.cropId)?.stage || 'vegetative';
  const kc = sampleStage === 'flowering' ? 1.18 : sampleStage === 'vegetative' ? 1.0 : sampleStage === 'ripe' ? 0.82 : 0.72;
  const mulchFactor = f.farmUpgrades?.hasMulch ? 0.78 : 1.0;
  return Math.max(10, Math.round((t2m * 0.88 + 4) * kc * mulchFactor));
}

const GIBS_DATE = '2024-08-15';
const GIBS_LAYERS = {
  ndvi: { id: 'MODIS_Terra_NDVI_8Day', matrix: 'GoogleMapsCompatible_Level9', maxNativeZoom: 9 },
  gpm: { id: 'IMERG_Precipitation_Rate', matrix: 'GoogleMapsCompatible_Level6', maxNativeZoom: 6 },
  smap: { id: 'SMAP_L4_Analyzed_Root_Zone_Soil_Moisture', matrix: 'GoogleMapsCompatible_Level6', maxNativeZoom: 6 },
};

async function init() {
  bindThemeToggle({ defaultMode: 'day' });
  populateStars('game-stars', 45);
  const L = state.lang;
  const bootEl = document.getElementById('boot-loader');

  try {
    const { regions, profiles } = await loadCoreMetadata();
    state.regions = regions;
    state.profiles = profiles;
    state.selectedStation = state.regions[0];
    // Load only the default station shard (~440 KB instead of 4.5 MB upfront)
    const dailyRows = await ensureStationDaily(state.selectedStation.id, state.dailyStations);
    if (!dailyRows || !dailyRows.length) {
      throw new Error(`Daily weather dataset unavailable for ${state.selectedStation.id}`);
    }
  } catch (err) {
    console.error('[FarmWithNASA] Boot initialization failed:', err);
    if (bootEl) {
      bootEl.innerHTML = `
        <div class="card" style="max-width:440px;padding:20px;text-align:center">
          <div style="font-size:2rem;margin-bottom:8px">⚠️</div>
          <strong>${L === 'vi' ? 'Không thể tải dữ liệu khởi động' : 'Failed to Load Startup Data'}</strong>
          <p class="muted" style="font-size:0.84rem;margin:8px 0">${escapeHtml(err?.message || 'Network or dataset error (HTTP 503/timeout)')}</p>
          <button type="button" id="btn-boot-retry" class="btn-primary">${L === 'vi' ? '🔄 Thử lại' : '🔄 Retry'}</button>
        </div>
      `;
      const retryBtn = document.getElementById('btn-boot-retry');
      if (retryBtn) retryBtn.onclick = () => init();
    }
    return;
  }

  populateStartYears();
  initSetupMap();
  bindEvents();
  initAuthGate();
  if (bootEl) bootEl.remove();
  if (!state.isDemoMode) {
    showScreen('setup');
    renderSetup();
  }

  attachAutoAnimate([
    'passport-kpis',
    'setup-rec-box',
    'station-buttons',
    'modal-body',
    'farm-hud',
    'weekly-decision-panel',
    'nasa-sat-panel',
  ]).then((fn) => { state.autoAnimate = fn; });
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function copyTextSafe(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      return false;
    }
  }
  return false;
}

function buildFreshFarmState(station, dailyRows, startIdx = 0, selectedCropId = null) {
  const safeIdx = Math.max(0, Math.min(startIdx, dailyRows.length - 1));
  const firstRow = dailyRows[safeIdx];
  const isSmall = state.scaleMode === 'smallholder';
  const grid = createInitialGrid(station, state.scaleMode);
  const totalHa = isSmall ? 1.8 : 57;

  const carry = state.dynastyCarryOver;
  const campStage = state.gameMode === 'campaign' ? getCampaignStageById(state.activeCampaignStageId) : null;
  const ov = campStage?.startOverrides || null;

  // Start with all 9 plots EMPTY — player chooses 1 crop inside the game to sow all 9 plots!
  grid.forEach((t, idx) => {
    if (isSmall) t.areaHa = 0.2;
    t.cropId = null;
    t.gdd = 0;
    t.stage = 'empty';
    t.yieldHealth = 1.0;
    t.pestWarning = Boolean(ov && ov.pestPlotIdx === idx);
    if (ov) {
      if (Number.isFinite(ov.initialMoisture)) t.moisture = ov.initialMoisture;
      if (Number.isFinite(ov.initialSom)) t.som = ov.initialSom;
    }
    if (carry) {
      t.som = Math.max(25, Math.min(100, Math.round(carry.avgSom ?? 82)));
      t.hasMulch = Boolean(carry.farmUpgrades?.hasMulch);
      t.hasLevee = Boolean(carry.farmUpgrades?.hasLevee);
      t.hasBarnCooler = Boolean(carry.barnUpgrades?.hasCooler);
    }
  });

  const baseCoins = ov?.coins ?? (isSmall ? 420 : 500);
  const startCoins = carry ? Math.max(320, Math.round(carry.coins ?? baseCoins)) : baseCoins;
  const startWater = ov?.waterBudgetM3 ?? (isSmall ? 450 : 900);
  const starterBarns = Array.isArray(carry?.barns)
    ? carry.barns.map((b) => ({ ...b }))
    : (ov?.starterLivestockId ? [{ livestockId: ov.starterLivestockId, health: 0.95 }] : []);
  const startAnimalsOutside = Boolean(ov?.animalsOutside);

  return {
    lang: state.lang,
    station,
    scaleMode: state.scaleMode,
    gameMode: state.gameMode,
    campaignStageId: state.gameMode === 'campaign' ? state.activeCampaignStageId : null,
    dynastyStreak: carry ? (carry.dynastyStreak || 1) : 1,
    previousCropId: carry ? (carry.previousCropId || null) : null,
    dailyRows,
    dayIdx: safeIdx,
    dateStr: firstRow[0],
    selectedCropId: selectedCropId || null,
    runId: `run_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    seasonOutcomeRecorded: false,
    satCheckedCount: 0,
    groundTruthCount: 0,
    emptyWeekWarned: false,
    coins: startCoins,
    waterTankPct: 75,
    waterBudgetM3: startWater,
    currentWeek: 1,
    totalWeeks: 7,
    weeklyNdviHistory: [0.18],
    weeklyDecisionLog: [],
    lastWeekReview: null,
    irrigLevel: 1,
    hasSatStation: false,
    waterScore: 100,
    envScore: 100,
    totalUnlockedHa: totalHa,
    harvestedCount: 0,
    plantedCountTotal: 0,
    totalHarvestedTonHa: 0,
    totalIrrigMmUsed: 0,
    totalNLeachedKg: 0,
    trapsAvoided: 0,
    antiSoftlockReady: false,
    animalsOutside: startAnimalsOutside,
    farmUpgrades: carry?.farmUpgrades ? { ...carry.farmUpgrades } : { hasMulch: false, hasLevee: false },
    meadowFlowers: Array.isArray(carry?.meadowFlowers) ? [...carry.meadowFlowers] : [],
    barns: starterBarns,
    barnUpgrades: carry?.barnUpgrades ? { ...carry.barnUpgrades } : { hasCooler: false, hasAutoFeeder: false, hasStormRoof: false },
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
      ws2m: Number.isFinite(firstRow[8]) ? firstRow[8] : (station.climatology?.ws2m_annual_ms ?? 2.2),
      solarMj: Number.isFinite(firstRow[9]) ? firstRow[9] : 18.0,
      thi: computeTHI(firstRow[1], firstRow[5]),
    },
    alerts: [
      {
        type: 'welcome',
        text: campStage
          ? `${campStage.badgeIcon} ${campStage.title[state.lang]}: ${campStage.brief[state.lang]}`
          : carry
            ? (state.lang === 'vi'
                ? `📅 Luân canh Năm thứ ${carry.dynastyStreak} (${state.startYear}): Đã giữ nguyên Mùn đất SOM ${Math.round(carry.avgSom)}%, ${startCoins} Xu, công trình 3D & vật nuôi! Hãy chọn giống luân canh khác vụ trước để phục hồi đất.`
                : `📅 Rotation Year #${carry.dynastyStreak} (${state.startYear}): Carried over ${Math.round(carry.avgSom)}% SOM, ${startCoins} Coins, 3D structures & livestock! Rotate crops to boost soil carbon.`)
            : (state.lang === 'vi'
                ? '🌱 Nông trại đã sẵn sàng! Hãy bấm "🌱 Chọn giống cây" bên trái để gieo đồng loạt cho cả 9 thửa ruộng.'
                : '🌱 Farm ready! Click "🌱 Choose Crop" on the left to sow all 9 plots together.'),
      },
    ],
  };
}

function saveUserProgress() {
  if (!state.currentUser || state.isDemoMode) return true;
  try {
    const key = `farm_with_nasa_user_${state.currentUser}`;
    const existing = JSON.parse(localStorage.getItem(key) || '{}');
    const isCustomStation = Boolean(state.farm?.station?.id?.startsWith('custom_') || state.farm?.station?.isLiveDaily);
    const payload = {
      ...existing,
      username: state.currentUser,
      unlockedWorldCells: [...state.unlockedWorldCells],
      selectedStationId: state.selectedStation?.id || null,
      startYear: state.startYear,
      gameMode: state.gameMode,
      scaleMode: state.scaleMode,
      activeCampaignStageId: state.activeCampaignStageId,
      farmSnapshot: state.farm
        ? {
            stationId: state.farm.station.id,
            stationMeta: isCustomStation ? state.farm.station : null,
            gameMode: state.farm.gameMode || state.gameMode,
            scaleMode: state.farm.scaleMode || state.scaleMode,
            campaignStageId: state.farm.campaignStageId ?? null,
            dynastyStreak: state.farm.dynastyStreak ?? 1,
            previousCropId: state.farm.previousCropId ?? null,
            selectedCropId: state.farm.selectedCropId,
            runId: state.farm.runId || null,
            seasonOutcomeRecorded: Boolean(state.farm.seasonOutcomeRecorded),
            satCheckedCount: state.farm.satCheckedCount ?? 0,
            groundTruthCount: state.farm.groundTruthCount ?? 0,
            dayIdx: state.farm.dayIdx,
            dateStr: state.farm.dateStr,
            coins: state.farm.coins,
            waterBudgetM3: state.farm.waterBudgetM3,
            currentWeek: state.farm.currentWeek,
            totalWeeks: state.farm.totalWeeks,
            weeklyNdviHistory: state.farm.weeklyNdviHistory,
            weeklyDecisionLog: state.farm.weeklyDecisionLog,
            lastWeekReview: state.farm.lastWeekReview,
            waterScore: state.farm.waterScore,
            envScore: state.farm.envScore,
            irrigLevel: state.farm.irrigLevel,
            totalUnlockedHa: state.farm.totalUnlockedHa,
            harvestedCount: state.farm.harvestedCount,
            plantedCountTotal: state.farm.plantedCountTotal,
            totalHarvestedTonHa: state.farm.totalHarvestedTonHa,
            totalIrrigMmUsed: state.farm.totalIrrigMmUsed,
            totalNLeachedKg: state.farm.totalNLeachedKg,
            trapsAvoided: state.farm.trapsAvoided,
            hasSatStation: state.farm.hasSatStation,
            animalsOutside: state.farm.animalsOutside,
            farmUpgrades: state.farm.farmUpgrades,
            meadowFlowers: state.farm.meadowFlowers,
            grid: state.farm.grid,
            barns: state.farm.barns,
            barnUpgrades: state.farm.barnUpgrades,
            lastObs: state.farm.lastObs || null,
          }
        : existing.farmSnapshot || null,
      savedAt: Date.now(),
    };
    localStorage.setItem(key, JSON.stringify(payload));
    return true;
  } catch (err) {
    console.warn('[FarmWithNASA] Failed to save user progress:', err);
    return false;
  }
}

function restoreCustomStationDaily(snap) {
  if (!snap?.stationId) return null;
  if (state.dailyStations[snap.stationId]) return state.dailyStations[snap.stationId];
  const meta = snap.stationMeta;
  if (snap.stationId.startsWith('custom_') && meta) {
    const yr = String(snap.dateStr || '').slice(0, 4) || state.startYear || '2018';
    const latR = Number(Number(meta.lat).toFixed(2));
    const lonR = Number(Number(meta.lon).toFixed(2));
    try {
      const cachedDaily = localStorage.getItem(`farm_nasa_daily_${latR}_${lonR}_${yr}`);
      if (cachedDaily) {
        const rows = JSON.parse(cachedDaily);
        if (Array.isArray(rows) && rows.length > 0) {
          state.dailyStations[snap.stationId] = rows;
          return rows;
        }
      }
    } catch (_) {}
  }
  if (meta?.twinStationId && state.dailyStations[meta.twinStationId]) {
    state.dailyStations[snap.stationId] = state.dailyStations[meta.twinStationId];
    return state.dailyStations[snap.stationId];
  }
  return null;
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
    if (data.gameMode) state.gameMode = data.gameMode;
    if (data.scaleMode) state.scaleMode = data.scaleMode;
    if (data.activeCampaignStageId) state.activeCampaignStageId = data.activeCampaignStageId;
    if (data.selectedStationId) {
      const found = state.regions.find((r) => r.id === data.selectedStationId);
      if (found) state.selectedStation = found;
    }
    const snap = data.farmSnapshot;
    if (snap) {
      if (snap.gameMode) state.gameMode = snap.gameMode;
      if (snap.scaleMode) state.scaleMode = snap.scaleMode;
      if (snap.campaignStageId) state.activeCampaignStageId = snap.campaignStageId;
      const rows = restoreCustomStationDaily(snap) || state.dailyStations[snap.stationId];
      const st = snap.stationMeta || state.regions.find((r) => r.id === snap.stationId) || state.selectedStation;
      if (rows && st) {
        state.selectedStation = st;
        const farm = buildFreshFarmState(st, rows, snap.dayIdx || 0, snap.selectedCropId || null);
        farm.gameMode = snap.gameMode || state.gameMode;
        farm.scaleMode = snap.scaleMode || state.scaleMode;
        farm.campaignStageId = snap.campaignStageId ?? null;
        farm.dynastyStreak = snap.dynastyStreak ?? 1;
        farm.previousCropId = snap.previousCropId ?? null;
        farm.selectedCropId = snap.selectedCropId || null;
        farm.runId = snap.runId || farm.runId;
        farm.seasonOutcomeRecorded = Boolean(snap.seasonOutcomeRecorded);
        farm.satCheckedCount = snap.satCheckedCount ?? 0;
        farm.groundTruthCount = snap.groundTruthCount ?? 0;
        farm.coins = snap.coins ?? farm.coins;
        farm.waterBudgetM3 = snap.waterBudgetM3 ?? farm.waterBudgetM3;
        farm.currentWeek = snap.currentWeek ?? 1;
        farm.totalWeeks = snap.totalWeeks ?? farm.totalWeeks;
        if (Array.isArray(snap.weeklyNdviHistory) && snap.weeklyNdviHistory.length) {
          farm.weeklyNdviHistory = snap.weeklyNdviHistory;
        }
        if (Array.isArray(snap.weeklyDecisionLog)) farm.weeklyDecisionLog = snap.weeklyDecisionLog;
        if (snap.lastWeekReview) farm.lastWeekReview = snap.lastWeekReview;
        farm.waterScore = snap.waterScore ?? 100;
        farm.envScore = snap.envScore ?? 100;
        farm.irrigLevel = snap.irrigLevel ?? farm.irrigLevel;
        farm.totalUnlockedHa = snap.totalUnlockedHa ?? farm.totalUnlockedHa;
        farm.harvestedCount = snap.harvestedCount ?? 0;
        farm.plantedCountTotal = snap.plantedCountTotal ?? 9;
        farm.totalHarvestedTonHa = snap.totalHarvestedTonHa ?? 0;
        farm.totalIrrigMmUsed = snap.totalIrrigMmUsed ?? 0;
        farm.totalNLeachedKg = snap.totalNLeachedKg ?? 0;
        farm.trapsAvoided = snap.trapsAvoided ?? 0;
        farm.hasSatStation = Boolean(snap.hasSatStation);
        farm.animalsOutside = Boolean(snap.animalsOutside);
        if (snap.farmUpgrades) farm.farmUpgrades = snap.farmUpgrades;
        if (Array.isArray(snap.meadowFlowers)) farm.meadowFlowers = snap.meadowFlowers;
        if (Array.isArray(snap.grid) && snap.grid.length === farm.grid.length) farm.grid = snap.grid;
        if (Array.isArray(snap.barns)) farm.barns = snap.barns;
        if (snap.barnUpgrades) farm.barnUpgrades = snap.barnUpgrades;
        if (snap.lastObs) farm.lastObs = snap.lastObs;
        if (farm.currentWeek > farm.totalWeeks) {
          return false;
        }
        state.farm = farm;
        return true;
      }
    }
  } catch (err) {
    console.warn('[FarmWithNASA] Failed to load saved user progress:', err);
  }
  return false;
}

async function startQuickDemoSession() {
  state.currentUser = 'demo';
  state.isDemoMode = true;
  state.gameMode = 'demo';
  state.selectedStation = state.regions[0];
  state.selectedSetupCropId = 'rice';
  state.startYear = '2018';
  await startFarmGame({ resumeSaved: false });
  state.farm.selectedCropId = 'rice';
  state.farm.totalWeeks = 8;
  state.farm.plantedCountTotal = 9;
  state.farm.currentWeek = 7;
  state.farm.weeklyNdviHistory = [0.24, 0.36, 0.48, 0.59, 0.68, 0.74, 0.78];
  state.farm.weeklyDecisionLog = [
    { week: 1, irrigate: false, irrigMm: 0, fertilizer: 'organic', coolLivestock: true, activeAction: true, predRain7d: 52, thi: 78, goodMoves: ['Tận dụng mưa GPM'], mistakes: [] },
    { week: 2, irrigate: false, irrigMm: 0, fertilizer: 'none', coolLivestock: true, activeAction: true, predRain7d: 45, thi: 79, goodMoves: ['Giữ đàn trong chuồng khi THI cao'], mistakes: [] },
  ];
  state.farm.lastWeekReview = {
    week: 6,
    goodMoves: [state.lang === 'vi'
      ? (state.uiMode === 'kid' ? '✅ Tận dụng mưa tốt, giữ được nhiều nước!' : '✅ Tận dụng mưa GPM tốt, giữ Quỹ nước ổn định!')
      : '✅ Used rain wisely to protect Water Budget!'],
    mistakes: [state.lang === 'vi'
      ? (state.uiMode === 'kid' ? '⚠️ Thửa #6 có dấu hiệu sâu/khô — bấm Soi cây xanh rồi Ra ruộng kiểm tra nhé!' : '⚠️ Thửa #6 xuất hiện đốm vàng cục bộ — bật 🌿 NDVI + HLS 30 m để soi và bấm 🔍 Thăm đồng!')
      : '⚠️ Plot #6 has localized stress — toggle Plant Health & check field!'],
  };
  state.farm.barns = [
    { id: 'demo_cow', livestockId: 'dairy_cow', hasCooler: false, health: 1.0 },
    { id: 'demo_duck', livestockId: 'duck', hasCooler: false, health: 1.0 },
  ];
  state.farm.animalsOutside = true;
  if (state.farmCanvas) state.farmCanvas.setAnimalsOutside(true);
  state.farm.grid.forEach((t, i) => {
    t.cropId = 'rice';
    t.gdd = 1240;
    t.stage = 'flowering';
    t.moisture = i === 4 ? 36 : 58;
    t.pestWarning = i === 5;
  });
  state.farm.alerts.unshift({
    type: 'demo',
    text: state.lang === 'vi'
      ? (state.uiMode === 'kid'
          ? '⚡ Lúa sắp chín! Hãy soi vệ tinh, kiểm tra sâu rồi bấm Kết thúc tuần nhé!'
          : '⚡ Chơi thử nhanh: Bật 🌿 NDVI + HLS 30m, Thăm đồng rồi Kết thúc tuần!')
      : '⚡ Quick Demo: Check satellite, inspect pests, then End Week to harvest!',
  });
  renderFarmScreen();
}

function initAuthGate() {
  // Zero-login-wall: enter directly into Step 1 (or Quick Demo if ?demo=1), with automatic guest Auto-Save!
  const isQuickDemo = new URLSearchParams(window.location.search).get('demo') === '1';
  if (!isQuickDemo) {
    state.currentUser = 'guest_v2';
  }
  if (isQuickDemo) {
    startQuickDemoSession();
    return;
  }

  state.currentUser = 'local_player';
  state.isDemoMode = false;
  renderSetup();
}

function populateStartYears() {
  const sel = document.getElementById('start-year-select');
  sel.innerHTML = '';
  for (let y = 2016; y <= 2024; y++) {
    const opt = document.createElement('option');
    opt.value = String(y);
    const badge = state.lang === 'vi' ? ' (Mùa vụ chuẩn)' : ' (Standard Season)';
    opt.textContent = `${y}-01-01${y === 2018 ? badge : ''}`;
    if (String(y) === String(state.startYear)) opt.selected = true;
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

function pointInPolygon(lat, lon, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i][0], xi = poly[i][1];
    const yj = poly[j][0], xj = poly[j][1];
    const intersect = ((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function isLandCoordinate(lat, lon) {
  return WORLD_CONTINENTS_POLYGONS.some((poly) => pointInPolygon(lat, lon, poly));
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

const WORLD_CONTINENTS_POLYGONS = [
  // North America
  [[70,-162],[70,-130],[60,-95],[62,-64],[45,-53],[40,-73],[25,-80],[30,-89],[19,-96],[15,-84],[8,-77],[15,-92],[23,-106],[32,-117],[49,-125],[60,-148],[66,-166]],
  // Greenland
  [[60,-44],[70,-22],[81,-20],[82,-52],[72,-56]],
  // South America
  [[11,-75],[10,-62],[5,-52],[-5,-35],[-23,-41],[-35,-54],[-54,-68],[-42,-74],[-18,-71],[-5,-81],[5,-77]],
  // Europe
  [[36,-9],[43,-9],[48,-4],[54,8],[59,5],[70,28],[66,40],[55,38],[46,38],[41,29],[38,23],[45,13],[43,5],[36,-5]],
  // UK & Ireland
  [[50,-5],[58,-6],[58,-2],[51,1]],
  // Africa
  [[35,-6],[37,10],[31,32],[20,38],[12,44],[11,51],[2,45],[-10,40],[-26,33],[-34,20],[-18,12],[-5,12],[5,2],[5,-8],[15,-17],[28,-13]],
  // Madagascar
  [[-12,49],[-25,47],[-25,44],[-15,46]],
  // Asia Mainland + India + Indochina/Vietnam
  [[41,29],[46,40],[56,60],[68,70],[73,105],[68,140],[62,165],[52,141],[40,129],[35,126],[38,121],[30,122],[22,114],[20,106],[16,108],[9,105],[13,100],[2,103],[8,98],[16,97],[22,90],[15,80],[8,77],[22,69],[25,62],[30,48],[13,44],[28,35],[36,36]],
  // Japan
  [[31,130],[36,140],[44,145],[43,140],[35,135]],
  // Philippines
  [[18,121],[14,124],[7,126],[8,122],[14,120]],
  // Indonesia (Sumatra, Java, Borneo, Sulawesi)
  [[5,95],[-6,105],[-8,115],[-6,106]],
  [[6,117],[1,119],[-3,115],[1,109]],
  // Australia
  [[-12,130],[-12,142],[-20,149],[-37,150],[-38,140],[-32,132],[-35,116],[-22,114]],
  // New Zealand
  [[-35,173],[-41,175],[-46,168],[-42,171]],
];

function initSetupMap() {
  if (typeof L === 'undefined') return;
  const worldBounds = [[-82, -180], [84, 180]];
  state.setupMap = L.map('setup-map', {
    minZoom: 2,
    maxZoom: 18,
    maxBounds: worldBounds,
    maxBoundsViscosity: 1.0,
    worldCopyJump: false,
  }).setView([16, 20], 2);

  const canvasRenderer = L.canvas({ padding: 0.25 });

  // Hidden offline-only underlay strictly BELOW tilePane (z-index 150 < tilePane 200):
  // 100% invisible when online (covered by opaque Esri satellite tiles), visible only if completely offline!
  const offlinePane = state.setupMap.createPane('offlineContinentsPane');
  offlinePane.style.zIndex = '150';
  offlinePane.style.pointerEvents = 'none';
  const offlineRenderer = L.canvas({ pane: 'offlineContinentsPane', padding: 0.25 });
  WORLD_CONTINENTS_POLYGONS.forEach((coords) => {
    L.polygon(coords, {
      pane: 'offlineContinentsPane',
      renderer: offlineRenderer,
      color: '#3b82f6',
      weight: 1,
      fillColor: '#34d399',
      fillOpacity: 0.45,
      interactive: false,
    }).addTo(state.setupMap);
  });

  // Real high-resolution Satellite World Imagery (zoom 2 = full Earth, zoom 17-18 = real houses & farm fields!)
  const esriSat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles © Esri — World Imagery',
    noWrap: true,
    bounds: worldBounds,
    maxZoom: 18,
  }).addTo(state.setupMap);

  // Crisp country/city labels overlay on top of satellite imagery
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
    noWrap: true,
    bounds: worldBounds,
    maxZoom: 18,
    pane: 'overlayPane',
  }).addTo(state.setupMap);

  // Optional Street Map layer switcher
  const osmStreet = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© OpenStreetMap',
    noWrap: true,
    bounds: worldBounds,
    maxZoom: 18,
  });
  L.control.layers(
    { '🛰️ Vệ tinh thực tế': esriSat, '🗺️ Bản đồ đường': osmStreet },
    null,
    { position: 'topright', collapsed: true },
  ).addTo(state.setupMap);

  const gridLayer = L.layerGroup().addTo(state.setupMap);
  const drawWorldGrid = () => {
    gridLayer.clearLayers();
    if (state.selectedStation) {
      L.circleMarker([state.selectedStation.lat, state.selectedStation.lon], {
        radius: 13,
        color: '#facc15',
        weight: 3,
        fillColor: '#facc15',
        fillOpacity: 0.22,
        interactive: false,
      }).addTo(gridLayer);
    }
    const zoom = state.setupMap.getZoom();
    // Show vivid 5-Climate-Zone color regions right on the world map (zoom 2..7), then clear at zoom >= 8 to see real houses & fields!
    if (zoom >= 8) return;

    const step = zoom >= 6 ? 1 : zoom >= 4 ? 5 : 8;
    const b = state.setupMap.getBounds();
    const minLat = Math.max(-56, Math.floor(b.getSouth() / step) * step);
    const maxLat = Math.min(72, Math.ceil(b.getNorth() / step) * step);
    const minLon = Math.max(-180, Math.floor(b.getWest() / step) * step);
    const maxLon = Math.min(180, Math.ceil(b.getEast() / step) * step);
    if (((maxLat - minLat) / step) * ((maxLon - minLon) / step) > 900) return;

    const selLat = state.selectedStation?.lat;
    const selLon = state.selectedStation?.lon;
    const isCampaign = state.gameMode === 'campaign';
    const prof = isCampaign ? loadPlayerProfile() : null;
    const completedIds = prof?.completedCampaignStages || [];
    const groupToStage = { 1: 1, 4: 2, 2: 3, 5: 4, 3: 5 };

    for (let lat = minLat; lat < maxLat; lat += step) {
      for (let lon = minLon; lon < maxLon; lon += step) {
        const cLat = lat + step / 2;
        const cLon = lon + step / 2;
        if (!isLandCoordinate(cLat, cLon)) continue;
        const grp = estimateCellClimateGroup(cLat, cLon);
        const baseCol = CLIMATE_COLORS[grp] || '#38bdf8';
        const isSel = selLat >= lat && selLat < lat + step && selLon >= lon && selLon < lon + step;

        let fillCol = baseCol;
        let strokeCol = isSel ? '#facc15' : baseCol;
        let fillOp = isSel ? 0.56 : 0.36;
        let weight = isSel ? 2.4 : 0.4;

        if (isCampaign) {
          const stgNum = groupToStage[grp] || 1;
          const stgObj = CAMPAIGN_STAGES[stgNum - 1];
          const isConquered = stgObj && completedIds.includes(stgObj.id);
          const isUnlocked = isCampaignStageUnlocked(stgNum, completedIds);
          if (isConquered) {
            fillCol = baseCol;
            strokeCol = '#facc15';
            fillOp = 0.62;
            weight = 1.2;
          } else if (isUnlocked) {
            fillCol = baseCol;
            fillOp = isSel ? 0.56 : 0.40;
          } else {
            // Locked / unconquered region dimmed dark!
            fillCol = '#0f172a';
            strokeCol = '#334155';
            fillOp = 0.58;
            weight = 0.4;
          }
        } else if (state.selectedClimateTab) {
          const isTabMatch = grp === state.selectedClimateTab;
          fillOp = isSel ? 0.58 : isTabMatch ? 0.46 : 0.16;
        }

        const CLIMATE_ZONE_TAGS = {
          1: { code: 'G1', icon: '🌧️', vi: 'Nhiệt đới ẩm', en: 'Tropical Wet' },
          2: { code: 'G2', icon: '☀️', vi: 'Xavan · Bán khô', en: 'Savanna & Semi-Arid' },
          3: { code: 'G3', icon: '🏜️', vi: 'Khô hạn', en: 'Dryland' },
          4: { code: 'G4', icon: '🍇', vi: 'Ôn đới · ĐTH', en: 'Temperate & Med.' },
          5: { code: 'G5', icon: '❄️', vi: 'Lục địa lạnh', en: 'Cold Continental' },
        };
        const zInfo = CLIMATE_ZONE_TAGS[grp] || CLIMATE_ZONE_TAGS[1];
        const rect = L.rectangle([[lat, lon], [lat + step, lon + step]], {
          renderer: canvasRenderer,
          color: strokeCol,
          weight,
          fillColor: fillCol,
          fillOpacity: fillOp,
        }).addTo(gridLayer);
        rect.bindTooltip(`${zInfo.icon} [${zInfo.code}] ${state.lang === 'vi' ? zInfo.vi : zInfo.en}`, {
          sticky: true,
          direction: 'top',
          opacity: 0.9,
        });
        rect.on('click', () => {
          if (isCampaign) return;
          loadCustomCoordinate(cLat, cLon);
        });
      }
    }

    // In Campaign Mode, render glowing trophies (🏆) on conquered stages and locks (🔒) on locked stages
    if (isCampaign) {
      CAMPAIGN_STAGES.forEach((stg) => {
        const reg = state.regions.find((x) => x.id === stg.stationId);
        if (!reg) return;
        const isDone = completedIds.includes(stg.id);
        const isUnlocked = isCampaignStageUnlocked(stg.stageNum, completedIds);
        const isCur = state.activeCampaignStageId === stg.id;
        const iconHtml = isDone
          ? `<div class="map-camp-pin conquered" title="${stg.title[state.lang]}">${stg.badgeIcon}🏆</div>`
          : isUnlocked
            ? `<div class="map-camp-pin unlocked ${isCur ? 'current' : ''}" title="${stg.title[state.lang]}">${stg.badgeIcon}</div>`
            : `<div class="map-camp-pin locked" title="${stg.title[state.lang]}">🔒</div>`;
        const m = L.marker([reg.lat, reg.lon], {
          icon: L.divIcon({ className: 'map-camp-divicon', html: iconHtml, iconSize: [34, 34], iconAnchor: [17, 17] }),
        }).addTo(gridLayer);
        m.on('click', () => {
          if (!isUnlocked) {
            alert(state.lang === 'vi'
              ? `🔒 Hãy vượt qua Màn ${stg.stageNum - 1} trước để mở khóa & thắp sáng ${stg.title.vi}!`
              : `🔒 Complete Stage ${stg.stageNum - 1} first to unlock & light up ${stg.title.en}!`);
            return;
          }
          applyCampaignStageSelection(stg.id);
        });
      });
    }
  };
  state.setupMap.on('click', (e) => {
    const lat = e.latlng.lat;
    const lon = e.latlng.lng;
    if (!isLandCoordinate(lat, lon)) {
      alert(state.lang === 'vi'
        ? '🌊 Vùng biển/đại dương không thể trồng cây — hãy bấm vào vùng đất liền hoặc 1 trong 10 trạm mẫu bên dưới!'
        : '🌊 Ocean areas cannot be farmed — click any landmass or pick 1 of 10 stations below!');
      return;
    }
    loadCustomCoordinate(lat, lon);
  });
  state.setupMap.on('zoomend moveend', drawWorldGrid);
  state.drawSetupGrid = drawWorldGrid;
  drawWorldGrid();

  state.stationMarkers = [];
  state.regions.forEach((r) => {
    const col = CLIMATE_COLORS[r.climate_group] || '#38bdf8';
    const mk = L.circleMarker([r.lat, r.lon], {
      radius: 8,
      color: '#ffffff',
      weight: 2.5,
      fillColor: col,
      fillOpacity: 0.96,
    })
      .addTo(state.setupMap)
      .bindTooltip(`${r.name[state.lang]}`, { direction: 'top', offset: [0, -8] })
      .on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        state.selectedStation = r;
        state.isFreeCoord = false;
        state.selectedSetupCropId = null;
        renderSetup();
      });
    state.stationMarkers.push({ marker: mk, region: r });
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

    // Offline continents fallback pane below tilePane (150 < 200) so coastlines always appear even if tiles fail
    const offlinePane = state.tabletMap.createPane('tabletOfflinePane');
    offlinePane.style.zIndex = '150';
    offlinePane.style.pointerEvents = 'none';
    const offlineRenderer = L.canvas({ pane: 'tabletOfflinePane', padding: 0.25 });
    WORLD_CONTINENTS_POLYGONS.forEach((coords) => {
      L.polygon(coords, {
        pane: 'tabletOfflinePane',
        renderer: offlineRenderer,
        color: '#38bdf8',
        weight: 1,
        fillColor: '#1e3a5f',
        fillOpacity: 0.72,
        interactive: false,
      }).addTo(state.tabletMap);
    });

    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: '© Esri',
      noWrap: true,
      bounds: worldBounds,
      maxZoom: 13,
    }).addTo(state.tabletMap);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', {
      noWrap: true,
      bounds: worldBounds,
      maxZoom: 13,
      pane: 'overlayPane',
    }).addTo(state.tabletMap);

    state.tabletCanvas = L.canvas({ padding: 0.25 });
    state.tabletGridLayer = L.layerGroup().addTo(state.tabletMap);
    state.tabletMap.on('zoomend moveend', () => {
      if (!state.gibsUsingLive) drawTabletWorldColors();
    });
  }
  updateTabletMapLayer();
}

function drawTabletWorldColors() {
  if (!state.tabletMap || !state.tabletGridLayer || typeof L === 'undefined') return;
  state.tabletGridLayer.clearLayers();
  const zoom = state.tabletMap.getZoom();
  const cellStep = zoom >= 8 ? 0.5 : zoom >= 6 ? 2 : zoom >= 4 ? 5 : 10;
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
  if (state.tabletPin) state.tabletMap.removeLayer(state.tabletPin);
  if (state.tabletGridLayer) state.tabletGridLayer.clearLayers();

  const lat0 = state.selectedStation.lat;
  const lon0 = state.selectedStation.lon;
  const effectiveRes = state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel);

  // Stream REAL NASA GIBS WMTS tiles for MODIS NDVI / GPM IMERG / SMAP (with offline canvas fallback!)
  const cfg = GIBS_LAYERS[state.activeLayer] || GIBS_LAYERS.ndvi;
  let dateStr = '2024-08-12';
  if (state.activeLayer !== 'ndvi' && state.farm?.dateStr && state.farm.dateStr.length === 8) {
    const y = state.farm.dateStr.slice(0, 4);
    const m = state.farm.dateStr.slice(4, 6);
    const d = state.farm.dateStr.slice(6, 8);
    dateStr = `${y}-${m}-${d}`;
  }
  const gibsUrl = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${cfg.id}/default/${dateStr}/${cfg.matrix}/{z}/{y}/{x}.png`;
  let fallbackTriggered = false;
  state.gibsUsingLive = true;
  state.gibsLayer = L.tileLayer(gibsUrl, {
    attribution: 'NASA GIBS / EOSDIS',
    opacity: 0.72,
    maxNativeZoom: cfg.maxNativeZoom,
    maxZoom: 13,
    noWrap: true,
    bounds: [[-82, -180], [82, 180]],
  });
  state.gibsLayer.on('tileerror', () => {
    if (!fallbackTriggered) {
      fallbackTriggered = true;
      state.gibsUsingLive = false;
      drawTabletWorldColors();
    }
  });
  state.gibsLayer.addTo(state.tabletMap);

  state.pixelCircle = L.circle([lat0, lon0], {
    radius: Math.max(25000, effectiveRes * 1.1),
    color: '#0f172a',
    weight: 2,
    fillOpacity: 0.08,
  }).addTo(state.tabletMap);
  state.tabletPin = L.circleMarker([lat0, lon0], {
    renderer: state.tabletCanvas,
    radius: 6,
    color: '#ffffff',
    weight: 2,
    fillColor: '#22c55e',
    fillOpacity: 1,
  }).addTo(state.tabletMap);
  state.tabletMap.setView([lat0, lon0], effectiveRes >= 50000 ? 3 : effectiveRes >= 375 ? 5 : 7);
}

async function loadCustomCoordinate(lat, lon) {
  const latR = Number(lat.toFixed(2));
  const lonR = Number(lon.toFixed(2));
  const yr = String(state.startYear || '2018');
  const cacheKey = `farm_nasa_clim_${latR}_${lonR}`;
  const dailyCacheKey = `farm_nasa_daily_${latR}_${lonR}_${yr}`;
  let clim = null;
  let customDaily = null;
  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) clim = JSON.parse(cached);
    const cachedDaily = localStorage.getItem(dailyCacheKey);
    if (cachedDaily) customDaily = JSON.parse(cachedDaily);
  } catch (err) {
    console.warn('[FarmWithNASA] Cache read skipped for custom coordinate:', err);
  }

  if (!clim) {
    try {
      clim = await fetchLiveNasaPowerClimatology(latR, lonR);
      try {
        localStorage.setItem(cacheKey, JSON.stringify(clim));
      } catch (storageErr) {
        console.warn('[FarmWithNASA] Could not cache climatology:', storageErr);
      }
    } catch (err) {
      console.warn('[FarmWithNASA] Live NASA POWER climatology failed, keeping fallback station:', err);
      alert(state.lang === 'vi'
        ? 'Không gọi được NASA POWER live (lỗi mạng hoặc quá thời gian); hệ thống giữ trạm gần nhất có dữ liệu sẵn.'
        : 'Live NASA POWER unavailable (network error or timeout); keeping nearest bundled station.');
      return;
    }
  }

  // Also fetch REAL daily NASA POWER time series (incl. WS2M & daily solar) + Real DEM elevation/slope!
  const [dailyFetched, demInfo] = await Promise.all([
    customDaily
      ? Promise.resolve(customDaily)
      : (async () => {
          try {
            const rows = await fetchLiveNasaPowerDaily(latR, lonR, yr, clim);
            try {
              localStorage.setItem(dailyCacheKey, JSON.stringify(rows));
            } catch (storageErr) {
              console.warn('[FarmWithNASA] Could not cache daily series:', storageErr);
            }
            return rows;
          } catch (err) {
            console.warn('[FarmWithNASA] Live NASA POWER daily series unavailable, falling back to Climate Twin station:', err);
            return null;
          }
        })(),
    fetchRealElevationAndSlope(latR, lonR),
  ]);
  customDaily = dailyFetched;

  const grp = classifyClimateGroup(clim.t2m_min_month, clim.t2m_max_month, clim.rain_annual_mm);
  const twin = findClimateTwin(clim, state.regions);
  const customId = customDaily ? `custom_${latR}_${lonR}_${yr}` : twin.region.id;
  if (customDaily) {
    state.dailyStations[customId] = customDaily;
  }
  state.isFreeCoord = true;
  state.selectedStation = {
    ...twin.region,
    id: customId,
    twinStationId: twin.region.id,
    isLiveDaily: Boolean(customDaily),
    isLiveDem: Boolean(demInfo),
    elevation_m: demInfo ? demInfo.elevation_m : twin.region.elevation_m,
    slope_deg: demInfo ? demInfo.slope_deg : twin.region.slope_deg,
    season_start_mmdd: latR < 0 ? '1001' : '0301',
    climate_group: grp.group,
    climate_group_name: { en: grp.en, vi: grp.vi },
    name: { en: `Free Farm (${latR}°, ${lonR}°)`, vi: `Tọa độ Tự do (${latR}°, ${lonR}°)` },
    lat: latR,
    lon: lonR,
    climatology: clim,
  };
  renderSetup();
}

function syncTopbarAndStaticLabels() {
  const L = state.lang;
  const isKid = state.uiMode === 'kid';
  const homeLink = document.getElementById('btn-home-link');
  if (homeLink) homeLink.title = L === 'vi' ? 'Trang chủ' : 'Home';
  const uiModeBtn = document.getElementById('btn-ui-mode');
  if (uiModeBtn) {
    uiModeBtn.classList.toggle('expert', !isKid);
    const iconSrc = isKid ? './assets/mode_basic_icon.png?v=20261207d' : './assets/mode_pro_icon.png?v=20261207d';
    const modeLabel = isKid
      ? (L === 'vi' ? 'Cơ bản' : 'Basic')
      : (L === 'vi' ? 'Chuyên nghiệp' : 'Pro Mode');
    uiModeBtn.innerHTML = `<img class="ui-mode-icon" src="${iconSrc}" alt="" aria-hidden="true" /><span>${modeLabel}</span>`;
    uiModeBtn.title = isKid
      ? (L === 'vi' ? 'Đang ở chế độ Cơ bản (gọn gàng, dễ hiểu) — bấm để chuyển sang Chuyên nghiệp' : 'Basic Mode (simple & airy) — click to switch to Pro Mode')
      : (L === 'vi' ? 'Đang ở chế độ Chuyên nghiệp (đầy đủ số liệu NASA) — bấm để chuyển về Cơ bản' : 'Pro Mode (full NASA telemetry) — click to switch to Basic Mode');
  }
  const tutBtn = document.getElementById('btn-tutorial');
  if (tutBtn) tutBtn.textContent = L === 'vi' ? '🎓 Tập chơi' : '🎓 Training';
  const lbBtn = document.getElementById('btn-leaderboard');
  if (lbBtn) lbBtn.textContent = L === 'vi' ? '🏆 Thành tích' : '🏆 Ranks';
  const hbBtn = document.getElementById('btn-handbook');
  if (hbBtn) hbBtn.textContent = L === 'vi' ? '📚 Cẩm nang' : '📚 Guide';
  const dictBtn = document.getElementById('btn-dict');
  if (dictBtn) dictBtn.textContent = L === 'vi' ? '📖 Từ điển' : '📖 Dictionary';
  const limBtn = document.getElementById('btn-limits');
  if (limBtn) limBtn.textContent = L === 'vi' ? '🛰️ Giới hạn Dữ liệu' : '🛰️ Data Limits';
  const langSearch = document.getElementById('lang-search');
  if (langSearch) langSearch.placeholder = L === 'vi' ? 'Tìm ngôn ngữ...' : 'Search language...';

  // Tablet modal static labels
  const tabTitle = document.getElementById('tablet-title');
  if (tabTitle) tabTitle.textContent = L === 'vi' ? '🛰️ MÁY TÍNH BẢNG VỆ TINH NASA' : '🛰️ NASA SATELLITE FARMING TABLET';
  const closeTab = document.getElementById('btn-close-tablet');
  if (closeTab) closeTab.textContent = L === 'vi' ? '✕ Đóng' : '✕ Close';
  const lblLens = document.getElementById('lbl-lens');
  if (lblLens) lblLens.textContent = L === 'vi' ? 'Ống kính độ phân giải:' : 'Resolution Lens:';
  const tabNdvi = document.querySelector('#tablet-layers [data-layer="ndvi"]');
  if (tabNdvi) tabNdvi.textContent = L === 'vi' ? '🌿 Vệ tinh NDVI' : '🌿 GIBS / NDVI';
  const tabGpm = document.querySelector('#tablet-layers [data-layer="gpm"]');
  if (tabGpm) tabGpm.textContent = L === 'vi' ? '🌧️ Mưa GPM' : '🌧️ GPM Rain';
  const tabSmap = document.querySelector('#tablet-layers [data-layer="smap"]');
  if (tabSmap) tabSmap.textContent = L === 'vi' ? '💧 Ẩm đất 0–5cm' : '💧 Surface 0–5cm';
  const gtBtn = document.getElementById('btn-tablet-groundtruth');
  if (gtBtn) gtBtn.textContent = L === 'vi' ? '🔍 Thăm đồng Ô đang chọn (±3% trong 4 ngày)' : '🔍 Ground-Truth Selected Tile (±3% for 4d)';
}

function bindEvents() {
  initLangPicker({
    onSelect: (code) => {
      state.langCode = code;
      state.lang = code === 'vi' ? 'vi' : 'en';
      if (state.stationMarkers) {
        state.stationMarkers.forEach(({ marker, region }) => {
          marker.setTooltipContent(region.name[state.lang]);
        });
      }
      renderSetup();
      if (state.farm) {
        state.farm.lang = state.lang;
        renderFarmScreen();
        if (!document.getElementById('screen-report').classList.contains('hidden')) {
          openReportScreen();
        }
      }
    },
  });
  const uiModeBtn = document.getElementById('btn-ui-mode');
  if (uiModeBtn) {
    uiModeBtn.onclick = () => {
      state.uiMode = state.uiMode === 'kid' ? 'expert' : 'kid';
      try { localStorage.setItem('farm_with_nasa_ui_mode', state.uiMode); } catch (err) { console.warn('[FarmWithNASA] Could not save UI mode:', err); }
      playGameSfx('click');
      renderSetup();
      if (state.farm) {
        renderFarmScreen();
        if (!document.getElementById('screen-report').classList.contains('hidden')) {
          openReportScreen();
        }
      }
    };
  }
  const advToggleBtn = document.getElementById('btn-toggle-setup-adv');
  if (advToggleBtn) {
    advToggleBtn.onclick = () => {
      state.setupAdvOpen = !state.setupAdvOpen;
      playGameSfx('click');
      renderSetup();
    };
  }
  const hbBtn = document.getElementById('btn-handbook');
  if (hbBtn) hbBtn.onclick = () => openHandbookModal('dict');
  document.getElementById('btn-geolocate').onclick = async () => {
    const saved = getSavedSessionLocation();
    if (saved && saved.lat && saved.lon) {
      loadCustomCoordinate(saved.lat, saved.lon);
      return;
    }
    const res = await requestBrowserLocation(true);
    if (res.coords) {
      loadCustomCoordinate(res.coords.lat, res.coords.lon);
    } else {
      alert(res.message[state.lang]);
    }
  };
  document.getElementById('start-year-select').onchange = (e) => { state.startYear = e.target.value; };
  document.querySelectorAll('#mode-picker-row [data-mode]').forEach((b) => {
    b.onclick = () => {
      state.gameMode = b.dataset.mode;
      state.dynastyCarryOver = null;
      if (state.gameMode === 'campaign') {
        applyCampaignStageSelection(state.activeCampaignStageId);
      } else {
        renderSetup();
      }
    };
  });
  const tutBtn = document.getElementById('btn-tutorial');
  if (tutBtn) tutBtn.onclick = openTutorialModal;
  const lbBtn = document.getElementById('btn-leaderboard');
  if (lbBtn) lbBtn.onclick = openProfileLeaderboardModal;
  document.querySelectorAll('#scale-picker-row [data-scale]').forEach((b) => {
    b.onclick = () => {
      state.scaleMode = b.dataset.scale;
      renderSetup();
    };
  });
  document.getElementById('btn-start-game').onclick = () => {
    if (state.gameMode === 'demo') {
      startQuickDemoSession();
      return;
    }
    state.isDemoMode = false;
    startFarmGame();
  };
  const skipBtn = document.getElementById('btn-smart-skip');
  if (skipBtn) skipBtn.onclick = advanceOneWeek;
  const openTabBtn = document.getElementById('btn-open-tablet');
  if (openTabBtn) openTabBtn.onclick = openTablet;
  const tabletModalEl = document.getElementById('tablet-modal');
  const actionModalEl = document.getElementById('action-modal');
  if (actionModalEl) actionModalEl.setAttribute('aria-labelledby', 'modal-title');
  if (tabletModalEl) tabletModalEl.setAttribute('aria-label', 'NASA Satellite Feed');
  const closeModalsAndRestoreFocus = () => {
    const wasOpen = !actionModalEl.classList.contains('hidden') || !tabletModalEl.classList.contains('hidden');
    actionModalEl.classList.add('hidden');
    tabletModalEl.classList.add('hidden');
    if (wasOpen && window.__lastFocusedBeforeModal && typeof window.__lastFocusedBeforeModal.focus === 'function') {
      try { window.__lastFocusedBeforeModal.focus(); } catch (_) {}
      window.__lastFocusedBeforeModal = null;
    }
  };
  document.getElementById('btn-close-tablet').onclick = closeModalsAndRestoreFocus;
  document.getElementById('btn-close-modal').onclick = closeModalsAndRestoreFocus;
  tabletModalEl.onclick = (e) => { if (e.target === tabletModalEl) closeModalsAndRestoreFocus(); };
  actionModalEl.onclick = (e) => { if (e.target === actionModalEl) closeModalsAndRestoreFocus(); };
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
  const dictBtn = document.getElementById('btn-dict');
  if (dictBtn) dictBtn.onclick = openDictionaryModal;
  const limBtn = document.getElementById('btn-limits');
  if (limBtn) limBtn.onclick = openDataLimitsModal;
  const shareBtn = document.getElementById('btn-share-report');
  if (shareBtn) {
    shareBtn.onclick = async () => {
      const L = state.lang;
      const sust = state.farm ? computeFarmSustainability(state.farm) : { mult: 1 };
      const msg = L === 'vi'
        ? `Farm with NASA — ${state.farm?.station?.name?.vi || ''}: Hệ số bền vững ×${sust.mult}, ${state.farm?.coins || 0} Xu.`
        : `Farm with NASA — ${state.farm?.station?.name?.en || ''}: Sustainability ×${sust.mult}, ${state.farm?.coins || 0} Coins.`;
      const copied = await copyTextSafe(msg);
      if (copied) {
        alert(L === 'vi' ? `✅ Đã sao chép tóm tắt kết quả:\n${msg}` : `✅ Copied season summary:\n${msg}`);
      } else {
        window.prompt(L === 'vi' ? 'Không thể tự động sao chép. Hãy sao chép thủ công:' : 'Clipboard unavailable. Copy manually:', msg);
      }
    };
  }
  const replayBtn = document.getElementById('btn-replay-season');
  if (replayBtn) {
    replayBtn.onclick = () => {
      state.isDemoMode = false;
      startFarmGame({ resumeSaved: false });
    };
  }
  const printBtn = document.getElementById('btn-print-report');
  if (printBtn) {
    printBtn.onclick = () => window.print();
  }
  const nextSeasonBtn = document.getElementById('btn-next-season');
  if (nextSeasonBtn) {
    nextSeasonBtn.onclick = () => {
      const yrNum = Number(state.startYear || 2018);
      if (state.farm && !state.isDemoMode && (state.gameMode === 'dynasty' || yrNum < 2025)) {
        startNextDynastyYear();
        return;
      }
      state.dynastyCarryOver = null;
      state.farm = null;
      showScreen('setup');
      renderSetup();
    };
  }
  const gtTabBtn = document.getElementById('btn-tablet-groundtruth');
  if (gtTabBtn) gtTabBtn.onclick = performGroundTruthing;
  const aiWidget = document.getElementById('ai-farmer-widget');
  if (aiWidget) aiWidget.onclick = openAiFarmerModal;

  document.querySelectorAll('#tablet-layers .layer-btn').forEach((b) => {
    b.onclick = () => {
      state.activeLayer = b.dataset.layer;
      document.querySelectorAll('#tablet-layers .layer-btn').forEach((x) => x.classList.toggle('active', x === b));
      updateTabletMapLayer();
      renderTabletContent();
    };
  });
  document.getElementById('lens-slider').oninput = (e) => {
    state.resLevel = Number(e.target.value);
    updateTabletMapLayer();
    renderTabletContent();
  };
  document.addEventListener('keydown', (e) => {
    const activeModal = !actionModalEl.classList.contains('hidden')
      ? actionModalEl
      : (!tabletModalEl.classList.contains('hidden') ? tabletModalEl : null);
    if (e.code === 'Escape' && activeModal) {
      e.preventDefault();
      closeModalsAndRestoreFocus();
      return;
    }
    // Trap Tab focus inside open modal dialogs (Q18)
    if (e.code === 'Tab' && activeModal) {
      const focusables = [...activeModal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.offsetParent !== null);
      if (focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !activeModal.contains(document.activeElement))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !activeModal.contains(document.activeElement))) {
          e.preventDefault();
          first.focus();
        }
      }
      return;
    }

    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const activeEl = document.activeElement;
    const tag = (activeEl?.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl?.isContentEditable) return;

    const inFarm = !document.getElementById('screen-farm').classList.contains('hidden') && !activeModal;
    if (!inFarm || !state.farm) return;

    // Only allow Space shortcut on non-interactive play surface (Q16)
    const isInteractiveEl = tag === 'BUTTON' || tag === 'A' || activeEl?.getAttribute('role') === 'button';
    if (e.code === 'Space' && !isInteractiveEl) {
      e.preventDefault();
      advanceOneWeek();
      return;
    }
    if (e.key >= '1' && e.key <= '9') {
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < (state.farm.grid?.length || 0)) {
        state.selectedTileIdx = idx;
        renderFarmScreen();
      }
      return;
    }
    if (e.key === 'g' || e.key === 'G') {
      const gtBtn = document.getElementById('dec-gt-btn');
      if (gtBtn) gtBtn.click();
      return;
    }
    if (e.key === 'n' || e.key === 'N') {
      state.viewOverlay = state.viewOverlay === 'ndvi' ? 'natural' : 'ndvi';
      renderFarmScreen();
    }
  });
}

function showScreen(name) {
  ['setup', 'farm', 'report'].forEach((s) => {
    document.getElementById(`screen-${s}`).classList.toggle('hidden', s !== name);
  });
  setAudioTrack(name === 'farm' ? 'farm' : 'ambient');
  if (name === 'setup' && state.setupMap) setTimeout(() => state.setupMap.invalidateSize(), 50);
  if (name === 'farm' && state.farmCanvas) setTimeout(() => state.farmCanvas.resize(), 40);
}

function renderSetup() {
  const L = state.lang;
  const isKid = state.uiMode === 'kid';
  const st = state.selectedStation;
  const clim = st.climatology;
  const grp = classifyClimateGroup(clim.t2m_min_month, clim.t2m_max_month, clim.rain_annual_mm);

  syncTopbarAndStaticLabels();

  document.getElementById('setup-map-title').textContent = isKid
    ? (L === 'vi' ? '📍 Bước 1: Chọn Vùng đất bạn muốn trồng cây' : '📍 Step 1: Pick Where You Want to Farm')
    : (L === 'vi' ? '📍 Chọn Vùng đất & Khảo sát Địa hình NASA' : '📍 Locate Your Farm & Inspect Terrain');
  document.getElementById('btn-geolocate').textContent = L === 'vi' ? '📍 Vị trí của tôi' : '📍 My GPS';
  document.getElementById('passport-title').textContent = isKid
    ? (L === 'vi' ? '🌤️ Thời tiết & Cây dễ trồng' : '🌤️ Weather & Easy Crops')
    : (L === 'vi' ? '🌍 Hộ chiếu Khí hậu & Cây trồng' : '🌍 Climate Passport & Crops');
  document.getElementById('lbl-monthly-rain').textContent = L === 'vi' ? '🌧️ Lượng mưa 12 tháng trong năm (mm/ngày)' : '🌧️ Monthly Rainfall (mm/day)';
  document.getElementById('lbl-start-year').textContent = L === 'vi' ? '📅 Năm dữ liệu NASA:' : '📅 NASA Data Year:';
  populateStartYears();
  const yrSel = document.getElementById('start-year-select');
  if (yrSel) yrSel.value = state.startYear;

  const isSmall = state.scaleMode === 'smallholder';
  const lblScale = document.getElementById('lbl-scale-mode');
  const btnSmall = document.getElementById('btn-scale-small');
  const btnComm = document.getElementById('btn-scale-comm');
  if (lblScale) {
    lblScale.textContent = isKid
      ? (L === 'vi' ? '🏡 Chọn cỡ nông trại của bạn:' : '🏡 Choose Your Farm Size:')
      : (L === 'vi' ? '⚖️ Quy mô Canh tác (Nông hộ nhỏ vs Trang trại lớn):' : '⚖️ Farm Scale (Smallholder vs Commercial):');
  }
  if (btnSmall) {
    btnSmall.textContent = isKid
      ? (L === 'vi' ? '🏡 Vườn nhỏ (Dễ chăm)' : '🏡 Cozy Garden (Easy)')
      : (L === 'vi' ? '👨‍🌾 Nông hộ nhỏ (1.8 ha)' : '👨‍🌾 Smallholder (1.8 ha)');
    btnSmall.classList.toggle('active', isSmall);
  }
  if (btnComm) {
    btnComm.textContent = isKid
      ? (L === 'vi' ? '🚜 Nông trại lớn (Rộng rãi)' : '🚜 Big Farm (Challenge)')
      : (L === 'vi' ? '🚜 Trang trại lớn (57 ha)' : '🚜 Commercial (57 ha)');
    btnComm.classList.toggle('active', !isSmall);
  }
  const scaleNote = document.getElementById('scale-mode-note');
  if (scaleNote) {
    scaleNote.textContent = isKid
      ? (isSmall
          ? (L === 'vi'
              ? '✨ Vườn nhỏ ấm cúng, ít lo trôi phân bón — rất hợp cho người mới tập chơi!'
              : '✨ Cozy small garden with gentle rules — great for beginners!')
          : (L === 'vi'
              ? '🚜 Nông trại rộng lớn có nhiều Xu & Nước hơn, nhưng nhớ cẩn thận khi trời mưa to nhé!'
              : '🚜 Big farm with more Coins & Water, but watch out for heavy rain runoff!'))
      : (isSmall
          ? (L === 'vi'
              ? '• 420 Xu · Quỹ nước 450 m³ · Sai số vệ tinh lưới thô cao hơn → cần Thăm đồng (±3%); phạt ô nhiễm 1.0×.'
              : '• 420 Coins · 450 m³ water · Higher coarse-satellite uncertainty → rely on Ground-Truthing (±3%); 1.0× runoff penalty.')
          : (L === 'vi'
              ? '• 500 Xu · Quỹ nước 900 m³ · Quy mô lớn dễ soi HLS 30 m, nhưng tưới thừa/rửa trôi đạm bị phạt gấp 1.6×.'
              : '• 500 Coins · 900 m³ water · Large scale benefits from HLS 30 m, but over-irrigation/N-runoff penalties are 1.6×.'));
  }

  const advBtn = document.getElementById('btn-toggle-setup-adv');
  const advBox = document.getElementById('setup-advanced-box');
  if (advBtn && advBox) {
    if (isKid) {
      advBtn.classList.remove('hidden');
      advBtn.textContent = state.setupAdvOpen
        ? (L === 'vi' ? '▴ Thu gọn biểu đồ mưa & năm dữ liệu' : '▴ Hide Rainfall Chart & Year')
        : (L === 'vi' ? '📊 Xem thêm biểu đồ mưa 12 tháng & Đổi năm ▾' : '📊 View 12-Month Rain Chart & Data Year ▾');
      advBox.classList.toggle('hidden', !state.setupAdvOpen);
    } else {
      advBtn.classList.add('hidden');
      advBox.classList.remove('hidden');
    }
  }

  document.getElementById('btn-start-game').textContent = state.gameMode === 'demo'
    ? (L === 'vi' ? '⚡ Bắt đầu Chơi thử ngay (1 phút) →' : '⚡ Start Quick Demo (1 Min) →')
    : isKid
      ? (L === 'vi' ? '🚀 Bắt đầu trồng cây ngay! →' : '🚀 Start Farming Now! →')
      : L === 'vi'
        ? `🚀 Vào Nông trại 3D (${isSmall ? '1.8 ha · 420 Xu · 450 m³' : '57 ha · 500 Xu · 900 m³'}) →`
        : `🚀 Enter 3D Farm (${isSmall ? '1.8 ha · 420 Coins · 450 m³' : '57 ha · 500 Coins · 900 m³'}) →`;

  const sGrid = document.getElementById('station-buttons');
  sGrid.innerHTML = '';
  const CLIMATE_TABS = isKid
    ? [
        { g: 1, icon: '🌧️', viTop: 'Mưa nhiều', viSub: 'Ẩm ướt', enTop: 'Wet', enSub: 'Rainy' },
        { g: 2, icon: '☀️', viTop: 'Nắng ấm', viSub: 'Thảo nguyên', enTop: 'Sunny', enSub: 'Savanna' },
        { g: 3, icon: '🏜️', viTop: 'Ít mưa', viSub: 'Khô ráo', enTop: 'Dry', enSub: 'Little Rain' },
        { g: 4, icon: '🍇', viTop: 'Mát mẻ', viSub: 'Ôn hòa', enTop: 'Mild', enSub: 'Pleasant' },
        { g: 5, icon: '❄️', viTop: 'Xứ lạnh', viSub: 'Có mùa đông', enTop: 'Cool', enSub: 'Cold Winter' },
      ]
    : [
        { g: 1, icon: '🌧️', viTop: 'Nhóm 1', viSub: 'Nhiệt đới ẩm', enTop: 'Group 1', enSub: 'Tropical Wet' },
        { g: 2, icon: '☀️', viTop: 'Nhóm 2', viSub: 'Xavan · Bán khô', enTop: 'Group 2', enSub: 'Savanna' },
        { g: 3, icon: '🏜️', viTop: 'Nhóm 3', viSub: 'Khô hạn', enTop: 'Group 3', enSub: 'Dryland' },
        { g: 4, icon: '🍇', viTop: 'Nhóm 4', viSub: 'Ôn đới · ĐTH', enTop: 'Group 4', enSub: 'Temperate' },
        { g: 5, icon: '⛈️', viTop: 'Nhóm 5', viSub: 'Lục địa lạnh', enTop: 'Group 5', enSub: 'Continental' },
      ];
  if (!state.isFreeCoord && state.selectedStation) {
    const sg = state.selectedStation.climate_group;
    if (sg >= 1 && sg <= 5) state.selectedClimateTab = sg;
    else if (sg === 0) state.selectedClimateTab = 3;
  }

  const tabsWrap = document.createElement('div');
  tabsWrap.className = 'climate-group-tabs';
  CLIMATE_TABS.forEach((tab) => {
    const tBtn = document.createElement('button');
    tBtn.type = 'button';
    const isAct = state.selectedClimateTab === tab.g;
    const dotCol = CLIMATE_COLORS[tab.g] || '#38bdf8';
    tBtn.className = `climate-tab-btn ${isAct ? 'active' : ''}`;
    tBtn.style.setProperty('--tab-col', dotCol);
    const topTxt = L === 'vi' ? tab.viTop : tab.enTop;
    const subTxt = L === 'vi' ? tab.viSub : tab.enSub;
    tBtn.innerHTML = `<span>${tab.icon} [G${tab.g}] ${topTxt}</span><span class="ctab-sub">${subTxt}</span>`;
    tBtn.setAttribute('aria-pressed', String(isAct));
    tBtn.onclick = () => {
      state.selectedClimateTab = tab.g;
      const matching = state.regions.filter((r) => r.climate_group === tab.g || (tab.g === 3 && r.climate_group === 0));
      if (matching.length > 0 && (state.isFreeCoord || !matching.some((m) => m.id === state.selectedStation.id))) {
        state.selectedStation = matching[0];
        state.isFreeCoord = false;
        state.selectedSetupCropId = null;
        ensureStationDaily(matching[0].id, state.dailyStations);
        if (state.setupMap) state.setupMap.setView([matching[0].lat, matching[0].lon], 3);
      }
      renderSetup();
    };
    tabsWrap.appendChild(tBtn);
  });
  sGrid.appendChild(tabsWrap);

  const cardsWrap = document.createElement('div');
  cardsWrap.className = 'climate-station-cards';
  const visibleRegions = state.regions.filter(
    (r) => r.climate_group === state.selectedClimateTab || (state.selectedClimateTab === 3 && r.climate_group === 0)
  );
  visibleRegions.forEach((r) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `station-btn ${!state.isFreeCoord && state.selectedStation.id === r.id ? 'active' : ''}`;
    const cDot = CLIMATE_COLORS[r.climate_group] || '#94a3b8';
    const aridTag = r.climate_group === 0
      ? `<span class="warn-txt" style="font-size:0.68rem"> · ${L === 'vi' ? '⚠️ Cực khô (Cần tưới 100%)' : '⚠️ Hyper-Arid'}</span>`
      : '';
    const gTag = `[G${r.climate_group === 0 ? 3 : r.climate_group}]`;
    btn.innerHTML = isKid
      ? `<strong><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${cDot};margin-right:4px" aria-hidden="true"></span>${gTag} ${r.name[L]}</strong>${aridTag}<br/><span class="muted">${r.primary_risk[L]}</span>`
      : `<strong><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${cDot};margin-right:4px" aria-hidden="true"></span>${gTag} ${r.name[L]}</strong>${aridTag}<br/><span class="muted">${r.primary_risk[L]} · ⛰️ ${r.elevation_m}m</span>`;
    btn.onclick = () => {
      state.selectedStation = r;
      state.isFreeCoord = false;
      state.selectedSetupCropId = null;
      ensureStationDaily(r.id, state.dailyStations);
      if (state.setupMap) state.setupMap.setView([r.lat, r.lon], 4);
      renderSetup();
    };
    cardsWrap.appendChild(btn);
  });
  sGrid.appendChild(cardsWrap);
  if (state.drawSetupGrid) state.drawSetupGrid();

  document.getElementById('climate-group-badge').textContent = grp[L];
  const liveDataBadge = state.isFreeCoord
    ? (st.isLiveDaily
        ? (L === 'vi' ? ' · <span class="ok-txt">🛰️ Đã tải chuỗi ngày NASA POWER thật</span>' : ' · <span class="ok-txt">🛰️ Live NASA POWER daily series loaded</span>')
        : (L === 'vi' ? ' · <span class="warn-txt">⚠️ Ngoại tuyến: mượn chuỗi ngày từ trạm tương đồng</span>' : ' · <span class="warn-txt">⚠️ Offline: borrowing daily series from Climate Twin</span>'))
    : (L === 'vi' ? ' · <span class="ok-txt">🛰️ Dữ liệu thật NASA (2006–2025)</span>' : ' · <span class="ok-txt">🛰️ Real NASA Data (2006–2025)</span>');
  const grpBannerEl = document.getElementById('climate-group-banner');
  if (grpBannerEl) {
    grpBannerEl.classList.toggle('hidden', isKid && grp.group !== 0);
    grpBannerEl.innerHTML = grp.group === 0
      ? `<strong class="err-txt">${grp[L]}</strong> — ${L === 'vi' ? 'Vùng này rất khô hạn! Bạn nhớ tưới nước đầy đủ cho cây nhé.' : 'Hyper-arid zone! Remember to irrigate your crops carefully.'}`
      : isKid
        ? `📍 <strong>${st.name[L]}</strong>${liveDataBadge}`
        : `📍 <strong>${st.name[L]}</strong> (${st.lat}°, ${st.lon}°) · ⛰️ ${L === 'vi' ? `Cao ${st.elevation_m} m, dốc ${st.slope_deg}°` : `Elev ${st.elevation_m} m, slope ${st.slope_deg}°`}${liveDataBadge}`;
  }

  const passport = buildClimatePassport(clim, st.elevation_m, st.slope_deg, state.profiles);
  const demTag = st.isLiveDem ? ' (DEM)' : '';
  const kpiEl = document.getElementById('passport-kpis');
  kpiEl.className = isKid ? 'kpi-grid cozy-kpi-row kid-3col' : 'kpi-grid cozy-kpi-row';
  if (isKid) {
    const tempStory = clim.t2m_annual >= 25.5
      ? (L === 'vi' ? '☀️ Nóng ấm' : '☀️ Warm')
      : clim.t2m_annual >= 15
        ? (L === 'vi' ? '🌤️ Mát dịu' : '🌤️ Mild')
        : (L === 'vi' ? '❄️ Se lạnh' : '❄️ Cool');
    const rainStory = clim.rain_annual_mm >= 1400
      ? (L === 'vi' ? '🌧️ Mưa nhiều' : '🌧️ Lots of Rain')
      : clim.rain_annual_mm >= 550
        ? (L === 'vi' ? '🌦️ Mưa vừa' : '🌦️ Moderate Rain')
        : (L === 'vi' ? '🏜️ Rất ít mưa' : '🏜️ Very Dry');
    const landStory = st.slope_deg >= 3.2
      ? (L === 'vi' ? '⛰️ Đồi dốc' : '⛰️ Hilly Slope')
      : st.elevation_m < 35
        ? (L === 'vi' ? '🌾 Đồng bằng thấp' : '🌾 Lowland Plain')
        : (L === 'vi' ? '🏡 Đất bằng phẳng' : '🏡 Flat Land');
    kpiEl.innerHTML = `
      <div class="kpi-card"><span class="muted">🌡️ ${L === 'vi' ? 'Nhiệt độ' : 'Weather'}</span><div class="kpi-val">${tempStory} (${Math.round(clim.t2m_annual)}°C)</div></div>
      <div class="kpi-card"><span class="muted">💧 ${L === 'vi' ? 'Nước mưa' : 'Rainfall'}</span><div class="kpi-val">${rainStory}</div></div>
      <div class="kpi-card"><span class="muted">⛰️ ${L === 'vi' ? 'Mặt đất' : 'Land'}</span><div class="kpi-val">${landStory}</div></div>
    `;
  } else {
    kpiEl.innerHTML = `
      <div class="kpi-card"><span class="muted">🌡️ ${L === 'vi' ? 'Nhiệt độ' : 'Temp Range'}</span><div class="kpi-val">${clim.t2m_min_month}° – ${clim.t2m_max_month}°C</div></div>
      <div class="kpi-card"><span class="muted">🌧️ ${L === 'vi' ? 'Mưa / Gió WS2M' : 'Rain / Wind'}</span><div class="kpi-val">${clim.rain_annual_mm} mm · 💨 ${passport.wsAnn} m/s</div></div>
      <div class="kpi-card"><span class="muted">⛰️ ${L === 'vi' ? 'Địa hình' : 'Terrain'}${demTag}</span><div class="kpi-val">${L === 'vi' ? `Cao ${st.elevation_m}m · Dốc ${st.slope_deg}°` : `${st.elevation_m}m · ${st.slope_deg}°`}</div></div>
      <div class="kpi-card"><span class="muted">⚠️ ${L === 'vi' ? 'Thiên tai chính' : 'Primary Risk'}</span><div class="kpi-val warn-txt">${passport.hazards[0][L]}</div></div>
    `;
  }

  const maxR = Math.max(...clim.rain_monthly_mm_day, 1);
  document.getElementById('monthly-rain-bars').innerHTML = clim.rain_monthly_mm_day
    .map((r, i) => `
      <div class="rain-bar-col" title="${L === 'vi' ? 'Tháng' : 'Month'} ${i + 1}: ${r} ${L === 'vi' ? 'mm/ngày' : 'mm/day'}">
        <div class="bar" style="height:${Math.max(10, Math.round((r / maxR) * 34))}px"></div>
        <span class="rain-bar-lbl">${L === 'vi' ? 'T' : 'M'}${i + 1}</span>
      </div>
    `)
    .join('');

  const twin = findClimateTwin(clim, state.regions, state.isFreeCoord ? null : st.id);
  document.getElementById('climate-twin-box').innerHTML = twin
    ? `🌍 <strong>${L === 'vi' ? 'Khí hậu gần giống nhất' : 'Climate Twin'}:</strong> ${twin.region.name[L]} (${Math.round(twin.similarity * 100)}%)`
    : '';

  const rankedCrops = state.profiles.crops
    .map((c) => ({ crop: c, ...evaluateTerrainCropSuitability(clim, st.elevation_m, st.slope_deg, c, 6) }))
    .sort((a, b) => b.score - a.score);

  const cropCountToShow = isKid ? 3 : 4;
  document.getElementById('setup-rec-box').innerHTML = `
    <div style="font-size:0.75rem;font-weight:800;color:var(--primary);margin-bottom:3px">
      ${isKid
        ? (L === 'vi' ? '🌱 Top 3 cây dễ trồng nhất ở vùng này (vào sân bạn sẽ chọn gieo):' : '🌱 Top 3 Easiest Crops Here (choose inside your farm):')
        : (L === 'vi' ? '🌱 Gợi ý giống cây phù hợp khí hậu (bạn sẽ chọn giống khi vào nông trại):' : '🌱 Recommended Crops for this Climate (choose inside the farm):')}
    </div>
    ${rankedCrops.slice(0, cropCountToShow).map((r, idx) => {
      const badgeCls = r.tier === 'best' ? 'suit-best' : r.tier === 'good' ? 'suit-good' : 'suit-poor';
      const tierTxt = isKid
        ? (idx === 0 && r.tier === 'best'
            ? (L === 'vi' ? '🌟 Dễ trồng nhất!' : '🌟 Best Pick!')
            : r.tier === 'best' || r.tier === 'good'
              ? (L === 'vi' ? '👍 Trồng tốt' : '👍 Good Fit')
              : (L === 'vi' ? '⚠️ Hơi khó' : '⚠️ Tricky'))
        : (r.tier === 'best' ? (L === 'vi' ? `${r.score}% · Rất hợp` : `${r.score}% · Best`) : r.tier === 'good' ? (L === 'vi' ? `${r.score}% · Phù hợp` : `${r.score}% · Fits`) : (L === 'vi' ? `${r.score}% · Khó trồng` : `${r.score}% · Hard`));
      return `
        <div class="suit-crop-row ${r.tier === 'best' ? 'best' : ''}">
          <div style="text-align:left"><strong>${r.crop.icon} ${r.crop.name[L]}</strong> <span class="muted">· ⏱️ ${r.targetWeeks} ${L === 'vi' ? 'tuần' : 'wks'}</span>${isKid ? '' : `<br/><span class="muted">${r.terrainNote[L]}</span>`}</div>
          <div style="text-align:right;white-space:nowrap">
            <span class="suit-badge ${badgeCls}">${tierTxt}</span>
          </div>
        </div>
      `;
    }).join('')}
  `;

  // Render 4 Game Modes (Demo -> Campaign -> Sandbox -> Rotation) + Auto-Save Resume Banner
  const profile = loadPlayerProfile();
  const lblMode = document.getElementById('lbl-game-mode');
  if (lblMode) lblMode.textContent = L === 'vi' ? '🎮 Chọn Chế độ chơi:' : '🎮 Game Mode:';
  const btnDemo = document.getElementById('btn-mode-demo');
  const btnSandbox = document.getElementById('btn-mode-sandbox');
  const btnCampaign = document.getElementById('btn-mode-campaign');
  const btnDynasty = document.getElementById('btn-mode-dynasty');
  if (btnDemo) {
    btnDemo.textContent = L === 'vi' ? '⚡ Chơi thử' : '⚡ Try Demo';
    btnDemo.classList.toggle('active', state.gameMode === 'demo');
  }
  if (btnCampaign) {
    btnCampaign.textContent = L === 'vi' ? `🏆 Chiến dịch (${profile.completedCampaignStages.length}/5)` : `🏆 Campaign (${profile.completedCampaignStages.length}/5)`;
    btnCampaign.classList.toggle('active', state.gameMode === 'campaign');
  }
  if (btnSandbox) {
    btnSandbox.textContent = L === 'vi' ? '🌍 Tự do' : '🌍 Sandbox';
    btnSandbox.classList.toggle('active', state.gameMode === 'sandbox');
  }
  if (btnDynasty) {
    btnDynasty.textContent = isKid
      ? (L === 'vi' ? '📅 Chơi nhiều năm' : '📅 Multi-Year')
      : (L === 'vi' ? '📅 Luân canh 2016–2025' : '📅 Rotation 2016–2025');
    btnDynasty.classList.toggle('active', state.gameMode === 'dynasty');
  }

  const campBox = document.getElementById('campaign-stage-picker');
  const modeNote = document.getElementById('mode-desc-note');
  if (campBox) {
    if (state.gameMode === 'campaign') {
      campBox.classList.remove('hidden');
      campBox.innerHTML = CAMPAIGN_STAGES.map((stg) => {
        const isDone = profile.completedCampaignStages.includes(stg.id);
        const isUnlocked = isCampaignStageUnlocked(stg.stageNum, profile.completedCampaignStages);
        const isAct = state.activeCampaignStageId === stg.id;
        const statusMark = isDone ? ' ✅' : !isUnlocked ? ' 🔒' : '';
        return `<button type="button" class="campaign-pill-btn ${isAct ? 'active' : ''} ${isDone ? 'done' : ''} ${!isUnlocked ? 'locked' : ''}" data-cstage="${stg.id}" data-unlocked="${isUnlocked ? '1' : '0'}" title="${stg.title[L]}">${stg.badgeIcon} ${L === 'vi' ? 'Màn' : 'S'}${stg.stageNum}${statusMark}</button>`;
      }).join('');
      campBox.querySelectorAll('[data-cstage]').forEach((b) => {
        b.onclick = () => {
          const stg = getCampaignStageById(b.dataset.cstage);
          if (b.dataset.unlocked !== '1') {
            alert(L === 'vi'
              ? `🔒 Bạn cần vượt qua Màn ${stg.stageNum - 1} trước để mở khóa ${stg.title.vi}!`
              : `🔒 Pass Stage ${stg.stageNum - 1} first to unlock ${stg.title.en}!`);
            return;
          }
          applyCampaignStageSelection(b.dataset.cstage);
        };
      });
      const curStage = getCampaignStageById(state.activeCampaignStageId) || CAMPAIGN_STAGES[0];
      if (modeNote) modeNote.innerHTML = `<strong style="color:${curStage.atmosphere.accent}">${curStage.badgeIcon} ${curStage.title[L]}</strong><br/>${curStage.brief[L]}`;
    } else {
      campBox.classList.add('hidden');
      if (modeNote) {
        modeNote.textContent = isKid
          ? (state.gameMode === 'demo'
              ? (L === 'vi' ? '⚡ Vào thẳng ruộng lúa sắp chín để tập soi vệ tinh và thu hoạch ngay trong 1 phút!' : '⚡ Jump straight into a ripe rice farm to test satellites & harvest in 1 minute!')
              : state.gameMode === 'dynasty'
                ? (L === 'vi' ? '📅 Trồng cây nối tiếp qua nhiều năm và đổi giống cây để đất luôn màu mỡ!' : '📅 Farm across multiple years and rotate crops to keep your soil healthy!')
                : (L === 'vi' ? '🌍 Tự do chọn bất kỳ vùng đất nào trên thế giới để xây dựng nông trại của bạn.' : '🌍 Pick any place on Earth and build your own cozy farm freely.'))
          : (state.gameMode === 'demo'
              ? (L === 'vi'
                  ? '• Đồng bộ với nút "⚡ Chơi thử" ở Trang mở đầu & Trang chủ: vào thẳng Tuần 7/8 ở ĐBSCL (lúa sắp chín) để trải nghiệm ngay soi HLS 30 m, thăm đồng, thu hoạch và Báo cáo 10 năm.'
                  : '• Synced with "⚡ Try Demo" on Intro & Home: jumps straight to Week 7/8 in Mekong Delta (rice almost ripe) to test HLS 30 m, Ground-Truthing, Harvest & 10-Yr Report.')
              : state.gameMode === 'dynasty'
                ? (L === 'vi'
                    ? '• Chơi nối tiếp nhiều năm NASA thật (2016→2025): Giữ nguyên Mùn đất SOM, Công trình 3D, Vật nuôi & Xu. Độc canh bị trừ -10 SOM; luân canh Đậu tương hồi +12 SOM!'
                    : '• Multi-year NASA rotation (2016→2025): Carries over SOM, 3D structures, livestock & Coins. Monoculture loses -10 SOM; rotating to Soybean restores +12 SOM!')
                : (L === 'vi'
                    ? '• Chọn bất kỳ vùng đất nào (10 trạm mẫu hoặc chấm bản đồ/GPS), tự do thử nghiệm chiến thuật 1 mùa vụ.'
                    : '• Pick any of 10 curated stations or click the world map/GPS to experiment freely for one season.'));
      }
    }
  }

  const resumeBanner = document.getElementById('resume-saved-banner');
  if (resumeBanner) {
    let savedSnap = null;
    try {
      const raw = localStorage.getItem(`farm_with_nasa_user_${state.currentUser || 'guest_v2'}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.farmSnapshot && parsed.farmSnapshot.currentWeek <= (parsed.farmSnapshot.totalWeeks || 12)) {
          savedSnap = parsed.farmSnapshot;
        }
      }
    } catch (err) {
      console.warn('[FarmWithNASA] Failed to parse saved farm snapshot:', err);
    }
    const savedStationExists = savedSnap && (
      state.dailyStations[savedSnap.stationId]
      || state.regions.some((x) => x.id === savedSnap.stationId)
      || Boolean(savedSnap.stationMeta)
    );
    if (savedStationExists) {
      const stSaved = savedSnap.stationMeta || state.regions.find((x) => x.id === savedSnap.stationId);
      const savedName = stSaved ? escapeHtml(stSaved.name?.[L] || stSaved.name?.en || savedSnap.stationId) : escapeHtml(savedSnap.stationId);
      resumeBanner.classList.remove('hidden');
      resumeBanner.innerHTML = `
        <span>💾 <strong>${L === 'vi' ? 'Đang chơi dở:' : 'Saved Farm:'}</strong> ${savedName} · ${L === 'vi' ? 'Tuần' : 'Wk'} ${savedSnap.currentWeek}/${savedSnap.totalWeeks}</span>
        <button type="button" id="btn-resume-autosave" class="btn-primary-sm">${L === 'vi' ? '▶ Chơi tiếp' : '▶ Resume'}</button>
      `;
      const rBtn = document.getElementById('btn-resume-autosave');
      if (rBtn) {
        rBtn.onclick = async () => {
          if (savedSnap.stationMeta?.twinStationId) {
            await ensureStationDaily(savedSnap.stationMeta.twinStationId, state.dailyStations);
          } else {
            await ensureStationDaily(savedSnap.stationId, state.dailyStations);
          }
          if (loadUserProgress(state.currentUser || 'guest_v2')) {
            await startFarmGame({ resumeSaved: true });
          }
        };
      }
    } else {
      resumeBanner.classList.add('hidden');
    }
  }
}

function estimate7dRainForecast(dailyRows, dayIdx) {
  const fc = simulatedForecast(dailyRows, dayIdx);
  const sum5 = fc.reduce((s, d) => s + (d.rainMm || 0), 0);
  const r6 = dailyRows[Math.min(dayIdx + 6, dailyRows.length - 1)]?.[4] || 0;
  const r7 = dailyRows[Math.min(dayIdx + 7, dailyRows.length - 1)]?.[4] || 0;
  return Math.round(sum5 + (r6 + r7) * 0.9);
}

async function startFarmGame(opts = {}) {
  if (!opts.resumeSaved || !state.farm) {
    const targetStationId = state.selectedStation.id;
    let dailyRows = state.dailyStations[targetStationId];
    if (!dailyRows) {
      dailyRows = await ensureStationDaily(targetStationId, state.dailyStations);
    }
    if (!dailyRows && state.selectedStation.twinStationId) {
      dailyRows = await ensureStationDaily(state.selectedStation.twinStationId, state.dailyStations);
    }
    if (!dailyRows) {
      alert(state.lang === 'vi'
        ? 'Không tải được dữ liệu thời tiết ngày cho trạm này. Vui lòng thử lại hoặc chọn trạm khác.'
        : 'Unable to load daily NASA weather data for this station. Please retry or select another station.');
      return;
    }
    const mmdd = state.selectedStation.season_start_mmdd || '0301';
    const startPrefix = `${state.startYear}${mmdd}`;
    let startIdx = dailyRows.findIndex((r) => r[0] >= startPrefix);
    if (startIdx < 0) startIdx = 0;
    state.farm = buildFreshFarmState(state.selectedStation, dailyRows, startIdx, state.selectedSetupCropId);
  }

  const cellKey = `${Math.floor(state.selectedStation.lat / 0.5) * 0.5}_${Math.floor(state.selectedStation.lon / 0.5) * 0.5}`;
  state.unlockedWorldCells.add(cellKey);
  try {
    localStorage.setItem('farm_with_nasa_world_cells', JSON.stringify([...state.unlockedWorldCells]));
  } catch (err) {
    console.warn('[FarmWithNASA] Failed to save unlocked world cells:', err);
  }
  saveUserProgress();

  state.selectedTileIdx = 4;
  state.weekIrrigMm = 0;
  state.weekFertMode = 'none';
  showScreen('farm');
  if (!state.farmCanvas) {
    state.farmCanvas = new Farm3DScene(document.getElementById('farm-canvas'), {
      onSelectTile: (idx) => {
        state.selectedTileIdx = idx;
        renderFarmScreen();
        if (state.farm && !state.farm.selectedCropId) openFarmCropPickerModal();
      },
      onHoverTile: handleCanvasHover,
      onClickPasture: handlePastureClick,
      onClickBarn: () => openBarnControlModal(),
      onClickMeadow: openMeadowFlowerPicker,
    });
  }
  state.farmCanvas.animalsOutside = Boolean(state.farm.animalsOutside);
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
  const curW = f.currentWeek || 1;

  // If no crop has been sown yet, warn right above the Next Week button on first click!
  // If the player clicks again anyway, proceed to advance week (and show 0-score report after Week 7).
  const hasAnyCrop = Boolean(f.selectedCropId) || f.grid.some((t) => Boolean(t.cropId));
  if (!hasAnyCrop && !f.emptyWeekWarned) {
    f.emptyWeekWarned = true;
    playGameSfx('click');
    renderFarmScreen();
    return;
  }
  f.emptyWeekWarned = false;

  const predRain7d = estimate7dRainForecast(f.dailyRows, f.dayIdx);
  const plantedBefore = f.grid.filter((t) => Boolean(t.cropId));
  const avgMoistBefore = plantedBefore.length
    ? plantedBefore.reduce((s, t) => s + t.moisture, 0) / plantedBefore.length
    : 55;
  const preObs = f.lastObs;
  const envBefore = f.envScore;
  const goodMoves = [];
  const mistakes = [];

  const avgSomBefore = plantedBefore.length
    ? plantedBefore.reduce((s, t) => s + (t.som || 75), 0) / plantedBefore.length
    : 75;
  const unrescuedPests = plantedBefore.filter((t) => t.pestWarning);
  const prevLog = f.weeklyDecisionLog || [];
  const everActed = prevLog.some((w) => w.activeAction)
    || state.weekIrrigMm > 0
    || state.weekFertMode !== 'none'
    || Boolean(f.groundTruthUsedThisWeek)
    || Boolean(f.farmUpgrades?.hasMulch)
    || Boolean(f.farmUpgrades?.hasLevee)
    || (f.barns || []).length > 0;
  const activeActionThisWeek = state.weekIrrigMm > 0
    || state.weekFertMode !== 'none'
    || Boolean(f.groundTruthUsedThisWeek)
    || Boolean(f.satCheckedThisWeek);

  // Satellite Detective Verification Bonus (+10 Coins & NASA Skill when inspecting satellite layers before acting!)
  if (f.satCheckedThisWeek) {
    f.coins += 10;
    f.satCheckedCount = (f.satCheckedCount || 0) + 1;
    goodMoves.push(L === 'vi'
      ? `🛰️ Đã soi ảnh vệ tinh NASA trước khi hành động (+10 Xu thưởng nghiên cứu)!`
      : `🛰️ Inspected NASA satellite layers before acting (+10 Research Coins)!`);
  }

  const etcWeekMm = computeWeeklyCropETc(f);

  // 0) Real consequence of ignoring NASA HLS 30m localized pest/stress alert!
  if (unrescuedPests.length > 0) {
    f.grid.forEach((t) => {
      if (t.unlocked && t.cropId) {
        t.yieldHealth = Math.max(0.25, Number(((t.yieldHealth || 1) - 0.12).toFixed(3)));
      }
    });
    // Spread pest to 1 neighboring plot if ignored
    const cleanPlot = f.grid.find((t) => t.unlocked && t.cropId && !t.pestWarning);
    if (cleanPlot) cleanPlot.pestWarning = true;
    mistakes.push(L === 'vi'
      ? `🐛 Bỏ qua cảnh báo HLS 30 m (${unrescuedPests.length} ô sâu/khô) → Sâu bệnh lây lan (-12% năng suất)!`
      : `🐛 Ignored HLS 30 m alert (${unrescuedPests.length} stressed plot) → Pest spread (-12% yield)!`);
  }

  // 1) Farm-wide Weekly Irrigation from fixed seasonal NASA Water Budget (450 m³ smallholder / 900 m³ commercial)
  const isSmallScale = f.scaleMode === 'smallholder';
  const m3PerMm = isSmallScale ? 3 : 6;
  const scalePenaltyMult = isSmallScale ? 1.0 : 1.6;
  const waterNeedM3 = state.weekIrrigMm * m3PerMm;
  if (waterNeedM3 > 0) {
    const avail = f.waterBudgetM3 ?? (isSmallScale ? 450 : 900);
    const used = Math.min(avail, waterNeedM3);
    const actualMm = Math.round(used / m3PerMm);
    f.waterBudgetM3 = Math.max(0, avail - used);
    f.totalIrrigMmUsed = (f.totalIrrigMmUsed || 0) + actualMm;
    const boost = actualMm * 0.85;
    f.grid.forEach((t) => {
      if (t.unlocked) t.moisture = Math.min(96, Number((t.moisture + boost).toFixed(1)));
    });
    if (predRain7d >= etcWeekMm + 12 || avgMoistBefore > 76) {
      const wPen = Math.round(10 * scalePenaltyMult);
      f.waterScore = Math.max(10, f.waterScore - wPen);
      f.grid.forEach((t) => {
        if (t.unlocked && t.cropId) t.yieldHealth = Math.max(0.25, Number(((t.yieldHealth || 1) - 0.08).toFixed(3)));
      });
      mistakes.push(L === 'vi'
        ? `⚠️ Tưới ${actualMm} mm dù dự báo mưa ~${predRain7d} mm đã vượt nhu cầu ETc (${etcWeekMm} mm) → Ngộp rễ (-8% năng suất, -${wPen} Nước)!`
        : `⚠️ Irrigated ${actualMm} mm when forecast (~${predRain7d} mm) exceeded crop ETc (${etcWeekMm} mm) → Root hypoxia (-8% yield, -${wPen} Water)!`);
    } else if (predRain7d < 22 && avgMoistBefore < 56 && plantedBefore.length > 0) {
      f.waterScore = Math.min(100, f.waterScore + 4);
      f.trapsAvoided = (f.trapsAvoided || 0) + 1;
      goodMoves.push(L === 'vi'
        ? `✅ Đọc chuẩn tuần khô (~${predRain7d} mm), tưới ${actualMm} mm cứu ẩm cả 9 thửa!`
        : `✅ Read dry forecast (~${predRain7d} mm) and irrigated ${actualMm} mm right on time!`);
    } else {
      goodMoves.push(L === 'vi'
        ? `💧 Đã tưới bổ sung ${actualMm} mm đồng bộ cho cả 9 thửa.`
        : `💧 Applied ${actualMm} mm irrigation across all 9 plots.`);
    }
  } else if (predRain7d >= 35 && plantedBefore.length > 0 && everActed) {
    f.waterScore = Math.min(100, f.waterScore + 2);
    f.trapsAvoided = (f.trapsAvoided || 0) + 1;
    goodMoves.push(L === 'vi'
      ? `✅ Dựa trên dự báo mưa (~${predRain7d} mm) → Chọn 0 mm, tiết kiệm Quỹ nước!`
      : `✅ Trusted rain forecast (~${predRain7d} mm) → Chose 0 mm & saved Water Budget!`);
  } else if (predRain7d < 22 && avgMoistBefore < 55 && plantedBefore.length > 0) {
    f.waterScore = Math.max(15, f.waterScore - 10);
    f.grid.forEach((t) => {
      if (t.unlocked && t.cropId) t.yieldHealth = Math.max(0.25, Number(((t.yieldHealth || 1) - 0.14).toFixed(3)));
    });
    mistakes.push(L === 'vi'
      ? `⚠️ Dự báo tuần khô (~${predRain7d} mm) & ẩm đất ${Math.round(avgMoistBefore)}% nhưng không tưới → Cây héo (-14% năng suất)!`
      : `⚠️ Dry week (~${predRain7d} mm) at ${Math.round(avgMoistBefore)}% moisture with 0 mm → Drought stress (-14% yield)!`);
  }

  // Heavy GPM storm without Levee structure
  if (predRain7d >= 65 && !f.farmUpgrades?.hasLevee && plantedBefore.length > 0) {
    f.grid.forEach((t) => {
      if (t.unlocked && t.cropId) t.yieldHealth = Math.max(0.25, Number(((t.yieldHealth || 1) - 0.08).toFixed(3)));
    });
    mistakes.push(L === 'vi'
      ? `🌊 GPM báo mưa rất lớn (~${predRain7d} mm) mà chưa xây 🛡️ Bờ bao → Ngập úng (-8% năng suất)!`
      : `🌊 Heavy GPM storm (~${predRain7d} mm) without 🛡️ Levee → Waterlogging (-8% yield)!`);
  }

  // 2) Farm-wide Soil Nutrition (Organic vs Synthetic Urea)
  if (state.weekFertMode === 'organic') {
    const hasAnimals = (f.barns || []).length > 0;
    const orgCost = hasAnimals ? 0 : 15;
    if (f.coins >= orgCost) {
      f.coins -= orgCost;
      f.grid.forEach((t) => {
        if (t.unlocked && t.cropId) {
          t.som = Math.min(100, Number((t.som + 6).toFixed(1)));
          t.yieldHealth = Math.min(1.25, Number((t.yieldHealth + 0.06).toFixed(3)));
        }
      });
      if (predRain7d >= 35) f.trapsAvoided = (f.trapsAvoided || 0) + 1;
      goodMoves.push(L === 'vi'
        ? `✅ Bón phân Hữu cơ (${orgCost} Xu): +6 SOM cả 9 thửa, 0 rửa trôi đạm!`
        : `✅ Applied Organic Manure (${orgCost} Coins): +6 SOM across all 9 plots, zero runoff!`);
    }
  } else if (state.weekFertMode === 'urea') {
    const ureaCost = 35;
    if (f.coins >= ureaCost) {
      f.coins -= ureaCost;
      f.grid.forEach((t) => {
        if (t.unlocked && t.cropId) {
          t.ureaDaysSince.push({ amount: 45, daysAgo: 0 });
          t.yieldHealth = Math.min(1.28, Number((t.yieldHealth + 0.09).toFixed(3)));
        }
      });
      if (predRain7d < 30) {
        goodMoves.push(L === 'vi'
          ? `✅ Bón Urea lúc tuần ít mưa (~${predRain7d} mm) → Tăng tốc sinh trưởng an toàn!`
          : `✅ Applied Urea during low-rain week (~${predRain7d} mm) → Safe yield boost!`);
      }
    }
  } else if (curW >= 2 && plantedBefore.length > 0 && (avgSomBefore < 84 || prevLog.every((w) => w.fertilizer === 'none'))) {
    // Crops deplete soil nutrients if never fertilized!
    f.grid.forEach((t) => {
      if (t.unlocked && t.cropId) {
        t.som = Math.max(30, Number(((t.som || 75) - 4).toFixed(1)));
        t.yieldHealth = Math.max(0.25, Number(((t.yieldHealth || 1) - 0.07).toFixed(3)));
      }
    });
    mistakes.push(L === 'vi'
      ? `📉 Chưa bón phân (♻️ Hữu cơ / 🧪 Urea) → Đất bạc màu (SOM -4) & cây còi cọc (-7% năng suất)!`
      : `📉 No fertilizer applied → Soil depleted (SOM -4) & slower crop growth (-7% yield)!`);
  }

  // 3) Sync Livestock Barn/Pasture shelter choice & evaluate THI decision
  f.animalsOutside = Boolean(state.farmCanvas?.animalsOutside);
  if ((f.barns || []).length > 0) {
    if (preObs.thi >= 78 || predRain7d >= 45) {
      if (!f.animalsOutside) {
        f.trapsAvoided = (f.trapsAvoided || 0) + 1;
        goodMoves.push(L === 'vi'
          ? `✅ Đưa đàn vật nuôi về chuồng khi THI=${preObs.thi} → Bảo vệ sức khỏe đàn!`
          : `✅ Sheltered livestock in barn at THI=${preObs.thi} → Herd stayed healthy!`);
      } else {
        mistakes.push(L === 'vi'
          ? `⚠️ Để vật nuôi ngoài bãi cỏ lúc nắng nóng/mưa lớn (THI=${preObs.thi}) → Tụt sức khỏe & thu nhập đàn!`
          : `⚠️ Left livestock outside during THI=${preObs.thi} / storm → Herd health & income dropped!`);
      }
    } else if (f.animalsOutside) {
      goodMoves.push(L === 'vi'
        ? `✅ Thả đàn vật nuôi ra bãi cỏ lúc trời mát (THI=${preObs.thi}) → Tăng +25% thu nhập!`
        : `✅ Grazed livestock in mild weather (THI=${preObs.thi}) → +25% weekly income!`);
    }
  }

  // Advance 7 full NASA daily records & measure actual NASA GPM rainfall
  let actualRain7d = 0;
  for (let i = 0; i < 7; i++) {
    if (state.farm.dayIdx >= state.farm.dailyRows.length - 6) break;
    const dayTuple = state.farm.dailyRows[state.farm.dayIdx];
    const nextTuple = state.farm.dailyRows[state.farm.dayIdx + 1];
    actualRain7d += Number(dayTuple?.[4] || 0);
    state.farm = stepOneDay(state.farm, dayTuple, nextTuple, state.profiles, state.farm.dailyRows, state.farm.dayIdx);
  }
  actualRain7d = Math.round(actualRain7d);

  if (state.farm.envScore < envBefore - 1) {
    const envDelta = Math.round(envBefore - state.farm.envScore);
    mistakes.push(L === 'vi'
      ? `⚠️ Bạn bón Urea ngay trước tuần mưa ${actualRain7d} mm (NASA GPM) → Rửa trôi đạm (-${envDelta} Điểm Môi trường)!`
      : `⚠️ Applied Urea before ${actualRain7d} mm rainfall (NASA GPM) → Nitrogen runoff (-${envDelta} Env Score)!`);
  }

  // 4) Localized Plot Micro-Stress (visible in HLS 30m NDVI, blurred in MODIS 250m!)
  const activePlots = state.farm.grid.filter((t) => t.cropId && t.stage !== 'ripe');
  if (activePlots.length >= 1 && curW % 2 === 1 && !activePlots.some((t) => t.pestWarning)) {
    const pick = activePlots[(state.farm.dayIdx + activePlots.length) % activePlots.length];
    pick.pestWarning = true;
    mistakes.push(L === 'vi'
      ? `🔍 Thửa #${pick.tileNum} mới xuất hiện sâu/khô cục bộ — bật 🌿 NDVI + HLS 30 m rồi bấm 🔍 Thăm đồng!`
      : `🔍 Plot #${pick.tileNum} developed localized stress — switch to 🌿 NDVI + HLS 30 m & Ground-Truth!`);
  }

  // Record player's real weekly decision log for End-of-Season Report & 10-Year Stress-Test!
  state.farm.weeklyDecisionLog = state.farm.weeklyDecisionLog || [];
  state.farm.weeklyDecisionLog.push({
    week: curW,
    irrigate: state.weekIrrigMm > 0,
    irrigMm: state.weekIrrigMm,
    fertilizer: state.weekFertMode,
    coolLivestock: !state.farm.animalsOutside || Boolean(state.farm.barnUpgrades?.hasCooler),
    groundTruth: Boolean(state.farm.groundTruthUsedThisWeek),
    activeAction: activeActionThisWeek,
    predRain7d,
    thi: preObs.thi,
    goodMoves,
    mistakes,
  });
  state.farm.groundTruthUsedThisWeek = false;
  state.farm.satCheckedThisWeek = false;
  playGameSfx('plant');
  state.farm.lastWeekReview = {
    week: curW,
    goodMoves: goodMoves.length
      ? goodMoves
      : (activeActionThisWeek
          ? [L === 'vi' ? '✅ Đã hoàn thành chăm sóc tuần này.' : '✅ Weekly care completed.']
          : []),
    mistakes: mistakes.length
      ? mistakes
      : (!activeActionThisWeek
          ? [L === 'vi' ? '⚠️ Tuần vừa rồi bạn chưa thao tác chăm sóc nào — hãy đọc dữ liệu NASA bên dưới để hành động!' : '⚠️ No care actions taken last week — read NASA data below before ending the week!']
          : []),
  };

  if (mistakes.length) {
    state.farm.alerts.unshift({ type: 'nasa_week', text: mistakes[0] });
  } else if (goodMoves.length) {
    state.farm.alerts.unshift({ type: 'nasa_week', text: goodMoves[0] });
  }

  // 5) Record real weekly NDVI of planted plots (0.18 if bare fallow)
  const plantedAfter = state.farm.grid.filter((t) => Boolean(t.cropId));
  let meanNdvi = 0.18;
  if (plantedAfter.length) {
    const plotSum = plantedAfter.reduce((acc, t) => {
      const stageBase = t.stage === 'ripe' ? 0.84 : t.stage === 'flowering' ? 0.76 : t.stage === 'vegetative' ? 0.56 : 0.36;
      const stressPen = (t.moisture < 35 ? 0.18 : 0) + (t.pestWarning ? 0.14 : 0);
      return acc + Math.max(0.18, stageBase - stressPen);
    }, 0);
    meanNdvi = Number((plotSum / plantedAfter.length).toFixed(2));
  }
  state.farm.weeklyNdviHistory = state.farm.weeklyNdviHistory || [0.18];
  state.farm.weeklyNdviHistory.push(meanNdvi);

  state.farm.currentWeek = (state.farm.currentWeek || 1) + 1;
  state.weekIrrigMm = 0;
  state.weekFertMode = 'none';
  saveUserProgress();

  if (state.farm.currentWeek > (state.farm.totalWeeks || 12)) {
    if (state.farm.selectedCropId && !state.farm.finalHarvestDone) {
      // Pause at Harvest step before Report so player clicks Harvest first!
      state.farm.currentWeek = state.farm.totalWeeks || 12;
      state.farm.readyForFinalHarvest = true;
      state.farm.grid.forEach((t) => {
        if (t.cropId) t.stage = 'ripe';
      });
      state.farm.alerts.unshift({
        type: 'ripe',
        text: L === 'vi'
          ? '🌾 Đã hoàn thành tuần cuối! Hãy bấm "🌾 Thu hoạch cả 9 thửa" bên trái trước khi mở Báo cáo tổng kết.'
          : '🌾 Final week complete! Click "🌾 Harvest All 9 Plots" on the left before viewing the final Report.',
      });
      saveUserProgress();
      renderFarmScreen();
      return;
    }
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
  f.plantedCountTotal = (f.plantedCountTotal || 0) + 1;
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
    tile.pestWarning = false;
    if (tile.intercropId === crop.id) tile.intercropId = null;
    state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `🌱 +${crop.icon}`, '#16a34a');
  }
  saveUserProgress();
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
  const isKid = state.uiMode === 'kid';
  const f = state.farm;
  if (!f) return;
  f.lang = L;
  const obs = f.lastObs;
  const sust = computeFarmSustainability(f);
  const weatherIcon = obs.rainMm >= 20 ? '⛈️' : obs.rainMm > 1 ? '🌦️' : '☀️';
  const formattedDate = `${obs.dateStr.slice(0, 4)}-${obs.dateStr.slice(4, 6)}-${obs.dateStr.slice(6, 8)}`;

  const plantedCount = f.grid.filter((t) => Boolean(t.cropId)).length;
  const ripeTiles = f.grid.filter((t) => t.unlocked && t.cropId && t.stage === 'ripe');
  const barns = f.barns || [];

  state.farmCanvas?.setState({
    farm: f,
    profiles: state.profiles,
    selectedTileIdx: state.selectedTileIdx,
    lang: L,
    viewOverlay: state.viewOverlay,
    resLevel: state.isFreeCoord ? 1 : state.resLevel,
  });

  syncTopbarAndStaticLabels();

  const farmScreenEl = document.getElementById('screen-farm');
  if (farmScreenEl) farmScreenEl.dataset.scale = f.scaleMode || 'commercial';

  const isSmallHud = f.scaleMode === 'smallholder';
  const scalePillCls = isSmallHud ? 'pill-scale-small' : 'pill-scale-comm';
  const scalePillTxt = isSmallHud
    ? (L === 'vi' ? '👨‍🌾 NÔNG HỘ NHỎ · 1.8 ha' : '👨‍🌾 SMALLHOLDER · 1.8 ha')
    : (L === 'vi' ? '🚜 TRANG TRẠI LỚN · 57 ha' : '🚜 COMMERCIAL · 57 ha');

  const activeCamp = f.campaignStageId ? getCampaignStageById(f.campaignStageId) : null;
  const climateIcon = activeCamp
    ? activeCamp.badgeIcon
    : f.station.climate_group === 1 ? '🌧️'
      : f.station.climate_group === 2 ? '☀️'
        : f.station.climate_group === 3 || f.station.climate_group === 0 ? '🏜️'
          : f.station.climate_group === 4 ? '🍇' : '⛈️';

  document.getElementById('farm-hud').innerHTML = isKid
    ? `
      <div class="cozy-hud-site">
        <button type="button" class="cozy-chip-btn hud-back-icon-btn" id="hud-back-setup-btn" aria-label="${L === 'vi' ? 'Quay lại bản đồ' : 'Back to map'}" title="${L === 'vi' ? 'Quay lại chọn vùng đất (đã tự động lưu)' : 'Back to World Map (auto-saved)'}">‹</button>
        <span class="cozy-leaf-badge">${climateIcon}</span>
        <div>
          <strong>${f.station.name[L]}</strong>
          <div class="muted" style="font-size:0.74rem">${L === 'vi' ? 'Tuần' : 'Week'} <strong>${f.currentWeek || 1}/${f.totalWeeks || 12}</strong> · ${weatherIcon} ${Math.round(obs.t2m)}°C</div>
        </div>
      </div>
      <div class="cozy-hud-chips">
        <span class="cozy-stat-pill pill-cream">🪙 ${f.coins} ${L === 'vi' ? 'Xu' : 'Coins'}</span>
        <span class="cozy-stat-pill pill-sky ${(f.waterBudgetM3 ?? 900) < 180 ? 'pill-water-low' : ''}">💧 ${L === 'vi' ? 'Nước' : 'Water'}: ${f.waterBudgetM3 ?? 900} m³</span>
        <span class="cozy-stat-pill pill-slate">🌱 ${plantedCount}/9 · 🐾 ${barns.length}/6</span>
        <button type="button" class="cozy-chip-btn" id="hud-report-btn" title="${L === 'vi' ? 'Xem Báo cáo mùa vụ' : 'View Season Report'}">📊 ${L === 'vi' ? 'Kết quả' : 'Report'}</button>
      </div>
    `
    : `
      <div class="cozy-hud-site">
        <button type="button" class="cozy-chip-btn hud-back-icon-btn" id="hud-back-setup-btn" aria-label="${L === 'vi' ? 'Quay lại bản đồ' : 'Back to map'}" title="${L === 'vi' ? 'Quay lại chọn vùng đất (đã tự động lưu)' : 'Back to World Map (auto-saved)'}">‹</button>
        <span class="cozy-leaf-badge">${climateIcon}</span>
        <div>
          <strong>${f.station.name[L]}</strong>
          <div class="muted" style="font-size:0.72rem">📅 ${formattedDate} · ${L === 'vi' ? 'Tuần' : 'Week'} <strong>${f.currentWeek || 1}/${f.totalWeeks || 12}</strong> · ${weatherIcon} ${obs.t2m}°C · 💨 ${obs.ws2m ?? 2.2} m/s</div>
        </div>
      </div>
      <div class="cozy-hud-chips">
        <span class="cozy-stat-pill ${scalePillCls}">${scalePillTxt}</span>
        <span class="cozy-stat-pill pill-cream">🪙 ${f.coins} ${L === 'vi' ? 'Xu' : 'Coins'}</span>
        <span class="cozy-stat-pill pill-sky ${(f.waterBudgetM3 ?? 900) < 180 ? 'pill-water-low' : ''}">💧 ${L === 'vi' ? 'Quỹ nước' : 'Water'}: ${f.waterBudgetM3 ?? 900} m³</span>
        <span class="cozy-stat-pill pill-slate">🌱 ${plantedCount}/9 · 🐾 ${barns.length}/6</span>
        <span class="cozy-stat-pill pill-mint">🍃 ${L === 'vi' ? 'Bền vững' : 'Sust.'} ×${sust.mult}</span>
        <button type="button" class="cozy-chip-btn" id="hud-report-btn" title="${L === 'vi' ? 'Xem Báo cáo mùa vụ' : 'View Season Report'}">📊 ${L === 'vi' ? 'Báo cáo' : 'Report'}</button>
      </div>
    `;
  const hudBackBtn = document.getElementById('hud-back-setup-btn');
  if (hudBackBtn) {
    hudBackBtn.onclick = () => {
      saveUserProgress();
      showScreen('setup');
      renderSetup();
    };
  }
  const hudRepBtn = document.getElementById('hud-report-btn');
  if (hudRepBtn) hudRepBtn.onclick = openReportScreen;

  // Apply distinct visual climate atmosphere filter to 3D farm canvas by Campaign Stage / Climate Group
  const canvasEl = document.getElementById('farm-canvas');
  if (canvasEl) {
    if (activeCamp?.atmosphere?.stageFilter) {
      canvasEl.style.filter = activeCamp.atmosphere.stageFilter;
    } else {
      const grpFilters = {
        1: 'saturate(1.08) hue-rotate(-5deg)',
        2: 'sepia(0.16) saturate(1.18) brightness(1.03)',
        3: 'sepia(0.26) saturate(1.25) contrast(1.04)',
        4: 'brightness(1.03) saturate(1.05)',
        5: 'contrast(1.06) saturate(0.95)',
        0: 'sepia(0.32) saturate(1.3)',
      };
      canvasEl.style.filter = grpFilters[f.station.climate_group] || 'none';
    }
  }

  const cropsMap = Object.fromEntries(state.profiles.crops.map((c) => [c.id, c]));
  const sel = f.grid[state.selectedTileIdx];
  const unc = sel.groundTruthDaysLeft > 0 ? 3 : computeUncertaintyBand(sel.areaHa, state.isFreeCoord ? 50000 : resolutionMetersForLevel(state.resLevel));
  const rain7d = estimate7dRainForecast(f.dailyRows, f.dayIdx);
  const smapPct = Math.round(obs.gwettop * 100);
  const smapGap = Math.abs(smapPct - sel.moisture) >= 18 && sel.groundTruthDaysLeft <= 0;
  const outside = Boolean(state.farmCanvas?.animalsOutside);
  const hasAnimals = barns.length > 0;
  const orgCost = hasAnimals ? 0 : 15;
  const farmCrop = cropsMap[f.selectedCropId] || (sel.cropId ? cropsMap[sel.cropId] : state.profiles.crops[0]);
  const fUpg = f.farmUpgrades || { hasMulch: false, hasLevee: false };
  const bUpg = f.barnUpgrades || { hasCooler: false, hasAutoFeeder: false, hasStormRoof: false };
  const avgMoist = Math.round(f.grid.reduce((s, t) => s + t.moisture, 0) / f.grid.length);
  const avgSom = Math.round(f.grid.reduce((s, t) => s + t.som, 0) / f.grid.length);
  const stressedPlots = f.grid.filter((t) => t.cropId && (t.pestWarning || t.moisture < 35));

  const estSatMoist = sel.groundTruthDaysLeft > 0
    ? avgMoist
    : Math.max(12, Math.min(96, Math.round(0.65 * smapPct + 0.35 * avgMoist)));

  // LEFT PANEL: Streamlined 4-Section Farm-Wide Controls (Synced across all 9 plots)
  const leftEl = document.getElementById('weekly-decision-panel');
  if (leftEl) {
    leftEl.classList.toggle('basic-airy', isKid);
    const hasChosenCrop = Boolean(f.selectedCropId);
    const cropWeeks = hasChosenCrop ? getCropTargetWeeks(farmCrop) : 7;
    const avgProg = hasChosenCrop
      ? f.grid.reduce((s, t) => s + (t.cropId ? Math.min(1, t.gdd / farmCrop.gdd_maturity) : 0), 0) / f.grid.length
      : 0;
    const farmPct = Math.min(100, Math.round(avgProg * 100));

    const etcNow = computeWeeklyCropETc(f);
    const waterKidBadge = rain7d >= etcNow
      ? `<span class="kid-badge ok">${L === 'vi' ? '🌧️ Sắp đủ mưa!' : '🌧️ Rain enough!'}</span>`
      : rain7d < 20 && avgMoist < 56
        ? `<span class="kid-badge danger">${L === 'vi' ? '☀️ Trời khô — Nên tưới!' : '☀️ Dry — Water now!'}</span>`
        : `<span class="kid-badge warn">${L === 'vi' ? '🌤️ Mưa ít — Tưới nhẹ' : '🌤️ Light rain'}</span>`;
    const fertKidBadge = rain7d >= 35
      ? `<span class="kid-badge danger">${L === 'vi' ? '⛈️ Sắp mưa — Tránh Hóa học!' : '⛈️ Rain — Avoid Chemical!'}</span>`
      : `<span class="kid-badge ok">${L === 'vi' ? '✅ Trời ráo an toàn' : '✅ Dry & safe'}</span>`;
    const herdKidBadge = obs.thi >= 78
      ? `<span class="kid-badge danger">${L === 'vi' ? '🥵 Nóng — Cho vào chuồng!' : '🥵 Hot — Shelter herd!'}</span>`
      : rain7d >= 45
        ? `<span class="kid-badge warn">${L === 'vi' ? '⛈️ Mưa to — Cho vào chuồng!' : '⛈️ Storm — Shelter!'}</span>`
        : `<span class="kid-badge ok">${L === 'vi' ? '🌿 Trời mát — Thả ăn cỏ!' : '🌿 Cool — Let graze!'}</span>`;

    leftEl.innerHTML = `
      <div class="cockpit-panel-head">
        <span>${isKid ? '🎮' : '📝'} ${L === 'vi' ? `Tuần ${f.currentWeek || 1}/${f.totalWeeks || cropWeeks}` : `Week ${f.currentWeek || 1}/${f.totalWeeks || cropWeeks}`}</span>
        <span class="muted" style="font-size:0.72rem">${hasChosenCrop ? `${farmCrop.icon} ${farmCrop.name[L]}` : (L === 'vi' ? '🟫 Chưa gieo giống' : '🟫 Empty Field')}</span>
      </div>

      ${!hasChosenCrop
        ? `<button type="button" class="cozy-primary-btn" id="btn-pick-farm-crop" style="padding:8px 10px;font-size:0.78rem">🌱 ${isKid ? (L === 'vi' ? 'Chọn cây trồng cho cả vườn!' : 'Pick a Crop for Your Farm!') : (L === 'vi' ? 'Chọn giống cây gieo cả 9 thửa' : 'Choose Crop for All 9 Plots')}</button>`
        : `
          <div class="crop-shop-card" style="background:var(--surface-2)">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <strong>🌱 ${isKid ? (L === 'vi' ? `Vườn ${farmCrop.name[L]} (9 thửa)` : `${farmCrop.name[L]} Garden (9 plots)`) : (L === 'vi' ? `Đồng bộ 9 thửa (${Number((f.totalUnlockedHa || 0).toFixed(2))} ha)` : `All 9 Plots Synced (${Number((f.totalUnlockedHa || 0).toFixed(2))} ha)`)}</strong>
              <span style="color:var(--primary);font-weight:800;font-size:0.74rem">${farmPct}%</span>
            </div>
            <div class="muted" style="font-size:0.71rem">
              ${isKid
                ? (L === 'vi'
                    ? `💧 Đất đang <strong>${estSatMoist >= 65 ? 'ẩm tốt' : estSatMoist >= 40 ? 'vừa ẩm' : 'hơi khô'}</strong> · Độ màu mỡ <strong>${avgSom}/100</strong>`
                    : `💧 Soil is <strong>${estSatMoist >= 65 ? 'well-watered' : estSatMoist >= 40 ? 'moist' : 'dry'}</strong> · Soil health <strong>${avgSom}/100</strong>`)
                : `${sel.groundTruthDaysLeft > 0
                    ? `💧 ${L === 'vi' ? 'Ẩm rễ thật' : 'True Root'}: <strong>${avgMoist}%</strong> (±3%)`
                    : `💧 ${L === 'vi' ? 'Ẩm ước tính' : 'Est. Moist'}: <strong>~${estSatMoist}%</strong> (±${unc}%)`}
                  · SOM <strong>${avgSom}</strong>`}
            </div>
            ${stressedPlots.length && (state.resLevel === 3 || sel.groundTruthDaysLeft > 0) ? `<div class="err-txt" style="font-size:0.71rem;font-weight:700">🐛 ${isKid ? (L === 'vi' ? `Có ${stressedPlots.length} ô bị sâu/khô! Bấm nút kiểm tra bên dưới nhé!` : `${stressedPlots.length} plot needs help! Click Check Field below!`) : (L === 'vi' ? `HLS 30m phát hiện ${stressedPlots.length} ô sâu/khô! Bấm Thăm đồng!` : `HLS 30m spotted ${stressedPlots.length} stressed plot! Ground-Truth!`)}</div>` : ''}
          </div>
        `}

      <div>
        <div class="cozy-sec-head" style="margin-bottom:4px">
          <span>💧 ${isKid ? (L === 'vi' ? '1. Tưới nước cho cây' : '1. Water Crops') : (L === 'vi' ? '1. Tưới cả 9 thửa' : '1. Irrigate All 9')}</span>
          ${isKid ? waterKidBadge : `<span class="muted" style="font-size:0.66rem" title="${L === 'vi' ? 'So sánh nhu cầu nước ETc mô hình hóa từ T2M với dự báo mưa 7 ngày có nhiễu ±15%' : 'Compare modeled crop ETc (from NASA T2M) vs 7d modeled rain forecast (±15%)'}">ETc* ~${etcNow}mm · ${L === 'vi' ? 'Mưa*' : 'Rain*'} ~${rain7d}mm</span>`}
        </div>
        <div class="dec-seg-row">
          ${(isKid
            ? [
                { mm: 0, lbl: L === 'vi' ? 'Không tưới' : 'No Water' },
                { mm: 20, lbl: L === 'vi' ? 'Tưới vừa' : 'Medium' },
                { mm: 40, lbl: L === 'vi' ? 'Tưới nhiều' : 'Heavy' },
              ]
            : [
                { mm: 0, lbl: '0 mm' },
                { mm: 20, lbl: `20 mm (-${f.scaleMode === 'smallholder' ? 60 : 120} WU)` },
                { mm: 40, lbl: `40 mm (-${f.scaleMode === 'smallholder' ? 120 : 240} WU)` },
              ]
          ).map((o) => `<button type="button" class="dec-seg-btn dec-irr-btn ${state.weekIrrigMm === o.mm ? 'active' : ''}" data-mm="${o.mm}">${o.lbl}</button>`).join('')}
        </div>
      </div>

      ${(() => {
        const curWeekNum = f.currentWeek || 1;
        const kidProgressive = isKid && !state.isDemoMode && !state.kidUnlockAll;
        const showFert = !kidProgressive || curWeekNum >= 2;
        const showAdvanced = !kidProgressive || curWeekNum >= 3;
        return `
      <div class="${showFert ? '' : 'hidden'}">
        <div class="cozy-sec-head" style="margin-bottom:4px">
          <span>${isKid ? '🌱' : '🧪'} ${isKid ? (L === 'vi' ? '2. Bón dinh dưỡng' : '2. Feed Soil') : (L === 'vi' ? '2. Bón phân cả 9 thửa' : '2. Fertilize All 9')}</span>
          ${isKid ? fertKidBadge : `<span class="${rain7d >= 35 ? 'warn-txt' : 'muted'}" style="font-size:0.68rem">${rain7d >= 35 ? (L === 'vi' ? '⚠️ Sắp mưa!' : '⚠️ Rain risk!') : (L === 'vi' ? 'Ít rửa trôi' : 'Low runoff')}</span>`}
        </div>
        <div class="dec-seg-row">
          <button type="button" class="dec-seg-btn dec-fert-btn ${state.weekFertMode === 'none' ? 'active' : ''}" data-fmode="none">${isKid ? (L === 'vi' ? 'Chưa bón' : 'Skip') : (L === 'vi' ? 'Giữ (0)' : 'Skip (0)')}</button>
          <button type="button" class="dec-seg-btn dec-fert-btn ${state.weekFertMode === 'organic' ? 'active' : ''}" data-fmode="organic">♻️ ${L === 'vi' ? `Hữu cơ (${orgCost})` : `Organic (${orgCost})`}</button>
          <button type="button" class="dec-seg-btn dec-fert-btn ${state.weekFertMode === 'urea' ? 'active' : ''}" data-fmode="urea">🧪 ${isKid ? (L === 'vi' ? 'Hóa học (35)' : 'Chemical (35)') : 'Urea (35)'}</button>
        </div>
      </div>

      <div class="${showAdvanced ? '' : 'hidden'}">
        <div class="cozy-sec-head" style="margin-bottom:4px">
          <span>🐾 ${isKid ? (L === 'vi' ? `3. Chăm vật nuôi (${barns.length}/6)` : `3. Animals (${barns.length}/6)`) : (L === 'vi' ? `3. Gia súc & Chuồng (${barns.length}/6)` : `3. Livestock & Barn (${barns.length}/6)`)}</span>
          ${isKid ? herdKidBadge : `<span class="${obs.thi >= 78 ? 'err-txt' : 'ok-txt'}">THI ${obs.thi}</span>`}
        </div>
        <div class="res-toggle-row">
          <button type="button" class="dec-seg-btn ${outside ? 'active' : ''}" id="dec-barn-out">🌿 ${L === 'vi' ? 'Thả bãi cỏ' : 'Pasture'}</button>
          <button type="button" class="dec-seg-btn ${!outside ? 'active' : ''}" id="dec-barn-in">🏠 ${L === 'vi' ? 'Vào chuồng' : 'In Barn'}</button>
        </div>
        <div class="cockpit-sub-actions" style="margin-top:5px">
          <button type="button" class="btn-outline" style="padding:5px 6px;font-size:0.71rem" id="dec-buy-animals">🐾 ${L === 'vi' ? 'Mua vật nuôi' : 'Buy Animals'}</button>
          <button type="button" class="btn-outline ${bUpg.hasCooler ? 'active' : ''}" style="padding:5px 6px;font-size:0.71rem" id="dec-quick-cooler">❄️ ${bUpg.hasCooler ? (L === 'vi' ? 'Quạt mát: BẬT' : 'Cooler: ON') : (L === 'vi' ? 'Quạt mát (120)' : 'Cooler (120)')}</button>
        </div>
      </div>

      <div class="${showAdvanced ? '' : 'hidden'}">
        <div class="cozy-sec-head" style="margin-bottom:4px">
          <span>🛡️ ${isKid ? (L === 'vi' ? '4. Bảo vệ ruộng' : '4. Protect Farm') : (L === 'vi' ? '4. Công trình (9 thửa)' : '4. Farm Structures (All 9)')}</span>
        </div>
        <div class="cockpit-sub-actions">
          <button type="button" class="dec-seg-btn ${fUpg.hasMulch ? 'active' : ''}" id="dec-build-mulch">🌾 ${fUpg.hasMulch ? (L === 'vi' ? 'Phủ rơm ✓' : 'Mulch ✓') : (L === 'vi' ? 'Phủ rơm (80)' : 'Mulch (80)')}</button>
          <button type="button" class="dec-seg-btn ${fUpg.hasLevee ? 'active' : ''}" id="dec-build-levee">🛡️ ${fUpg.hasLevee ? (L === 'vi' ? 'Bờ bao ✓' : 'Levee ✓') : (L === 'vi' ? 'Bờ bao (140)' : 'Levee (140)')}</button>
        </div>
      </div>
      ${(!showFert || !showAdvanced)
        ? `<div class="info-banner cozy-banner-sm" style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;font-size:0.70rem">
            <span>🔓 ${!showFert
              ? (L === 'vi' ? 'Tuần 2 mở Bón phân · Tuần 3 mở Vật nuôi & Công trình' : 'Wk 2 unlocks Fertilizer · Wk 3 unlocks Animals & Builds')
              : (L === 'vi' ? 'Tuần 3 mở Vật nuôi & Công trình bảo vệ' : 'Wk 3 unlocks Animals & Farm Structures')}</span>
            <button type="button" class="btn-outline" id="btn-kid-unlock-all" style="padding:3px 7px;font-size:0.68rem;white-space:nowrap">${L === 'vi' ? 'Mở ngay' : 'Unlock all'}</button>
          </div>`
        : ''}`;
      })()}

      <button type="button" class="btn-outline" style="padding:7px 8px;font-size:0.74rem;font-weight:700" id="dec-gt-btn">
        🔍 ${isKid ? (L === 'vi' ? 'Ra ruộng kiểm tra sâu & độ ẩm' : 'Check Field for Pests & Moisture') : (L === 'vi' ? 'Thăm đồng & Cứu ô sâu/khô (±3%)' : 'Ground-Truth & Cure Stress (±3%)')}
      </button>

      ${ripeTiles.length > 0
        ? `<button type="button" class="cozy-harvest-btn" id="btn-harvest-all" style="margin:0;padding:8px 10px">🌾 ${L === 'vi' ? 'Thu hoạch 9 thửa & Báo cáo!' : 'Harvest All 9 & Report!'}</button>`
        : ''}
      ${f.emptyWeekWarned && !f.selectedCropId
        ? `<div class="err-txt" style="padding:5px 8px;border-radius:8px;background:rgba(239,68,68,0.14);border:1px solid #ef4444;font-size:0.69rem;line-height:1.3;font-weight:700">⚠️ ${L === 'vi' ? 'Ruộng đang trống chưa gieo giống! Bấm "🌱 Chọn cây trồng" hoặc bấm lại "Kết thúc tuần" nếu vẫn muốn bỏ trống.' : 'Field is empty! Click "🌱 Pick Crop" or click "End Week" again to skip anyway.'}</div>`
        : ''}
      ${f.readyForFinalHarvest && !f.finalHarvestDone
        ? `<button type="button" class="cozy-harvest-btn" id="btn-end-week" style="margin-top:auto">🌾 ${L === 'vi' ? 'Thu hoạch cả 9 thửa →' : 'Harvest All 9 Plots →'}</button>`
        : f.finalHarvestDone
          ? `<button type="button" class="cozy-primary-btn" id="btn-end-week" style="margin-top:auto">📊 ${L === 'vi' ? 'Xem Báo cáo Tổng kết →' : 'View Season Report →'}</button>`
          : `<button type="button" class="cozy-primary-btn" id="btn-end-week" style="margin-top:auto">✅ ${L === 'vi' ? `Kết thúc tuần ${f.currentWeek || 1} →` : `End Week ${f.currentWeek || 1} →`}</button>`}
    `;

    const pickCropBtn = leftEl.querySelector('#btn-pick-farm-crop');
    if (pickCropBtn) pickCropBtn.onclick = openFarmCropPickerModal;
    const unlockAllBtn = leftEl.querySelector('#btn-kid-unlock-all');
    if (unlockAllBtn) unlockAllBtn.onclick = () => { state.kidUnlockAll = true; renderFarmScreen(); };
    const hAllBtn = leftEl.querySelector('#btn-harvest-all');
    if (hAllBtn) hAllBtn.onclick = harvestAllRipeTiles;
    leftEl.querySelectorAll('.dec-irr-btn').forEach((b) => {
      b.onclick = () => { state.weekIrrigMm = Number(b.dataset.mm); renderFarmScreen(); };
    });
    leftEl.querySelectorAll('.dec-fert-btn').forEach((b) => {
      b.onclick = () => { state.weekFertMode = b.dataset.fmode; renderFarmScreen(); };
    });
    leftEl.querySelector('#dec-barn-out').onclick = () => {
      state.farmCanvas?.setAnimalsOutside(true);
      f.animalsOutside = true;
      renderFarmScreen();
    };
    leftEl.querySelector('#dec-barn-in').onclick = () => {
      state.farmCanvas?.setAnimalsOutside(false);
      f.animalsOutside = false;
      renderFarmScreen();
    };
    leftEl.querySelector('#dec-buy-animals').onclick = openBarnControlModal;
    leftEl.querySelector('#dec-quick-cooler').onclick = () => {
      if (bUpg.hasCooler) { openBarnControlModal(); return; }
      if (f.coins < 120) { alert(L === 'vi' ? 'Không đủ 120 Xu!' : 'Need 120 Coins!'); return; }
      f.coins -= 120;
      f.barnUpgrades = { ...bUpg, hasCooler: true };
      (f.barns || []).forEach((br) => { br.hasCooler = true; });
      state.farmCanvas?.spawnPopupAtWorld(10.2, 2.8, -2.0, L === 'vi' ? '❄️ Đã bật quạt mát!' : '❄️ Barn Cooler ON!', '#0284c7');
      saveUserProgress();
      renderFarmScreen();
    };
    leftEl.querySelector('#dec-build-mulch').onclick = () => {
      if (fUpg.hasMulch) return;
      if (f.coins < 80) { alert(L === 'vi' ? 'Không đủ 80 Xu!' : 'Need 80 Coins!'); return; }
      f.coins -= 80;
      f.farmUpgrades = { ...fUpg, hasMulch: true };
      f.grid.forEach((t) => { t.hasMulch = true; });
      state.farmCanvas?.spawnPopupOnTile(4, L === 'vi' ? '🌾 Phủ rơm 9 thửa!' : '🌾 Mulch All 9!', '#15803d');
      saveUserProgress();
      renderFarmScreen();
    };
    leftEl.querySelector('#dec-build-levee').onclick = () => {
      if (fUpg.hasLevee) return;
      if (f.coins < 140) { alert(L === 'vi' ? 'Không đủ 140 Xu!' : 'Need 140 Coins!'); return; }
      f.coins -= 140;
      f.farmUpgrades = { ...fUpg, hasLevee: true };
      f.grid.forEach((t) => { t.hasLevee = true; });
      state.farmCanvas?.spawnPopupOnTile(4, L === 'vi' ? '🛡️ Bờ bao 9 thửa!' : '🛡️ Levees All 9!', '#0284c7');
      saveUserProgress();
      renderFarmScreen();
    };
    leftEl.querySelector('#dec-gt-btn').onclick = performGroundTruthing;
    leftEl.querySelector('#btn-end-week').onclick = () => {
      if (f.readyForFinalHarvest && !f.finalHarvestDone) {
        // Perform visible harvest on the 3D farm first, then show View Report button!
        const crop = state.profiles.crops.find((c) => c.id === f.selectedCropId) || state.profiles.crops[0];
        let totalTon = 0;
        let count = 0;
        f.grid.forEach((t) => {
          if (t.cropId) {
            const tonHa = Number(((crop.base_yield_kg_per_ha / 1000) * (t.yieldHealth || 0.85)).toFixed(2));
            totalTon += tonHa;
            count += 1;
            t.stage = 'empty';
            t.cropId = null;
          }
        });
        f.harvestedCount = (f.harvestedCount || 0) + count;
        f.totalHarvestedTonHa = Number(((f.totalHarvestedTonHa || 0) + totalTon).toFixed(2));
        f.coins += Math.round(totalTon * 14);
        f.finalHarvestDone = true;
        f.readyForFinalHarvest = false;
        playGameSfx('harvest');
        state.farmCanvas?.spawnPopupOnTile(4, L === 'vi' ? '🌾 Thu hoạch hoàn tất!' : '🌾 Harvest Complete!', '#15803d');
        f.alerts.unshift({
          type: 'ripe',
          text: L === 'vi'
            ? `🎉 Đã thu hoạch xong cả ${count} thửa! Bấm "📊 Xem Báo cáo Tổng kết →" để xem điểm 4 trụ cột & Stress-Test 10 năm.`
            : `🎉 Harvested all ${count} plots! Click "📊 View Season Report →" for your 4-pillar score & 10-year Stress-Test.`,
        });
        saveUserProgress();
        renderFarmScreen();
        return;
      }
      if (f.finalHarvestDone) {
        openReportScreen();
        return;
      }
      advanceOneWeek();
    };
  }

  // RIGHT PANEL: Last-Week Review & Alerts + Fixed Read-Only NASA Satellite Feed
  const rightEl = document.getElementById('nasa-sat-panel');
  if (rightEl) {
    rightEl.classList.toggle('basic-airy', isKid);
    const isGuidedWeek1 = (f.currentWeek || 1) === 1;
    let hint = L === 'vi'
      ? `🛰️ Tín hiệu tuần này: Dự báo mưa* ~${rain7d} mm vs ETc* ~${computeWeeklyCropETc(f)} mm · SMAP 5 cm: ${smapPct}% · SOM: ${Math.round(avgSom)}. Hãy tự cân nhắc nước & dinh dưỡng bên trái!`
      : `🛰️ Weekly Signal: Rain Forecast* ~${rain7d} mm vs ETc* ~${computeWeeklyCropETc(f)} mm · SMAP 5 cm: ${smapPct}% · SOM: ${Math.round(avgSom)}. Decide water & nutrients on the left!`;

    if (stressedPlots.length > 0 && state.viewOverlay === 'ndvi' && state.resLevel === 3) {
      hint = L === 'vi'
        ? `🎯 Ảnh nét HLS 30 m phát hiện đốm vàng cục bộ tại Thửa #${stressedPlots[0].tileNum}! Cần kiểm tra thực địa trước khi lây lan (-12% năng suất/tuần).`
        : `🎯 Sharp HLS 30 m revealed localized stress on Plot #${stressedPlots[0].tileNum}! Verify on the ground before it spreads (-12% yield/wk).`;
    } else if (stressedPlots.length > 0 && state.resLevel !== 3) {
      hint = L === 'vi'
        ? `📉 Tín hiệu MODIS 250 m: NDVI trung bình vùng hơi giảm bất thường nhưng ảnh bị gộp mờ cả 9 thửa. Hãy thử đổi độ phân giải ảnh bên trên để soi kỹ!`
        : `📉 MODIS 250 m signal: Mean regional NDVI dipped slightly, but coarse pixels blur all 9 plots. Try switching spatial resolution above to inspect!`;
    } else if (rain7d < 22 && avgMoist < 56) {
      hint = isGuidedWeek1
        ? (L === 'vi'
            ? `☀️ Gợi ý Tuần 1: Dự báo mưa* thấp (~${rain7d} mm < ETc*) & đất đang khô (${Math.round(avgMoist)}%) → Cân nhắc tưới 20–40 mm hoặc Phủ rơm!`
            : `☀️ Week 1 Tip: Low rain forecast* (~${rain7d} mm < ETc*) & dry soil (${Math.round(avgMoist)}%) → Consider 20–40 mm irrigation or Mulch!`)
        : (L === 'vi'
            ? `☀️ Tín hiệu khô hạn: Dự báo mưa* (~${rain7d} mm) thấp hơn nhiều so với nhu cầu cây ETc* (~${computeWeeklyCropETc(f)} mm).`
            : `☀️ Drought signal: Rain forecast* (~${rain7d} mm) is well below crop water demand ETc* (~${computeWeeklyCropETc(f)} mm).`);
    } else if (rain7d >= 65 && !f.farmUpgrades?.hasLevee) {
      hint = L === 'vi'
        ? `🌊 Tín hiệu bão/mưa lớn: Dự báo mưa* đạt ~${rain7d} mm! Rủi ro ngập úng (-8%) và rửa trôi đạm rất cao${f.scaleMode === 'commercial' ? ' (nhân 1.6× ở quy mô 57 ha)' : ''}.`
        : `🌊 Heavy storm signal: Rain forecast* ~${rain7d} mm! High waterlogging (-8%) and nitrogen runoff risk${f.scaleMode === 'commercial' ? ' (1.6× at 57 ha scale)' : ''}.`;
    } else if (rain7d >= 35) {
      hint = L === 'vi'
        ? `🌧️ Tín hiệu mưa ẩm: Dự báo mưa* (~${rain7d} mm) đã đáp ứng nhu cầu cây ETc* (~${computeWeeklyCropETc(f)} mm). Chú ý rủi ro rửa trôi đạm vô cơ!`
        : `🌧️ Wet week signal: Rain forecast* (~${rain7d} mm) meets crop ETc* (~${computeWeeklyCropETc(f)} mm). Watch out for synthetic nitrogen leaching!`;
    } else if (obs.thi >= 78 && barns.length > 0 && outside) {
      hint = L === 'vi'
        ? `🔥 Tín hiệu nhiệt–ẩm vật nuôi: NASA THI = ${obs.thi} (ngưỡng stress nhiệt ≥ 78) trong khi đàn đang ở ngoài bãi cỏ!`
        : `🔥 Livestock heat signal: NASA THI = ${obs.thi} (heat-stress threshold ≥ 78) while herd is grazing outside!`;
    } else if (smapGap) {
      hint = L === 'vi'
        ? `⚠️ Giới hạn cảm biến SMAP: Độ ẩm lớp mặt 5 cm (${smapPct}%) có thể lệch với tầng rễ sâu. Bấm Thăm đồng để hiệu chỉnh sai số về ±3%!`
        : `⚠️ SMAP sensor limit: Top 5 cm moisture (${smapPct}%) may diverge from deeper roots. Ground-Truth to calibrate to ±3%!`;
    }

    const rev = f.lastWeekReview;
    const reviewHtml = rev
      ? `
        <div class="week-review-card">
          <div style="font-weight:800;font-size:0.74rem;margin-bottom:3px">📋 ${L === 'vi' ? `Đánh giá Tuần ${rev.week} vừa qua` : `Week ${rev.week} Review`}</div>
          ${(rev.mistakes || []).slice(0, 2).map((m) => `<div class="err-txt" style="font-size:0.7rem;line-height:1.35">${m}</div>`).join('')}
          ${(rev.goodMoves || []).slice(0, 2).map((g) => `<div class="ok-txt" style="font-size:0.7rem;line-height:1.35">${g}</div>`).join('')}
        </div>
      `
      : '';

    const layerMeta = {
      natural: { title: L === 'vi' ? 'Chế độ Nhìn tự nhiên (3D)' : 'Natural 3D Farm View', range: L === 'vi' ? 'Chọn 1 lớp vệ tinh bên trên' : 'Pick a satellite layer above', grad: 'linear-gradient(90deg,#9a6b3b,#4ade80,#16a34a)' },
      ndvi: { title: 'NDVI (HLS / MODIS)', range: L === 'vi' ? '0.2 (Vàng yếu) → 0.8+ (Xanh tốt)' : '0.2 (Sparse) → 0.8+ (Lush)', grad: 'linear-gradient(90deg,#eab308,#84cc16,#16a34a)' },
      smap: { title: 'POWER GWETTOP (0–5 cm)', range: L === 'vi' ? 'Cam khô (<38%) → Xanh ẩm' : 'Dry (<38%) → Wet', grad: 'linear-gradient(90deg,#f59e0b,#86efac,#38bdf8)' },
      gpm: { title: 'POWER PRECTOTCORR', range: '0 mm → >35 mm/tuần', grad: 'linear-gradient(90deg,#e0f2fe,#60a5fa,#1d4ed8)' },
      thermal: { title: 'NASA T2M + NOAA THI', range: 'THI <72 (Mát) → ≥78 (Nóng)', grad: 'linear-gradient(90deg,#86efac,#fbbf24,#f87171)' },
    };
    const curLeg = layerMeta[state.viewOverlay] || layerMeta.ndvi;

    let kidHint = L === 'vi'
      ? '✨ Vườn đang ổn định! Bấm thử 1 nút vệ tinh ở trên rồi chọn việc làm bên trái nhé!'
      : '✨ Farm looks steady! Tap a satellite button above, then pick your actions on the left!';
    if (stressedPlots.length > 0 && state.resLevel === 3) {
      kidHint = L === 'vi'
        ? `🎯 Kính rõ nét phát hiện Thửa #${stressedPlots[0].tileNum} bị sâu/khô! Hãy bấm "🔍 Ra ruộng kiểm tra sâu & độ ẩm" bên trái để cứu cây nhé!`
        : `🎯 Sharp view spotted trouble on Plot #${stressedPlots[0].tileNum}! Click "Check Field" on the left to save it!`;
    } else if (stressedPlots.length > 0 && state.resLevel !== 3) {
      kidHint = L === 'vi'
        ? '🌫️ Kính nhìn xa đang hơi mờ! Bấm nút "🔍 Rõ nét (30 m)" bên trên để tìm xem ô cây nào đang bị sâu nhé!'
        : '🌫️ Blurry view! Tap "🔍 Sharp (30 m)" above to spot which plot has pests!';
    } else if (rain7d < 22 && avgMoist < 56) {
      kidHint = L === 'vi'
        ? '☀️ Tuần tới ít mưa và đất hơi khô! Bạn nhớ chọn "Tưới vừa" hoặc "🌾 Phủ rơm" cho cây khỏi khát nhé!'
        : '☀️ Dry week ahead! Choose "Medium" water or "🌾 Mulch" so your plants stay happy!';
    } else if (rain7d >= 65 && !f.farmUpgrades?.hasLevee) {
      kidHint = L === 'vi'
        ? '⛈️ Tuần tới sắp có mưa rất to! Chọn "Không tưới", đừng bón Hóa học và xây thêm "🛡️ Bờ bao" nhé!'
        : '⛈️ Heavy storm coming! Pick "No Water", skip Chemical fertilizer, and build a "🛡️ Levee"!';
    } else if (rain7d >= 35) {
      kidHint = L === 'vi'
        ? '🌧️ Tuần tới trời sẽ mưa đủ nước! Bạn cứ chọn "Không tưới" và bón "♻️ Hữu cơ" thôi nhé!'
        : '🌧️ Plenty of rain coming! Choose "No Water" and use "♻️ Organic" fertilizer!';
    } else if (obs.thi >= 78 && barns.length > 0 && outside) {
      kidHint = L === 'vi'
        ? '🥵 Trời đang rất nóng! Hãy bấm "🏠 Vào chuồng" bên trái để các bạn vật nuôi trú mát nhé!'
        : '🥵 It is very hot! Click "🏠 In Barn" on the left so your animals stay cool!';
    }

    const rainBarPct = Math.min(100, Math.max(8, Math.round((rain7d / 60) * 100)));
    const moistBarPct = Math.min(100, Math.max(10, estSatMoist));
    const moistCol = estSatMoist < 38 ? '#f59e0b' : estSatMoist > 82 ? '#0284c7' : '#22c55e';
    const heatBarPct = Math.min(100, Math.max(15, Math.round(((obs.thi - 50) / 40) * 100)));
    const heatCol = obs.thi >= 78 ? '#ef4444' : obs.thi >= 72 ? '#f59e0b' : '#22c55e';

    rightEl.innerHTML = isKid
      ? `
        <div class="cockpit-panel-head">
          <span>🛰️ ${L === 'vi' ? 'Kính thần Vệ tinh NASA' : 'NASA Satellite View'}</span>
          <button type="button" class="cozy-chip-btn" id="sat-open-worldmap" style="padding:2px 7px;font-size:0.68rem">🗺️ ${L === 'vi' ? 'Bản đồ' : 'Map'}</button>
        </div>
        <div class="kid-quest-pill ${f.satCheckedThisWeek ? 'done' : ''}">
          ${f.satCheckedThisWeek
            ? (L === 'vi' ? '✅ Giỏi lắm! Bạn được thưởng +10 Xu cuối tuần!' : '✅ Awesome! +10 Bonus Coins at week end!')
            : (L === 'vi' ? '🎁 Bấm 1 nút soi vệ tinh bên dưới để nhận +10 Xu!' : '🎁 Tap a satellite lens below for +10 Coins!')}
        </div>
        ${reviewHtml}
        <div class="nasa-layer-grid">
          <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'ndvi' ? 'active' : ''}" data-ov="ndvi">🌿 ${L === 'vi' ? 'Soi cây xanh' : 'Plant Health'}</button>
          <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'smap' ? 'active' : ''}" data-ov="smap">💧 ${L === 'vi' ? 'Soi ẩm đất' : 'Soil Water'}</button>
          <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'gpm' ? 'active' : ''}" data-ov="gpm">🌧️ ${L === 'vi' ? 'Xem mây mưa' : 'Rain Clouds'}</button>
          <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'thermal' ? 'active' : ''}" data-ov="thermal">🌡️ ${L === 'vi' ? 'Xem nắng nóng' : 'Heat View'}</button>
        </div>
        <div class="res-toggle-row">
          <button type="button" class="dec-seg-btn ${state.resLevel === 3 ? 'active' : ''}" id="sat-res-30">🔍 ${L === 'vi' ? 'Rõ nét (30 m)' : 'Sharp (30 m)'}</button>
          <button type="button" class="dec-seg-btn ${state.resLevel !== 3 ? 'active' : ''}" id="sat-res-250">🌫️ ${L === 'vi' ? 'Nhìn xa (250 m)' : 'Blurry (250 m)'}</button>
        </div>
        <div class="kid-meter-stack">
          <div class="kid-meter-card">
            <div class="kid-meter-head">
              <span>🌧️ ${L === 'vi' ? 'Mưa tuần tới' : 'Rain Next Week'}</span>
              <span>${rain7d >= 35 ? (L === 'vi' ? 'Mưa nhiều' : 'Lots of rain') : rain7d >= 18 ? (L === 'vi' ? 'Mưa vừa' : 'Some rain') : (L === 'vi' ? 'Ít mưa' : 'Dry')} (~${rain7d} mm)</span>
            </div>
            <div class="kid-meter-track"><div class="kid-meter-fill" style="width:${rainBarPct}%;background:#0ea5e9"></div></div>
          </div>
          <div class="kid-meter-card">
            <div class="kid-meter-head">
              <span>💧 ${L === 'vi' ? 'Độ ẩm & Sức khỏe đất' : 'Soil Moisture & Health'}</span>
              <span>~${estSatMoist}% · ${L === 'vi' ? 'Màu mỡ' : 'Fertile'} ${avgSom}</span>
            </div>
            <div class="kid-meter-track"><div class="kid-meter-fill" style="width:${moistBarPct}%;background:${moistCol}"></div></div>
          </div>
          <div class="kid-meter-card">
            <div class="kid-meter-head">
              <span>🌡️ ${L === 'vi' ? 'Thời tiết cho vật nuôi' : 'Weather for Animals'}</span>
              <span class="${obs.thi >= 78 ? 'err-txt' : 'ok-txt'}">${obs.thi >= 78 ? (L === 'vi' ? 'Nóng bức!' : 'Very hot!') : (L === 'vi' ? 'Dễ chịu' : 'Comfortable')} (${Math.round(obs.t2m)}°C)</span>
            </div>
            <div class="kid-meter-track"><div class="kid-meter-fill" style="width:${heatBarPct}%;background:${heatCol}"></div></div>
          </div>
        </div>
        <div class="trap-banner" style="margin-top:auto;font-size:0.74rem;line-height:1.45">${kidHint}</div>
      `
      : `
        <div class="cockpit-panel-head">
          <span>🛰️ ${L === 'vi' ? 'Trạm Vệ tinh NASA' : 'NASA Satellite Feed'}</span>
          <button type="button" class="cozy-chip-btn" id="sat-open-worldmap" style="padding:2px 7px;font-size:0.68rem">🗺️ ${L === 'vi' ? 'Bản đồ' : 'Map'}</button>
        </div>
        <div class="kid-quest-pill ${f.satCheckedThisWeek ? 'done' : ''}">
          ${f.satCheckedThisWeek
            ? (L === 'vi' ? '✅ Đã soi vệ tinh tuần này (+10 Xu cuối tuần!)' : '✅ Satellite checked (+10 Coins at week end!)')
            : (L === 'vi' ? '🎯 Bấm 1 lớp ảnh bên dưới để soi thực địa (+10 Xu!)' : '🎯 Click a satellite layer below to inspect (+10 Coins!)')}
        </div>
        ${reviewHtml}
        <div class="nasa-layer-grid">
          <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'ndvi' ? 'active' : ''}" data-ov="ndvi">🌿 NDVI</button>
          <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'smap' ? 'active' : ''}" data-ov="smap">💧 POWER 0–5cm</button>
          <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'gpm' ? 'active' : ''}" data-ov="gpm">🌧️ GPM ${L === 'vi' ? 'Mưa' : 'Rain'}</button>
          <button type="button" class="nasa-layer-btn ${state.viewOverlay === 'thermal' ? 'active' : ''}" data-ov="thermal">🌡️ ${L === 'vi' ? 'Nhiệt THI' : 'THI'}</button>
        </div>
        <div class="tablet-legend-box" style="margin:0">
          <div style="display:flex;justify-content:space-between;font-weight:700;font-size:0.71rem"><span>${curLeg.title}</span></div>
          <div class="tablet-legend-bar" style="background:${curLeg.grad}"></div>
          <div class="muted" style="font-size:0.68rem">${curLeg.range}</div>
        </div>
        <div>
          <div class="cozy-sec-head" style="margin-bottom:4px">
            <span>🔍 ${L === 'vi' ? 'Độ phân giải ảnh' : 'Spatial Resolution'}</span>
            <span class="muted" style="font-size:0.68rem">${state.resLevel === 3 ? (L === 'vi' ? '30 m/ô' : '30 m/plot') : (L === 'vi' ? '250 m gộp mờ' : '250 m blurred')}</span>
          </div>
          <div class="res-toggle-row">
            <button type="button" class="dec-seg-btn ${state.resLevel === 3 ? 'active' : ''}" id="sat-res-30">HLS 30 m</button>
            <button type="button" class="dec-seg-btn ${state.resLevel !== 3 ? 'active' : ''}" id="sat-res-250">MODIS 250 m</button>
          </div>
        </div>
        <div class="cozy-specs" style="font-size:0.73rem">
          <div class="cozy-spec-row" title="NASA POWER GWETTOP (0–5 cm modeled relative saturation)"><span>💧 ${L === 'vi' ? 'POWER GWETTOP (0–5 cm)' : 'POWER GWETTOP (0–5 cm)'}</span><strong>${smapPct}%</strong></div>
          <div class="cozy-spec-row" title="${L === 'vi' ? 'Nhu cầu nước mô hình hóa từ T2M NASA POWER & hệ số cây trồng Kc' : 'Modeled crop ETc from NASA POWER T2M & crop stage Kc'}"><span>🌿 ${L === 'vi' ? 'Nhu cầu ETc* (Mô hình)' : 'Crop ETc* (Model)'}</span><strong>~${computeWeeklyCropETc(f)} mm</strong></div>
          <div class="cozy-spec-row" title="${L === 'vi' ? 'Dự báo mô phỏng 7 ngày có nhiễu ±15% dựa trên chuỗi NASA POWER PRECTOTCORR' : 'Modeled 7-day forecast (±15% noise) derived from NASA POWER PRECTOTCORR'}"><span>🌧️ ${L === 'vi' ? 'Dự báo mưa 7d* (POWER ±15%)' : '7d Rain Fcst* (POWER ±15%)'}</span><strong class="${rain7d >= 35 ? 'ok-txt' : rain7d < 15 ? 'warn-txt' : ''}">~${rain7d} mm</strong></div>
          <div class="cozy-spec-row" title="NASA POWER T2M & RH2M (Real)"><span>🌡️ POWER T2M · THI</span><strong class="${obs.thi >= 78 ? 'err-txt' : ''}">${obs.t2m}°C · ${obs.thi}</strong></div>
          <div class="cozy-spec-row"><span>⛰️ NASADEM (#${sel.tileNum})</span><strong>${sel.scanned ? `${sel.elevationM}m · ${sel.slopeDeg}°` : `🌫️ ±${unc}%`}</strong></div>
        </div>
        <div class="trap-banner" style="margin-top:auto;font-size:0.72rem;line-height:1.4">${hint}</div>
      `;
    rightEl.querySelectorAll('.nasa-layer-btn').forEach((b) => {
      b.onclick = () => {
        state.viewOverlay = state.viewOverlay === b.dataset.ov ? 'natural' : b.dataset.ov;
        if (b.dataset.ov !== 'thermal') state.activeLayer = b.dataset.ov;
        f.satCheckedThisWeek = true;
        playGameSfx('radar');
        renderFarmScreen();
      };
    });
    rightEl.querySelector('#sat-res-30').onclick = () => {
      state.resLevel = 3;
      if (state.viewOverlay === 'natural') state.viewOverlay = 'ndvi';
      f.satCheckedThisWeek = true;
      playGameSfx('radar');
      renderFarmScreen();
    };
    rightEl.querySelector('#sat-res-250').onclick = () => {
      state.resLevel = 2;
      if (state.viewOverlay === 'natural') state.viewOverlay = 'ndvi';
      playGameSfx('radar');
      renderFarmScreen();
    };
    rightEl.querySelector('#sat-open-worldmap').onclick = openTablet;
  }

  // BOTTOM: Harvest Progress Bar + Season Timeline (ONLY shown once player has chosen a crop!)
  const tlEl = document.getElementById('weekly-timeline-bar');
  if (tlEl) {
    if (!f.selectedCropId) {
      tlEl.classList.add('hidden');
      tlEl.innerHTML = '';
    } else {
      tlEl.classList.remove('hidden');
    }
  }
  if (tlEl && f.selectedCropId) {
    const curW = f.currentWeek || 1;
    const totW = f.totalWeeks || 12;

    // Show selected plot's crop progress, or fallback to furthest-along crop on farm
    let focusTile = sel.cropId ? sel : null;
    if (!focusTile) {
      const allGrowing = f.grid.filter((t) => Boolean(t.cropId));
      if (allGrowing.length) {
        focusTile = allGrowing.reduce((best, cur) => {
          const pBest = best.gdd / cropsMap[best.cropId].gdd_maturity;
          const pCur = cur.gdd / cropsMap[cur.cropId].gdd_maturity;
          return pCur > pBest ? cur : best;
        }, allGrowing[0]);
      }
    }

    let harvestHtml = '';
    if (focusTile && focusTile.cropId) {
      const fcCrop = cropsMap[focusTile.cropId];
      const cWeeks = getCropTargetWeeks(fcCrop);
      const pct = Math.min(100, Math.round((focusTile.gdd / fcCrop.gdd_maturity) * 100));
      const remWeeks = pct >= 100 ? 0 : Math.max(1, Math.ceil(((100 - pct) / 100) * cWeeks));
      const stageMapVi = { sprouting: 'Nảy mầm', vegetative: 'Đẻ nhánh / Lớn nhanh', flowering: 'Trổ bông / Kết hạt', ripe: 'Đã chín vàng 100%!' };
      const stageMapEn = { sprouting: 'Sprouting', vegetative: 'Vegetative Growth', flowering: 'Flowering', ripe: '100% Ripe & Ready!' };
      const stgTxt = L === 'vi' ? (stageMapVi[focusTile.stage] || 'Đang lớn') : (stageMapEn[focusTile.stage] || 'Growing');

      harvestHtml = `
        <div class="harvest-progress-wrap">
          <div class="harvest-progress-head">
            <span>
              <strong>🌾 ${L === 'vi' ? 'Tiến trình thu hoạch' : 'Harvest Progress'} (${L === 'vi' ? 'Thửa' : 'Plot'} #${focusTile.tileNum} · ${fcCrop.icon} ${fcCrop.name[L]}):</strong>
              <strong style="color:var(--primary);margin-left:4px">${pct}%</strong>
              <span class="muted">· ${stgTxt} (${pct >= 100 ? (L === 'vi' ? 'Thu hoạch ngay!' : 'Harvest now!') : (L === 'vi' ? `Chu kỳ ${cWeeks} tuần · Còn ~${remWeeks} tuần` : `${cWeeks}w cycle · ~${remWeeks}w left`)})</span>
            </span>
            ${pct >= 100
              ? `<button type="button" class="cozy-chip-btn" id="tl-harvest-now" style="background:#eab308;color:#0f172a;font-weight:800">🌾 ${L === 'vi' ? 'Thu hoạch ngay!' : 'Harvest Now!'}</button>`
              : `<span class="muted">${L === 'vi' ? `Đang trồng ${plantedCount}/9 thửa` : `${plantedCount}/9 plots planted`}</span>`}
          </div>
          <div class="harvest-progress-track">
            <div class="harvest-progress-fill" style="width:${pct}%"></div>
          </div>
        </div>
      `;
    } else {
      harvestHtml = `
        <div class="harvest-progress-wrap">
          <div class="harvest-progress-head">
            <span><strong>🌱 ${L === 'vi' ? 'Tiến trình thu hoạch:' : 'Harvest Progress:'}</strong> <span class="muted">${L === 'vi' ? '0% — Chưa gieo cây! Hãy chọn 1 thửa đất và bấm "🌱 Chọn giống" ở cột trái.' : '0% — No crops planted yet! Click "🌱 Pick Crop" on the left.'}</span></span>
            <span class="muted">${L === 'vi' ? `Đã thu: ${f.harvestedCount} vụ` : `Harvested: ${f.harvestedCount}`}</span>
          </div>
          <div class="harvest-progress-track">
            <div class="harvest-progress-fill" style="width:0%"></div>
          </div>
        </div>
      `;
    }

    tlEl.innerHTML = `
      ${harvestHtml}
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.74rem">
        <span><strong>📅 ${L === 'vi' ? `Lịch mùa vụ ${totW} tuần (Đang ở Tuần ${curW}/${totW})` : `${totW}-Week Season Calendar (Week ${curW}/${totW})`}</strong></span>
        <span class="muted">${L === 'vi' ? 'Mỗi lần Kết thúc tuần = 7 ngày dữ liệu NASA thật' : 'Each End Week = 7 days of real NASA data'}</span>
      </div>
      <div class="week-pills-row">
        ${Array.from({ length: totW }, (_, i) => {
          const w = i + 1;
          const cls = w < curW ? 'done' : w === curW ? 'current' : '';
          return `<div class="week-pill ${cls}">${L === 'vi' ? 'T' : 'W'}${w}</div>`;
        }).join('')}
      </div>
    `;
    const tlHarvBtn = tlEl.querySelector('#tl-harvest-now');
    if (tlHarvBtn) tlHarvBtn.onclick = harvestAllRipeTiles;
  }

  // Quick Mission Progress Pill (Quick Demo OR Live Campaign Objective OR Dynasty Rotation Streak)
  const qmEl = document.getElementById('quick-mission-bar');
  if (qmEl) {
    if (state.isDemoMode) {
      qmEl.classList.remove('hidden');
      const s1 = f.grid.some((t) => Boolean(t.cropId)) || f.harvestedCount > 0;
      const s2 = f.trapsAvoided > 0 || f.grid.some((t, i) => i !== 4 && t.scanned);
      const s3 = f.harvestedCount > 0;
      qmEl.innerHTML = `
        <span class="qm-step ${s1 ? 'done' : 'current'}">${s1 ? '✓' : '1.'} 🌱 ${L === 'vi' ? 'Gieo giống' : 'Plant'}</span>
        <span>→</span>
        <span class="qm-step ${s2 ? 'done' : s1 ? 'current' : ''}">${s2 ? '✓' : '2.'} 🔍 ${isKid ? (L === 'vi' ? 'Kiểm tra sâu' : 'Check Field') : (L === 'vi' ? 'Thăm đồng (±3%)' : 'Ground-Truth')}</span>
        <span>→</span>
        <span class="qm-step clickable ${s3 ? 'done' : s2 ? 'current' : ''}" id="qm-report-link">${s3 ? '✓' : '3.'} 📊 ${L === 'vi' ? 'Thu hoạch & Kết quả' : 'Harvest & Report'}</span>
      `;
      const rLink = qmEl.querySelector('#qm-report-link');
      if (rLink) rLink.onclick = openReportScreen;
    } else if (activeCamp) {
      qmEl.classList.remove('hidden');
      const tg = activeCamp.target || {};
      const checks = [];
      if (tg.minEnv) {
        const ok = sust.envScore >= tg.minEnv;
        checks.push(`<span class="qm-step ${ok ? 'done' : 'current'}">${ok ? '✅' : '⏳'} ${L === 'vi' ? 'Môi trường' : 'Env'}: ${sust.envScore}/${tg.minEnv}</span>`);
      }
      if (tg.minWater) {
        const ok = sust.waterScore >= tg.minWater;
        checks.push(`<span class="qm-step ${ok ? 'done' : 'current'}">${ok ? '✅' : '⏳'} ${L === 'vi' ? 'Nước' : 'Water'}: ${sust.waterScore}/${tg.minWater}</span>`);
      }
      if (tg.minSom) {
        const ok = avgSom >= tg.minSom;
        checks.push(`<span class="qm-step ${ok ? 'done' : 'current'}">${ok ? '✅' : '⏳'} SOM: ${avgSom}/${tg.minSom}%</span>`);
      }
      if (tg.minLivestock) {
        const ok = barns.length >= tg.minLivestock;
        checks.push(`<span class="qm-step ${ok ? 'done' : 'current'}">${ok ? '✅' : '⏳'} ${L === 'vi' ? 'Đàn' : 'Herd'}: ${barns.length}/${tg.minLivestock}</span>`);
      }
      qmEl.innerHTML = `
        <span class="qm-step current" style="background:${activeCamp.atmosphere.bgTint};border-color:${activeCamp.atmosphere.accent}">${activeCamp.badgeIcon} ${L === 'vi' ? `Màn ${activeCamp.stageNum}` : `Stage ${activeCamp.stageNum}`} · ${activeCamp.climateTag[L]}</span>
        ${checks.join(' ')}
      `;
    } else if (f.gameMode === 'dynasty') {
      qmEl.classList.remove('hidden');
      qmEl.innerHTML = `
        <span class="qm-step current">📅 ${L === 'vi' ? `Luân canh Năm #${f.dynastyStreak || 1} (${state.startYear})` : `Rotation Year #${f.dynastyStreak || 1} (${state.startYear})`}</span>
        <span class="qm-step ${avgSom >= 75 ? 'done' : 'current'}">🪱 SOM: ${avgSom}%</span>
      `;
    } else {
      qmEl.classList.add('hidden');
    }
  }

  // Persistent AI Farmer Disaster Warning Bubble
  const bubbleEl = document.getElementById('ai-hello-bubble');
  if (bubbleEl) {
    let disasterMsg = '';
    let disasterType = '';
    if (rain7d >= 35) {
      disasterType = 'rain';
      disasterMsg = L === 'vi'
        ? (isKid ? `⛈️ Sắp mưa to (~${rain7d} mm)! Bấm hỏi mẹo!` : `⚠️ GPM báo mưa ~${rain7d} mm! Bấm xem mẹo!`)
        : (isKid ? `⛈️ Heavy rain (~${rain7d} mm)! Tap for tip!` : `⚠️ GPM ~${rain7d} mm rain! Click for tip!`);
    } else if (obs.thi >= 78 && barns.length > 0) {
      disasterType = 'heat';
      disasterMsg = L === 'vi'
        ? (isKid ? '🥵 Trời nóng lắm! Cho vật nuôi vào chuồng!' : `🔥 Nắng nóng THI ${obs.thi}! Đưa vật nuôi về chuồng!`)
        : (isKid ? '🥵 Very hot! Move animals to barn!' : `🔥 Heat THI ${obs.thi}! Shelter animals!`);
    } else if ((f.waterBudgetM3 ?? 900) < 180) {
      disasterType = 'drought';
      disasterMsg = L === 'vi'
        ? `💧 Nước còn ít (${f.waterBudgetM3} m³)! Tưới tiết kiệm nhé!`
        : `💧 Water budget low (${f.waterBudgetM3} m³)!`;
    }
    const dKey = disasterType ? `${f.dateStr}_${disasterType}` : '';
    state.currentDisasterKey = dKey;
    if (dKey && state.disasterAckKey !== dKey) {
      bubbleEl.textContent = disasterMsg;
      bubbleEl.classList.add('alert-active');
    } else {
      bubbleEl.textContent = L === 'vi' ? 'Hỏi Nông dân AI 👋' : 'Ask AI Farmer 👋';
      bubbleEl.classList.remove('alert-active');
    }
  }

  // Notification toast inside 3D stage
  const toastEl = document.getElementById('farm-alerts');
  if (toastEl) {
    toastEl.textContent = f.alerts.length ? f.alerts[0].text : (L === 'vi' ? '🛰️ Đồng ruộng ổn định' : '🛰️ All fields stable');
  }
}

function openSeedPickerModal(sel) {
  const f = state.farm;
  const L = state.lang;
  const ranked = state.profiles.crops
    .map((c) => ({ crop: c, ...evaluateTerrainCropSuitability(f.station.climatology, sel.elevationM, sel.slopeDeg, c, sel.areaHa) }))
    .sort((a, b) => b.score - a.score);

  showModal(L === 'vi' ? `🌱 Chọn giống cho Thửa #${sel.tileNum} (Hiện có ${f.coins} Xu)` : `🌱 Pick Seed for Plot #${sel.tileNum} (${f.coins} Coins)`, `
    <div class="muted" style="font-size:0.78rem;margin-bottom:6px">
      ${L === 'vi'
        ? 'Mỗi loài cây có số tuần thu hoạch cố định riêng và độ hợp khí hậu NASA + địa hình NASADEM khác nhau:'
        : 'Each crop has its own fixed maturity weeks and NASA climate + NASADEM terrain suitability:'}
    </div>
    <div class="dict-list" style="max-height:380px">
      ${ranked.map((r) => {
        const cost = f.antiSoftlockReady && r.crop.id === 'soybean' ? 0 : r.seedCost;
        const badgeCls = r.tier === 'best' ? 'suit-best' : r.tier === 'good' ? 'suit-good' : 'suit-poor';
        return `
          <div class="crop-shop-card ${r.tier === 'best' ? 'best' : ''}" style="flex-direction:row;justify-content:space-between;align-items:center;gap:10px">
            <div>
              <strong>${r.crop.icon} ${r.crop.name[L]}</strong>
              <span class="suit-badge ${badgeCls}" style="margin-left:4px">${r.score}%</span><br/>
              <span class="muted">⏱️ <strong>${r.targetWeeks} ${L === 'vi' ? 'tuần' : 'wks'}</strong> · ${r.terrainNote[L]} · ${L === 'vi' ? 'Thu dự kiến' : 'Est. harvest'} <strong>+~${r.estRevenue} Xu</strong></span>
            </div>
            <button type="button" class="btn-primary-sm modal-sow-btn" data-cid="${r.crop.id}" data-cost="${cost}">
              ${cost === 0 ? (L === 'vi' ? 'Miễn phí' : 'Free') : `${cost} Xu`}
            </button>
          </div>
        `;
      }).join('')}
    </div>
  `);
  document.querySelectorAll('.modal-sow-btn').forEach((b) => {
    b.onclick = () => {
      sowCropOnSelectedTile(b.dataset.cid, Number(b.dataset.cost), false);
      document.getElementById('action-modal').classList.add('hidden');
    };
  });
}

function openPlotEnhancementsModal() {
  const f = state.farm;
  const L = state.lang;
  const sel = f.grid[state.selectedTileIdx];
  const flowerHtml = state.profiles.flowers.map((fl) => {
    const active = sel.flowerId === fl.id;
    return `
      <div class="crop-shop-card ${active ? 'best' : ''}" style="flex-direction:row;justify-content:space-between;align-items:center;gap:8px">
        <div>
          <strong>${fl.icon} ${fl.name[L]}</strong> (+${fl.env_bonus} Env)<br/>
          <span class="muted">${fl.notes[L]}</span>
        </div>
        ${active
          ? `<span class="suit-badge suit-best">${L === 'vi' ? 'Đã trồng' : 'Planted'}</span>`
          : `<button type="button" class="btn-primary-sm enh-flower-btn" data-fid="${fl.id}" data-cost="${fl.cost_coins}">${fl.cost_coins} Xu</button>`}
      </div>
    `;
  }).join('');

  const defItems = [
    { key: 'hasMulch', cost: 50, built: Boolean(sel.hasMulch), name: L === 'vi' ? '🌾 Phủ rơm giữ ẩm' : '🌾 Mulch Cover', desc: L === 'vi' ? 'Giảm 22% bốc hơi nước tuần khô hạn.' : 'Cuts evaporation by 22% in dry weeks.' },
    { key: 'hasLevee', cost: 120, built: Boolean(sel.hasLevee), name: L === 'vi' ? '🛡️ Bờ bao sinh thái' : '🛡️ Ecological Levee', desc: L === 'vi' ? 'Chặn 40% rửa trôi đạm trên đất dốc NASADEM.' : 'Blocks 40% nitrogen runoff on sloped plots.' },
  ];

  showModal(L === 'vi' ? `🌸 Hoa sinh thái & Bờ bao — Thửa #${sel.tileNum}` : `🌸 Border Flowers & Defenses — Plot #${sel.tileNum}`, `
    <div class="small-label" style="margin-top:0">🌸 ${L === 'vi' ? 'Trồng hoa viền bờ (Tăng thụ phấn & Môi trường):' : 'Border Flowers (Boost Pollination & Env):'}</div>
    <div class="dict-list">${flowerHtml}</div>
    <div class="small-label">🛡️ ${L === 'vi' ? 'Công trình bảo vệ đất & nước trên thửa này:' : 'Soil & Water Protection on this plot:'}</div>
    <div class="dict-list">
      ${defItems.map((it) => `
        <div class="crop-shop-card" style="flex-direction:row;justify-content:space-between;align-items:center;gap:8px">
          <div><strong>${it.name}</strong><br/><span class="muted">${it.desc}</span></div>
          ${it.built
            ? `<span class="suit-badge suit-best">${L === 'vi' ? 'Đã xây' : 'Built'}</span>`
            : `<button type="button" class="btn-primary-sm enh-def-btn" data-key="${it.key}" data-cost="${it.cost}">${it.cost} Xu</button>`}
        </div>
      `).join('')}
    </div>
  `);

  document.querySelectorAll('.enh-flower-btn').forEach((b) => {
    b.onclick = () => {
      const cost = Number(b.dataset.cost);
      if (f.coins < cost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
      const fl = state.profiles.flowers.find((x) => x.id === b.dataset.fid);
      f.coins -= cost;
      sel.flowerId = fl.id;
      f.envScore = Math.min(100, f.envScore + fl.env_bonus);
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, `+${fl.icon}`, '#eab308');
      saveUserProgress();
      renderFarmScreen();
      openPlotEnhancementsModal();
    };
  });
  document.querySelectorAll('.enh-def-btn').forEach((b) => {
    b.onclick = () => {
      const cost = Number(b.dataset.cost);
      if (f.coins < cost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
      f.coins -= cost;
      sel[b.dataset.key] = true;
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, L === 'vi' ? '🛡️ Đã xây!' : '🛡️ +Built', '#0284c7');
      saveUserProgress();
      renderFarmScreen();
      openPlotEnhancementsModal();
    };
  });
}

function openFarmCropPickerModal() {
  const f = state.farm;
  if (!f || f.selectedCropId) return;
  const L = state.lang;
  const st = f.station;
  const ranked = state.profiles.crops
    .map((c) => ({ crop: c, ...evaluateTerrainCropSuitability(st.climatology, st.elevation_m, st.slope_deg, c, 6) }))
    .sort((a, b) => b.score - a.score);

  showModal(
    L === 'vi' ? '🌱 Chọn 1 giống cây gieo cho cả 9 thửa (57 ha)' : '🌱 Choose 1 Crop for All 9 Plots (57 ha)',
    `
      <div class="muted" style="font-size:0.78rem;margin-bottom:8px">
        ${L === 'vi'
          ? 'Giống cây bạn chọn sẽ được gieo đồng loạt cho cả 9 thửa ruộng và xác định số tuần của mùa vụ (miễn phí hạt giống đầu vụ).'
          : 'Your chosen crop will be sown across all 9 plots and sets the season duration (starter seeds included).'}
      </div>
      <div style="display:flex;flex-direction:column;gap:7px">
        ${ranked.map((r) => {
          const badgeCls = r.tier === 'best' ? 'suit-best' : r.tier === 'good' ? 'suit-good' : 'suit-poor';
          const tierTxt = r.tier === 'best' ? (L === 'vi' ? 'Rất hợp' : 'Best') : r.tier === 'good' ? (L === 'vi' ? 'Phù hợp' : 'Fits') : (L === 'vi' ? 'Khó trồng' : 'Hard');
          return `
            <button type="button" class="suit-crop-row setup-crop-pick ${r.tier === 'best' ? 'best' : ''}" data-pick-crop="${r.crop.id}">
              <div style="text-align:left"><strong>${r.crop.icon} ${r.crop.name[L]}</strong> <span class="muted">· ⏱️ ${r.targetWeeks} ${L === 'vi' ? 'tuần' : 'wks'}</span><br/><span class="muted">${r.terrainNote[L]}</span></div>
              <div style="text-align:right;white-space:nowrap"><span class="suit-badge ${badgeCls}">${r.score}% · ${tierTxt}</span></div>
            </button>
          `;
        }).join('')}
      </div>
    `
  );

  document.querySelectorAll('[data-pick-crop]').forEach((btn) => {
    btn.onclick = () => {
      const c = state.profiles.crops.find((x) => x.id === btn.dataset.pickCrop);
      if (!c) return;
      const totW = getCropTargetWeeks(c);
      f.selectedCropId = c.id;
      f.totalWeeks = totW;
      f.plantedCountTotal = 9;
      f.emptyWeekWarned = false;
      f.grid.forEach((t) => {
        t.cropId = c.id;
        t.gdd = 0;
        t.stage = 'sprouting';
        t.yieldHealth = 1.0;
        t.pestWarning = false;
      });
      let rotationMsg = '';
      if (f.previousCropId) {
        if (f.previousCropId === c.id) {
          f.grid.forEach((t) => { t.som = Math.max(20, t.som - 10); });
          rotationMsg = L === 'vi'
            ? ' ⚠️ Độc canh cùng giống vụ trước: Mùn đất SOM giảm -10%!'
            : ' ⚠️ Monoculture (same crop as last year): Soil Organic Matter -10%!';
        } else if (c.id === 'soybean') {
          f.grid.forEach((t) => { t.som = Math.min(100, t.som + 12); });
          rotationMsg = L === 'vi'
            ? ' ✨ Luân canh Đậu tương cố định đạm: Mùn đất SOM tăng +12%!'
            : ' ✨ Nitrogen-fixing Soybean rotation: Soil Organic Matter +12%!';
        } else {
          f.grid.forEach((t) => { t.som = Math.min(100, t.som + 4); });
          rotationMsg = L === 'vi'
            ? ' ✅ Luân canh khác giống: Mùn đất SOM tăng +4%!'
            : ' ✅ Diverse crop rotation: Soil Organic Matter +4%!';
        }
      }
      f.alerts.unshift({
        type: 'sow',
        text: (L === 'vi'
          ? `🌱 Đã gieo ${c.icon} ${c.name.vi} lên cả 9 thửa (${totW} tuần)! Bắt đầu theo dõi vệ tinh NASA bên phải nhé.`
          : `🌱 Sowed ${c.icon} ${c.name.en} across all 9 plots (${totW} wks)! Monitor NASA data on the right.`) + rotationMsg,
      });
      playGameSfx('plant');
      document.getElementById('action-modal').classList.add('hidden');
      state.farmCanvas?.spawnPopupOnTile(4, L === 'vi' ? `${c.icon} Đã gieo 9 thửa!` : `${c.icon} Sowed 9 plots!`, '#15803d');
      saveUserProgress();
      renderFarmScreen();
    };
  });
}

function openMeadowFlowerPicker(gx, gz) {
  const f = state.farm;
  const L = state.lang;
  if (!f) return;
  const prices = { marigold: 30, sunflower: 40, pollinator_belt: 45 };
  showModal(L === 'vi' ? '🌸 Trồng hoa trang trí ngoài bãi cỏ' : '🌸 Plant 3D Flowers on the Meadow', `
    <div class="muted" style="font-size:0.78rem;margin-bottom:6px">
      ${L === 'vi' ? 'Chọn 1 khóm hoa để trồng ngay tại vị trí bãi cỏ vừa bấm (tăng vẻ đẹp & điểm sinh thái cho trang trại):' : 'Pick a flower patch to plant right where you clicked on the meadow (+eco bonus):'}
    </div>
    <div class="dict-list">
      ${state.profiles.flowers.map((fl) => {
        const cost = prices[fl.id] || 35;
        return `
          <div class="crop-shop-card" style="flex-direction:row;justify-content:space-between;align-items:center;gap:8px">
            <div>
              <strong>${fl.icon} ${fl.name[L]}</strong> (+${fl.env_bonus} ${L === 'vi' ? 'Sinh thái' : 'Env'})<br/>
              <span class="muted">${fl.notes[L]}</span>
            </div>
            <button type="button" class="btn-primary-sm meadow-fl-btn" data-fid="${fl.id}" data-cost="${cost}">${cost} Xu</button>
          </div>
        `;
      }).join('')}
    </div>
  `);
  document.querySelectorAll('.meadow-fl-btn').forEach((b) => {
    b.onclick = () => {
      const cost = Number(b.dataset.cost);
      if (f.coins < cost) { alert(L === 'vi' ? 'Không đủ Xu!' : 'Not enough Coins!'); return; }
      const fl = state.profiles.flowers.find((x) => x.id === b.dataset.fid);
      f.coins -= cost;
      f.meadowFlowers = f.meadowFlowers || [];
      f.meadowFlowers.push({ x: gx, z: gz, flowerId: fl.id });
      f.envScore = Math.min(100, f.envScore + Math.round(fl.env_bonus / 2));
      document.getElementById('action-modal').classList.add('hidden');
      state.farmCanvas?.spawnPopupAtWorld(gx, 1.2, gz, `+${fl.icon}`, '#eab308');
      saveUserProgress();
      renderFarmScreen();
    };
  });
}

function handlePastureClick(biome) {
  const f = state.farm;
  const L = state.lang;
  if (!f) return;
  const names = {
    tropical: L === 'vi' ? '🌴 Bãi chăn thả Nhiệt đới ẩm — ấn Chuồng hoặc nút Mua vật nuôi để thả đàn ăn cỏ!' : '🌴 Tropical Pasture — buy or let animals graze here!',
    mediterranean: L === 'vi' ? '🫒 Đồng cỏ bậc thang Địa Trung Hải' : '🫒 Terraced Mediterranean Meadow',
    forest: L === 'vi' ? '🌳 Bãi cỏ vườn rừng sinh thái' : '🌳 Agroforestry Grazing Glade',
    temperate: L === 'vi' ? '🌾 Đồng cỏ thảo nguyên ôn đới' : '🌾 Temperate Clover Pasture',
    dryland: L === 'vi' ? '🌵 Bãi chăn thả chịu hạn Xavan' : '🌵 Dryland Acacia Paddock',
  };
  state.farmCanvas?.spawnPopupAtWorld(10.2, 2.2, 3.2, L === 'vi' ? '🌿 Bãi chăn thả' : '🌿 Pasture', '#15803d');
  f.alerts.unshift({ type: 'pasture', text: names[biome] || names.temperate });
  renderFarmScreen();
}

function harvestTileByIndex(tileIdx, rewardScale = 1.0) {
  const f = state.farm;
  const tile = f.grid[tileIdx];
  const ripe1 = tile && tile.unlocked && tile.cropId && tile.stage === 'ripe';
  const ripe2 = tile && tile.unlocked && tile.intercropId && tile.stage2 === 'ripe';
  if (!ripe1 && !ripe2) return 0;

  const flower = tile.flowerId ? state.profiles.flowers.find((fl) => fl.id === tile.flowerId) : null;
  const sust = computeFarmSustainability(f);
  const lerScale = tile.cropId && tile.intercropId ? 0.65 : 1.0;

  const calcSlotReward = (cId, health) => {
    const crop = state.profiles.crops.find((c) => c.id === cId);
    const suit = evaluateTerrainCropSuitability(f.station.climatology, tile.elevationM, tile.slopeDeg, crop, tile.areaHa);
    let pollBonus = 1.0;
    if (flower && crop.needs_pollination) pollBonus += flower.pollination_bonus_pct / 100;
    const tonHa = (crop.base_yield_kg_per_ha / 1000) * health * pollBonus * lerScale;
    f.totalHarvestedTonHa = Number(((f.totalHarvestedTonHa || 0) + tonHa).toFixed(2));
    const reward = Math.max(12, Math.round(suit.estRevenue * health * pollBonus * lerScale * sust.mult * rewardScale));
    if (crop.soil_n_bonus) tile.som = Math.min(100, tile.som + crop.soil_n_bonus);
    return reward;
  };

  let totalReward = 0;
  if (ripe1) {
    totalReward += calcSlotReward(tile.cropId, tile.yieldHealth);
    tile.cropId = null; tile.gdd = 0; tile.stage = 'fallow'; tile.yieldHealth = 1.0; tile.pestWarning = false;
  }
  if (ripe2) {
    totalReward += calcSlotReward(tile.intercropId, tile.yieldHealth2 || 1.0);
    tile.intercropId = null; tile.gdd2 = 0; tile.stage2 = 'empty'; tile.yieldHealth2 = 1.0;
  }
  if (!tile.cropId && tile.intercropId) {
    tile.cropId = tile.intercropId;
    tile.gdd = tile.gdd2 || 0;
    tile.stage = tile.stage2 || 'sprouting';
    tile.yieldHealth = tile.yieldHealth2 || 1.0;
    tile.intercropId = null; tile.gdd2 = 0; tile.stage2 = 'empty'; tile.yieldHealth2 = 1.0;
  }

  f.coins += totalReward;
  f.harvestedCount++;
  state.farmCanvas?.spawnPopupOnTile(tileIdx, `+${totalReward} 🪙`, '#facc15');
  return totalReward;
}

function harvestSelectedTile() {
  const f = state.farm;
  const sust = computeFarmSustainability(f);
  const gained = harvestTileByIndex(state.selectedTileIdx);
  if (gained > 0) {
    const tile = f.grid[state.selectedTileIdx];
    f.alerts.unshift({
      type: 'harvest',
      text: state.lang === 'vi'
        ? `🎉 Thu hoạch Thửa #${tile.tileNum}: +${gained} Xu (Hệ số Bền vững ×${sust.mult})!`
        : `🎉 Harvested Plot #${tile.tileNum}: +${gained} Coins (Sustainability ×${sust.mult})!`,
    });
    saveUserProgress();
    renderFarmScreen();
  }
}

function harvestAllRipeTiles() {
  const f = state.farm;
  const sust = computeFarmSustainability(f);
  let netAward = 0;
  let count = 0;
  // Balanced per-plot share (0.28x) so all 9 plot popups sum EXACTLY to total season coins awarded!
  f.grid.forEach((t, idx) => {
    if (t.unlocked && t.cropId && t.stage === 'ripe') {
      const gained = harvestTileByIndex(idx, 0.28);
      netAward += gained;
      count++;
    }
  });
  if (count > 0) {
    f.alerts.unshift({
      type: 'harvest',
      text: state.lang === 'vi'
        ? `🎉 Đã thu hoạch cả ${count} thửa chín: +${netAward} Xu (×${sust.mult} Bền vững)!`
        : `🎉 Harvested all ${count} ripe plots: +${netAward} Coins (×${sust.mult} Sustainability)!`,
    });
    saveUserProgress();
    openReportScreen();
  }
}

function performGroundTruthing() {
  const f = state.farm;
  // Auto-target any plot with localized pest/stress so 1 click solves the HLS 30m puzzle cleanly!
  const stressedIdx = f.grid.findIndex((t) => t.unlocked && t.pestWarning);
  const targetIdx = stressedIdx >= 0 ? stressedIdx : state.selectedTileIdx;
  const tile = f.grid[targetIdx];
  if (!tile || !tile.unlocked) return;
  const smapDiff = Math.abs(f.lastObs.gwettop * 100 - tile.moisture) >= 18 && tile.groundTruthDaysLeft <= 0;
  const hadPest = Boolean(tile.pestWarning);

  f.groundTruthCount = (f.groundTruthCount || 0) + 1;
  f.groundTruthUsedThisWeek = true;
  f.grid.forEach((t) => {
    t.groundTruthDaysLeft = 7;
    t.scanned = true;
    if (t.pestWarning) {
      t.pestWarning = false;
      t.yieldHealth = Math.min(1.25, Number(((t.yieldHealth || 1) + 0.04).toFixed(3)));
    }
  });
  if (smapDiff || hadPest) {
    f.trapsAvoided = (f.trapsAvoided || 0) + 1;
  }
  f.alerts.unshift({
    type: 'groundtruth',
    text: state.lang === 'vi'
      ? `🔍 Đã Thăm đồng toàn bộ 9 thửa: ẩm rễ thật ${Math.round(tile.moisture)}% (±3%), dốc NASADEM ${tile.slopeDeg}°${hadPest ? ` · Đã cứu Thửa #${tile.tileNum}!` : '!'}`
      : `🔍 Ground-Truthed all 9 plots: true root moisture ${Math.round(tile.moisture)}% (±3%), slope ${tile.slopeDeg}°${hadPest ? ` · Cured Plot #${tile.tileNum}!` : '!'}`,
  });
  state.farmCanvas?.spawnPopupOnTile(targetIdx, hadPest ? (state.lang === 'vi' ? '🔍 Đã cứu cây!' : '🔍 Plot Cured!') : `🔍 ${Math.round(tile.moisture)}% (±3%)`, '#4ade80');
  saveUserProgress();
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
        <strong>${c.icon} ${c.name[L]}</strong> (${cost === 0 ? (L === 'vi' ? 'MIỄN PHÍ CẢI TẠO ĐẤT' : 'FREE COVER CROP') : `${cost} ${L === 'vi' ? 'Xu' : 'Coins'}`})<br/>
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
      <span class="muted">+${lv.daily_income_coins} ${L === 'vi' ? 'Xu/ngày/ha' : 'Coins/day/ha'} · THI≤${lv.thi_comfort_max}</span>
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
      state.farmCanvas?.spawnPopupOnTile(state.selectedTileIdx, L === 'vi' ? '🛡️ Đã xây!' : '🛡️ Built!', '#38bdf8');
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

  const heatPenalty = obs.thi >= 78 && outside && !upg.hasCooler ? 22 : 0;
  const stormPenalty = obs.rainMm >= 30 && outside && !upg.hasStormRoof ? 16 : 0;
  const healthPct = barns.length
    ? Math.max(45, Math.min(100, 96 - heatPenalty - stormPenalty + (upg.hasAutoFeeder ? 4 : 0)))
    : 100;

  const animalShopHtml = state.profiles.livestock.map((lv) => {
    const buyCost = Math.round(lv.cost_coins * 0.75);
    const wkIncome = Math.max(2, Math.round(lv.daily_income_coins * 0.24)) * 7;
    const suit = evaluateSuitability(f.station.climatology, state.profiles.crops[0], lv).livestockScore;
    return `
      <div class="crop-shop-card" style="flex-direction:row;justify-content:space-between;align-items:center;gap:8px">
        <div>
          <strong>${lv.icon} ${lv.name[L]}</strong>
          <span class="suit-badge ${suit >= 75 ? 'suit-best' : 'suit-good'}" style="margin-left:4px">${suit}%</span><br/>
          <span class="muted">+~${wkIncome} Xu/${L === 'vi' ? 'tuần' : 'wk'} · ♻️ ${L === 'vi' ? 'Phân hữu cơ 0 Xu' : 'Free manure'} · THI ≤ ${lv.thi_comfort_max}</span>
        </div>
        <button type="button" class="btn-primary-sm modal-buy-animal" data-lid="${lv.id}" data-cost="${buyCost}" ${barns.length >= 6 ? 'disabled' : ''}>
          ${buyCost} Xu
        </button>
      </div>
    `;
  }).join('');

  const barnUpgrades = [
    { key: 'hasCooler', cost: 120, built: upg.hasCooler, name: L === 'vi' ? '❄️ Quạt làm mát chuồng (120 Xu)' : '❄️ Barn Cooling Fans (120 Coins)', desc: L === 'vi' ? 'Giữ vật nuôi khỏe mạnh khi chỉ số nhiệt NOAA THI ≥ 78.' : 'Protects herd when heat index THI ≥ 78.' },
    { key: 'hasAutoFeeder', cost: 140, built: upg.hasAutoFeeder, name: L === 'vi' ? '🌾 Máng ăn tự động (140 Xu)' : '🌾 Auto Feeder Trough (140 Coins)', desc: L === 'vi' ? 'Tăng sản lượng +8% và ổn định sức khỏe đàn.' : 'Boosts output +8% & stabilizes herd health.' },
    { key: 'hasStormRoof', cost: 160, built: upg.hasStormRoof, name: L === 'vi' ? '🛡️ Mái che chống bão (160 Xu)' : '🛡️ Insulated Storm Roof (160 Coins)', desc: L === 'vi' ? 'Chống mưa bão lớn và gió lạnh cho chuồng trại.' : 'Shields livestock from heavy storms & cold snaps.' },
  ];

  showModal(L === 'vi' ? `🐾 Mua Vật nuôi & Quản lý Chuồng (${f.coins} Xu)` : `🐾 Buy Animals & Barn Control (${f.coins} Coins)`, `
    <div class="dict-item" style="background:var(--surface-2)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span>❤️ <strong>${L === 'vi' ? 'Sức khỏe đàn:' : 'Herd Health:'}</strong> <strong class="${healthPct >= 80 ? 'ok-txt' : 'warn-txt'}">${healthPct}%</strong> · NASA THI <strong>${obs.thi}</strong></span>
        <span><strong>${L === 'vi' ? `Đang nuôi: ${barns.length}/6 con` : `Owned: ${barns.length}/6`}</strong></span>
      </div>
      <div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span>${outside
          ? (L === 'vi' ? '🌿 <strong>Đang thả ngoài bãi cỏ</strong> (+25% thu nhập khi trời mát; hại nếu THI cao!)' : '🌿 <strong>Grazing Outside</strong> (+25% in mild weather; risky in high THI!)')
          : (L === 'vi' ? '🏠 <strong>Đang ở trong chuồng</strong> (An toàn trước nắng nóng THI cao & mưa bão)' : '🏠 <strong>Sheltered in Barn</strong> (Safe from high THI & storms)')}</span>
        <button type="button" class="btn-primary-sm" id="btn-toggle-barn-animals">
          ${outside ? (L === 'vi' ? '🏠 Đưa về chuồng' : '🏠 Move Inside') : (L === 'vi' ? '🌿 Thả ra bãi cỏ' : '🌿 Let Graze')}
        </button>
      </div>
      ${barns.length
        ? `<div class="muted" style="font-size:0.76rem;margin-top:4px">${L === 'vi' ? 'Đàn hiện có:' : 'Current herd:'} ${barns.map((b) => { const lv = liveMap[b.livestockId]; return `${lv ? lv.icon : '🐾'} ${lv ? lv.name[L] : b.livestockId}`; }).join(' · ')}</div>`
        : `<div class="warn-txt" style="font-size:0.75rem;margin-top:4px">${L === 'vi' ? 'Chưa có vật nuôi! Mua 1 con bên dưới để có thêm Xu mỗi tuần và miễn phí Phân hữu cơ ♻️!' : 'No animals yet! Buy one below for weekly income & free Organic Manure ♻️!'}</div>`}
    </div>

    <div class="small-label">🐾 ${L === 'vi' ? 'Mua thêm Vật nuôi (tối đa 6 chuồng):' : 'Buy Livestock (max 6):'}</div>
    <div class="dict-list" style="max-height:200px">${animalShopHtml}</div>

    <div class="small-label">🏗️ ${L === 'vi' ? 'Nâng cấp Chuồng trại:' : 'Barn Upgrades:'}</div>
    <div class="choice-grid">
      ${barnUpgrades.map((it) => `
        <button type="button" class="choice-card barn-upg-opt" data-key="${it.key}" data-cost="${it.cost}" ${it.built ? 'disabled' : ''}>
          <strong>${it.name}</strong> ${it.built ? `<span class="suit-badge suit-best">${L === 'vi' ? '✅ Đã lắp' : '✅ Installed'}</span>` : ''}<br/>
          <span class="muted">${it.desc}</span>
        </button>
      `).join('')}
    </div>
  `, { wide: true });

  document.getElementById('btn-toggle-barn-animals').onclick = () => {
    state.farmCanvas?.setAnimalsOutside(!outside);
    f.animalsOutside = !outside;
    saveUserProgress();
    renderFarmScreen();
    openBarnControlModal();
  };
  document.querySelectorAll('.modal-buy-animal').forEach((b) => {
    b.onclick = () => {
      if ((f.barns || []).length >= 6) {
        alert(L === 'vi' ? 'Đã đạt tối đa 6 vật nuôi!' : 'Maximum 6 animals reached!');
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
      f.barns.push({ id: `barn_${Date.now()}_${f.barns.length}`, livestockId: lv.id, hasCooler: Boolean(upg.hasCooler), health: 1.0 });
      state.farmCanvas?.spawnPopupAtWorld(9.8, 2.8, -2.5, `+${lv.icon} ${lv.name[L]}`, '#eab308');
      saveUserProgress();
      renderFarmScreen();
      openBarnControlModal();
    };
  });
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
      state.farmCanvas?.spawnPopupAtWorld(10.2, 2.8, -2.0, L === 'vi' ? '🏠 Đã nâng cấp!' : '🏠 Upgraded!', '#0284c7');
      saveUserProgress();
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
        ['NASA POWER GWETTOP', 'Độ bão hòa tương đối lớp đất mặt 0–5 cm từ NASA POWER / MERRA-2 (khác với sản phẩm ảnh vùng rễ SMAP L4 trên GIBS).'],
        ['SMAP L4 Root-Zone (GIBS)', 'Lớp ảnh vệ tinh độ ẩm đất vùng rễ hiển thị trên bản đồ GIBS (chỉ tham khảo trực quan, tách biệt với số liệu POWER GWETTOP).'],
        ['NASADEM', 'Mô hình số độ cao (Elevation m) và độ dốc (Slope °) toàn cầu độ phân giải 30 m, quyết định nguy cơ rửa trôi phân bón & ngập úng.'],
        ['NOAA THI (Temperature-Humidity Index)', 'Chỉ số Nhiệt–Ẩm cho vật nuôi. Khi THI ≥ 80, gia súc gia cầm bị stress nhiệt, cần bật làm mát chuồng.'],
        ['GDD (Growing Degree Days)', 'Tổng tích ôn hữu hiệu tích lũy hằng ngày trên ngưỡng nhiệt cơ bản để cây chuyển qua các giai đoạn nảy mầm → trổ bông → chín.'],
        ['SOM (Soil Organic Matter)', 'Chất hữu cơ trong đất (%). Bón phân hữu cơ & trồng hoa bờ ruộng giúp tăng SOM, giữ nước và nâng Hệ số Bền vững.'],
        ['NDVI (Normalized Difference Vegetation Index)', 'Chỉ số khác biệt thực vật chuẩn hóa: NDVI = (NIR − Red) / (NIR + Red), từ −1 đến 1. Lá khỏe phản xạ mạnh hồng ngoại gần (NIR) và hấp thụ tia đỏ → NDVI cao (> 0,5); cây sâu bệnh/khô hạn → NDVI giảm (0,2–0,5); đất trống < 0,2. Đo từ ảnh vệ tinh MODIS/Landsat.'],
        ['GPM IMERG', 'Dữ liệu lượng mưa vệ tinh toàn cầu (mm/ngày) giúp cảnh báo sớm mưa lớn để tránh bón phân Urea trước bão.'],
      ]
    : [
        ['NASA POWER', 'Global agro-meteorology dataset (T2M, T2M_MAX, T2M_MIN, PRECTOTCORR, RH2M) at daily 0.5° × 0.5° (~50 km) resolution.'],
        ['NASA POWER GWETTOP', 'Modeled 0–5 cm surface relative saturation from NASA POWER / MERRA-2 (distinct from the GIBS SMAP L4 root-zone imagery layer).'],
        ['SMAP L4 Root-Zone (GIBS)', 'Satellite root-zone soil moisture imagery layer on GIBS (kept distinct from numeric POWER GWETTOP values).'],
        ['NASADEM', 'Global 30 m elevation and slope dataset controlling runoff and flood risk on your plots.'],
        ['NOAA THI', 'Temperature-Humidity Index for livestock. At THI ≥ 80, animals face heat stress and need barn cooling.'],
        ['GDD (Growing Degree Days)', 'Daily accumulated thermal units above base temperature driving crop growth stages.'],
        ['SOM (Soil Organic Matter)', 'Organic carbon fraction in soil. Organic manure & border flowers build SOM and water retention.'],
        ['NDVI', 'Normalized Difference Vegetation Index: NDVI = (NIR − Red) / (NIR + Red), ranging −1 to 1. Healthy leaves reflect near-infrared and absorb red → high NDVI (> 0.5); pest/drought stress lowers it (0.2–0.5); bare soil < 0.2. Measured from MODIS/Landsat imagery.'],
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
  const resNames = L === 'vi'
    ? { 50000: '50 km (NASA POWER)', 375: '375 m (VIIRS/MODIS)', 30: '30 m (HLS rõ nét)' }
    : { 50000: '50 km (NASA POWER)', 375: '375 m (VIIRS/MODIS)', 30: '30 m (HLS/Landsat)' };
  document.getElementById('lens-value').textContent = state.isFreeCoord
    ? (L === 'vi' ? '50 km (Tọa độ tự do)' : '50 km (Free Mode Only)')
    : resNames[effRes];
  const unc = tile.groundTruthDaysLeft > 0 ? 3 : computeUncertaintyBand(tile.areaHa, effRes);

  document.getElementById('tablet-uncertainty').innerHTML = L === 'vi'
    ? `<strong>Dải bất định Ô #${tile.tileNum} (${tile.areaHa} ha): ±${unc}%</strong>${state.isFreeCoord ? '<br/><span class="muted">Ở Chế độ Tự do chỉ có lưới 50 km; hãy Thăm đồng!</span>' : ''}`
    : `<strong>Tile #${tile.tileNum} Uncertainty (${tile.areaHa} ha): ±${unc}%</strong>${state.isFreeCoord ? '<br/><span class="muted">Free Mode uses 50 km POWER only; use Ground-Truthing!</span>' : ''}`;

  document.getElementById('tablet-real-obs').innerHTML = L === 'vi'
    ? `<strong>1. DỮ LIỆU NASA POWER (${obs.dateStr})</strong><br/>• Mưa 24h (POWER PRECTOTCORR): <strong>${obs.rainMm} mm</strong><br/>• Độ bão hòa mặt 0–5 cm (POWER GWETTOP): <strong>${Math.round(obs.gwettop * 100)}%</strong><br/>• Nhiệt 2m (POWER T2M): <strong>${obs.t2m}°C</strong> · RH2M: <strong>${obs.rhPct}%</strong> · THI: <strong>${obs.thi}</strong>`
    : `<strong>1. NASA POWER DATA (${obs.dateStr})</strong><br/>• 24h Rain (POWER PRECTOTCORR): <strong>${obs.rainMm} mm</strong><br/>• Top 0–5 cm Rel. Sat. (POWER GWETTOP): <strong>${Math.round(obs.gwettop * 100)}%</strong><br/>• 2m Air Temp (POWER T2M): <strong>${obs.t2m}°C</strong> · RH2M: <strong>${obs.rhPct}%</strong> · THI: <strong>${obs.thi}</strong>`;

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
        title: L === 'vi' ? '💧 Chú thích lớp ảnh SMAP L4 Vùng rễ (GIBS)' : '💧 SMAP L4 Root-Zone Layer Legend (GIBS)',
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
  document.getElementById('tablet-navigator-cue').innerHTML = `<strong>🤖 ${L === 'vi' ? 'Trợ lý Vệ tinh:' : 'Navigator:'}</strong> ${cue}`;
}

function openReportScreen() {
  showScreen('report');
  const f = state.farm;
  const L = state.lang;
  const isKid = state.uiMode === 'kid';
  syncTopbarAndStaticLabels();

  const reportShell = document.getElementById('screen-report');
  if (reportShell) reportShell.classList.toggle('report-basic-mode', isKid);
  const extraGrid = document.querySelector('#screen-report .report-extra-grid');
  if (extraGrid) extraGrid.classList.toggle('hidden', isKid);
  const stressCard = document.getElementById('report-stress-card');
  if (stressCard) stressCard.classList.toggle('hidden', isKid);

  const cropsMap = Object.fromEntries(state.profiles.crops.map((c) => [c.id, c]));
  const chosenCrop = cropsMap[f.selectedCropId] || state.profiles.crops[0];
  const sust = computeFarmSustainability(f);
  const log = f.weeklyDecisionLog || [];
  const weeksPlayed = log.length;

  // Measure real care & NASA-guided actions so doing nothing / idle clicking NEVER scores high!
  const avgHealth = f.grid.reduce((s, t) => s + (t.yieldHealth || 1), 0) / f.grid.length;
  const avgProg = f.grid.reduce((s, t) => s + (t.cropId ? Math.min(1, t.gdd / chosenCrop.gdd_maturity) : 0), 0) / f.grid.length;
  const cropSuit = evaluateTerrainCropSuitability(f.station.climatology, f.station.elevation_m, f.station.slope_deg, chosenCrop, 6);
  const neverPlanted = !f.selectedCropId && (f.plantedCountTotal || 0) === 0;
  const hasRealEffort = !neverPlanted && (weeksPlayed >= 1 || (f.harvestedCount || 0) > 0);

  const irrCount = log.filter((w) => w.irrigate).length;
  const orgCount = log.filter((w) => w.fertilizer === 'organic').length;
  const ureaCount = log.filter((w) => w.fertilizer === 'urea').length;
  const gtCount = (f.groundTruthCount || 0) + log.filter((w) => w.groundTruth).length;
  const upgradeCount = (f.farmUpgrades?.hasMulch ? 1 : 0) + (f.farmUpgrades?.hasLevee ? 1 : 0) + (f.barnUpgrades?.hasCooler ? 1 : 0);
  const totalActiveActions = irrCount + orgCount + ureaCount + gtCount + upgradeCount + (f.barns?.length || 0);
  const isIdleRun = hasRealEffort && totalActiveActions === 0;

  let yieldScore = 0;
  let waterShown = 0;
  let envShown = 0;
  let nasaSkillScore = 0;
  let sustScore100 = 0;
  let estYieldNum = 0;
  let rankBadge = neverPlanted
    ? (L === 'vi' ? '😴 Bỏ ruộng trống suốt vụ — 0 điểm!' : '😴 Left Field Empty All Season — 0 Score!')
    : (L === 'vi'
        ? 'Chưa hoàn thành tuần nào — Hãy chăm sóc ruộng trước!'
        : 'No Weeks Played — Farm & Make Weekly Decisions First!');

  if (hasRealEffort) {
    const completionRatio = (f.harvestedCount || 0) > 0 ? 1 : Math.min(0.95, avgProg);
    const suitFactor = 0.55 + (cropSuit.score / 100) * 0.45;
    const rawYield = Math.max(5, Math.min(100, Math.round(completionRatio * avgHealth * suitFactor * 100)));
    const mistakesTotal = log.reduce((s, w) => s + (w.mistakes ? w.mistakes.length : 0), 0);

    // NASA Satellite Skill Score (0–100): rewards real data-driven actions, satellite layer checks & penalizes ignoring NASA alerts
    nasaSkillScore = Math.max(0, Math.min(100, Math.round(
      Math.min(40, totalActiveActions * 10)
      + Math.min(25, (f.satCheckedCount || 0) * 10)
      + Math.min(25, (f.trapsAvoided || 0) * 10)
      + Math.min(15, upgradeCount * 8)
      - mistakesTotal * 5
    )));

    if (isIdleRun) {
      yieldScore = Math.min(28, Math.round(rawYield * 0.45));
      waterShown = 25;
      envShown = 30;
      nasaSkillScore = 0;
      sustScore100 = Math.min(24, Math.round(0.35 * yieldScore + 0.20 * waterShown + 0.20 * envShown + 0.25 * nasaSkillScore));
      estYieldNum = Number(((chosenCrop.base_yield_kg_per_ha / 1000) * completionRatio * Math.min(0.45, avgHealth * 0.55) * suitFactor).toFixed(1));
      rankBadge = L === 'vi'
        ? '😴 Bỏ mặc ruộng — Chưa dùng dữ liệu NASA'
        : '😴 Passive Run — No NASA Data Applied';
    } else {
      yieldScore = rawYield;
      waterShown = sust.waterScore;
      envShown = sust.envScore;
      sustScore100 = Math.max(5, Math.min(100, Math.round(0.35 * yieldScore + 0.20 * waterShown + 0.20 * envShown + 0.25 * nasaSkillScore)));
      estYieldNum = (f.totalHarvestedTonHa || 0) > 0
        ? Number((f.totalHarvestedTonHa / Math.max(1, f.harvestedCount)).toFixed(1))
        : Number(((chosenCrop.base_yield_kg_per_ha / 1000) * completionRatio * avgHealth * suitFactor).toFixed(1));
      rankBadge = sustScore100 >= 82
        ? (L === 'vi' ? 'Danh hiệu: Bậc thầy Nông sinh thái NASA' : 'Title: NASA Agroecology Master')
        : sustScore100 >= 62
          ? (L === 'vi' ? 'Danh hiệu: Nhà nông Dữ liệu Vệ tinh' : 'Title: Satellite-Smart Farmer')
          : (L === 'vi' ? 'Danh hiệu: Người gieo hạt Tập sự' : 'Title: Apprentice Grower');
    }
  }

  const estYieldT = estYieldNum.toFixed(1).replace('.', L === 'vi' ? ',' : '.');
  const irrigMm = Math.round(f.totalIrrigMmUsed || 0);
  const nLeach = Number((f.totalNLeachedKg || 0).toFixed(1));
  const ringCol = !hasRealEffort ? '#94a3b8' : sustScore100 >= 75 ? '#15803d' : sustScore100 >= 50 ? '#eab308' : '#ef4444';

  document.getElementById('report-title').textContent = isKid
    ? (L === 'vi' ? '🎉 Kết quả mùa vụ của bạn' : '🎉 Your Season Results')
    : (L === 'vi' ? 'Tổng kết mùa vụ (Theo quyết định của bạn)' : 'Season Summary (Based on Your Decisions)');
  document.getElementById('report-subtitle').textContent = isKid
    ? (L === 'vi'
        ? `${f.station.name.vi} · ${chosenCrop.icon} ${chosenCrop.name.vi} · ${weeksPlayed}/${f.totalWeeks} tuần`
        : `${f.station.name.en} · ${chosenCrop.icon} ${chosenCrop.name.en} · ${weeksPlayed}/${f.totalWeeks} weeks`)
    : (L === 'vi'
        ? `${f.station.name.vi} · ${chosenCrop.icon} ${chosenCrop.name.vi} (độ hợp ${cropSuit.score}%) · Đã chơi ${weeksPlayed}/${f.totalWeeks} tuần`
        : `${f.station.name.en} · ${chosenCrop.icon} ${chosenCrop.name.en} (${cropSuit.score}% fit) · Played ${weeksPlayed}/${f.totalWeeks} weeks`);
  const replayBtn = document.getElementById('btn-replay-season');
  const printBtn = document.getElementById('btn-print-report');
  const shareBtn = document.getElementById('btn-share-report');
  const nextBtn = document.getElementById('btn-next-season');
  if (replayBtn) replayBtn.textContent = isKid ? (L === 'vi' ? '↺ Chơi lại' : '↺ Play Again') : (L === 'vi' ? '↺ Thử lại cùng năm này' : '↺ Replay Same Year');
  if (printBtn) {
    printBtn.textContent = L === 'vi' ? '🖨️ Xuất PDF' : '🖨️ Print / PDF';
    printBtn.classList.toggle('hidden', isKid);
  }
  if (shareBtn) {
    shareBtn.textContent = L === 'vi' ? '🔗 Chia sẻ' : '🔗 Share';
    shareBtn.classList.toggle('hidden', isKid);
  }
  const curYearNum = Number(state.startYear || 2018);
  if (nextBtn) {
    nextBtn.textContent = isKid
      ? (L === 'vi' ? '🌱 Chơi mùa tiếp theo →' : '🌱 Play Next Season →')
      : (!state.isDemoMode && curYearNum < 2025
          ? (L === 'vi' ? `🌱 Luân canh năm ${curYearNum + 1} (Giữ SOM & Công trình) →` : `🌱 Rotate to ${curYearNum + 1} (Keep SOM & Builds) →`)
          : (L === 'vi' ? 'Mùa vụ tiếp theo' : 'Next Season'));
  }

  // Record outcome to Player Profile + render Campaign / Dynasty / Leaderboard Banner (Bản 2)
  const avgSomNow = Math.round(f.grid.reduce((s, t) => s + (t.som || 75), 0) / Math.max(1, f.grid.length));
  const curStage = f.campaignStageId ? getCampaignStageById(f.campaignStageId) : null;
  const campPassed = curStage
    ? curStage.checkWin({
        totalScore: sustScore100,
        envScore: envShown,
        waterScore: waterShown,
        avgSom: avgSomNow,
        livestockCount: (f.barns || []).length,
      })
    : false;
  const isSeasonFinished = (f.harvestedCount || 0) > 0 || f.currentWeek > f.totalWeeks;
  if (hasRealEffort && isSeasonFinished && !f.seasonOutcomeRecorded && !state.isDemoMode) {
    const earnedIds = [];
    if ((f.satCheckedCount || 0) >= 2 && gtCount >= 2) earnedIds.push('satellite_detective');
    if (waterShown >= 85) earnedIds.push('water_master');
    if (sustScore100 >= 85 && envShown >= 80) earnedIds.push('agroecology_master');
    if (curStage && campPassed) earnedIds.push('continent_conqueror');
    if ((f.gameMode === 'dynasty' || state.gameMode === 'dynasty') && (f.dynastyStreak || 1) >= 2 && avgSomNow >= 75) {
      earnedIds.push('rotation_master');
    }
    recordSeasonOutcome({
      stationId: f.station.id,
      score: sustScore100,
      mode: f.gameMode || state.gameMode,
      rotationStreak: f.dynastyStreak || 1,
      campaignStageId: curStage ? curStage.id : null,
      campaignPassed: campPassed,
      badgeNames: earnedIds,
      runId: f.runId || null,
    });
    f.seasonOutcomeRecorded = true;
    saveUserProgress();
  }

  const v2Banner = document.getElementById('report-v2-banner');
  if (v2Banner) {
    const prof = loadPlayerProfile();
    const campHtml = curStage
      ? (campPassed
          ? `<div style="margin-bottom:6px"><strong class="ok-txt">🏆 ${L === 'vi' ? `HOÀN THÀNH ${curStage.title.vi}!` : `PASSED ${curStage.title.en}!`}</strong> ${curStage.stageNum < 5 ? `<button type="button" id="btn-next-campaign-stage" class="btn-primary-sm" style="margin-left:8px">${L === 'vi' ? `Mở Màn ${curStage.stageNum + 1} →` : `Next Stage ${curStage.stageNum + 1} →`}</button>` : (L === 'vi' ? '🎉 Bạn đã chinh phục trọn bộ 5 Châu lục!' : '🎉 You conquered all 5 Continents!')}</div>`
          : `<div style="margin-bottom:6px"><strong class="warn-txt">⚠️ ${L === 'vi' ? `Chưa đạt mục tiêu ${curStage.title.vi}` : `Stage target not yet met: ${curStage.title.en}`}</strong> — ${curStage.brief[L]}</div>`)
      : (f.gameMode === 'dynasty'
          ? `<div style="margin-bottom:6px"><strong>📅 ${L === 'vi' ? `Chuỗi Luân canh Đa niên: Năm thứ ${f.dynastyStreak || 1} (${state.startYear})` : `Multi-Season Rotation: Year #${f.dynastyStreak || 1} (${state.startYear})`}</strong> · ${L === 'vi' ? `Mùn đất SOM còn lại: ${avgSomNow}% (sẽ chuyển sang vụ năm ${Math.min(2025, curYearNum + 1)}!)` : `Remaining SOM: ${avgSomNow}% (carries into ${Math.min(2025, curYearNum + 1)}!)`}</div>`
          : '');

    v2Banner.classList.remove('hidden');
    v2Banner.innerHTML = `
      ${campHtml}
      <div class="v2-lb-inline-form">
        <span>🏆 <strong>${L === 'vi' ? 'Ghi danh Bảng xếp hạng (tùy chọn, không cần đăng nhập):' : 'Submit to Leaderboard (optional, no login):'}</strong></span>
        <input id="v2-lb-name-input" type="text" maxlength="28" value="${(prof.nickname || '').replace(/"/g, '&quot;')}" placeholder="${L === 'vi' ? 'Nhập biệt danh của bạn...' : 'Enter your nickname...'}" />
        <button type="button" id="btn-v2-submit-lb" class="btn-primary-sm">${L === 'vi' ? 'Lưu điểm' : 'Save Score'}</button>
        <button type="button" id="btn-v2-open-lb" class="btn-outline">${L === 'vi' ? 'Xem Xếp hạng' : 'View Ranks'}</button>
        <span id="v2-lb-status" class="muted" style="font-size:0.78rem"></span>
      </div>
    `;

    const nextCampBtn = document.getElementById('btn-next-campaign-stage');
    if (nextCampBtn && curStage && curStage.stageNum < 5) {
      nextCampBtn.onclick = () => {
        const nextStg = CAMPAIGN_STAGES[curStage.stageNum];
        state.gameMode = 'campaign';
        applyCampaignStageSelection(nextStg.id);
        showScreen('setup');
      };
    }
    const subLbBtn = document.getElementById('btn-v2-submit-lb');
    if (subLbBtn) {
      subLbBtn.onclick = async () => {
        const nameVal = document.getElementById('v2-lb-name-input')?.value || '';
        const stEl = document.getElementById('v2-lb-status');
        const res = await submitLeaderboardEntry({
          name: nameVal,
          regionId: f.station.id,
          regionName: f.station.name[L],
          mode: f.gameMode || state.gameMode,
          score: sustScore100,
          streakYears: f.dynastyStreak || 1,
          lang: L,
        });
        if (stEl) {
          stEl.className = 'ok-txt';
          stEl.textContent = res.syncedCloud
            ? (L === 'vi' ? '✅ Đã lưu lên Cloud Leaderboard!' : '✅ Synced to Cloud Leaderboard!')
            : (L === 'vi' ? '✅ Đã ghi danh vào Bảng xếp hạng!' : '✅ Saved to Leaderboard!');
        }
        subLbBtn.disabled = true;
      };
    }
    const openLbBtn = document.getElementById('btn-v2-open-lb');
    if (openLbBtn) openLbBtn.onclick = openProfileLeaderboardModal;
  }

  const r = 54;
  const circ = 2 * Math.PI * r;
  const dashOff = circ * (1 - sustScore100 / 100);
  document.getElementById('report-sust-card').innerHTML = `
    <strong style="font-size:0.95rem">${L === 'vi' ? 'Điểm bền vững' : 'Sustainability Score'}</strong>
    <div class="sust-ring-wrap">
      <svg width="138" height="138" viewBox="0 0 138 138">
        <circle cx="69" cy="69" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="11" />
        <circle cx="69" cy="69" r="${r}" fill="none" stroke="${ringCol}" stroke-width="11" stroke-linecap="round"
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
        <div class="sust-bar-head"><span>${isKid ? (L === 'vi' ? '🌾 Năng suất cây trồng' : '🌾 Crop Harvest') : (L === 'vi' ? 'Năng suất thực tế' : 'Actual Yield')}</span><span>${yieldScore}</span></div>
        <div class="sust-bar-track"><div class="sust-bar-fill" style="width:${yieldScore}%;background:#15803d"></div></div>
      </div>
      <div>
        <div class="sust-bar-head"><span>${isKid ? (L === 'vi' ? '💧 Tiết kiệm nước' : '💧 Water Saving') : (L === 'vi' ? 'Tiết kiệm nước' : 'Water Saving')}</span><span>${waterShown}</span></div>
        <div class="sust-bar-track"><div class="sust-bar-fill" style="width:${waterShown}%;background:#0284c7"></div></div>
      </div>
      <div>
        <div class="sust-bar-head"><span>${isKid ? (L === 'vi' ? '🌍 Bảo vệ môi trường' : '🌍 Clean Environment') : (L === 'vi' ? 'Môi trường (đạm)' : 'Environment (N)')}</span><span>${envShown}</span></div>
        <div class="sust-bar-track"><div class="sust-bar-fill" style="width:${envShown}%;background:#a16207"></div></div>
      </div>
      <div>
        <div class="sust-bar-head"><span>🛰️ ${isKid ? (L === 'vi' ? 'Dùng vệ tinh thông minh' : 'Smart Satellite Use') : (L === 'vi' ? 'Ứng dụng dữ liệu NASA' : 'NASA Data Skill')}</span><span>${nasaSkillScore}</span></div>
        <div class="sust-bar-track"><div class="sust-bar-fill" style="width:${nasaSkillScore}%;background:#7c3aed"></div></div>
      </div>
    </div>
  `;

  const reportKpiEl = document.getElementById('report-kpis');
  reportKpiEl.className = isKid ? 'report-kpi-row basic-3col' : 'report-kpi-row';
  reportKpiEl.innerHTML = isKid
    ? `
      <div class="report-kpi-box">
        <div class="muted" style="font-size:0.78rem">🌾 ${L === 'vi' ? 'Sản lượng thu được' : 'Harvest Yield'}</div>
        <div class="report-kpi-val">${estYieldT} ${L === 'vi' ? 'tấn/ha' : 't/ha'}</div>
        <div class="${hasRealEffort ? 'ok-txt' : 'err-txt'}" style="font-size:0.74rem">${hasRealEffort ? (L === 'vi' ? 'Đã hoàn thành mùa vụ' : 'Season complete') : (L === 'vi' ? 'Chưa gieo cây' : 'No crop planted')}</div>
      </div>
      <div class="report-kpi-box">
        <div class="muted" style="font-size:0.78rem">💧 ${L === 'vi' ? 'Nước còn lại' : 'Water Remaining'}</div>
        <div class="report-kpi-val">${f.waterBudgetM3 ?? 900} m³</div>
        <div style="color:#0284c7;font-size:0.74rem">${L === 'vi' ? `Đã tưới ${irrigMm} mm` : `Used ${irrigMm} mm`}</div>
      </div>
      <div class="report-kpi-box">
        <div class="muted" style="font-size:0.78rem">🪙 ${L === 'vi' ? 'Tổng Xu đạt được' : 'Total Coins'}</div>
        <div class="report-kpi-val">${f.coins} ${L === 'vi' ? 'Xu' : 'Coins'}</div>
        <div class="muted" style="font-size:0.74rem">${L === 'vi' ? `${(f.barns || []).length} vật nuôi · ${(f.meadowFlowers || []).length} khóm hoa` : `${(f.barns || []).length} animals · ${(f.meadowFlowers || []).length} flowers`}</div>
      </div>
    `
    : `
      <div class="report-kpi-box">
        <div class="muted" style="font-size:0.75rem">${L === 'vi' ? 'Năng suất ước đạt' : 'Achieved Yield'}</div>
        <div class="report-kpi-val">${estYieldT} t/ha</div>
        <div class="${hasRealEffort ? 'ok-txt' : 'err-txt'}" style="font-size:0.72rem">${hasRealEffort ? (L === 'vi' ? `Hệ số ×${sust.mult}` : `Mult ×${sust.mult}`) : (L === 'vi' ? 'Chưa chơi tuần nào' : '0 weeks played')}</div>
      </div>
      <div class="report-kpi-box">
        <div class="muted" style="font-size:0.75rem">${L === 'vi' ? 'Nước đã tưới' : 'Water Used'}</div>
        <div class="report-kpi-val">${irrigMm} mm</div>
        <div style="color:#0284c7;font-size:0.72rem">${L === 'vi' ? `Quỹ còn ${f.waterBudgetM3 ?? 900} m³` : `${f.waterBudgetM3 ?? 900} m³ left`}</div>
      </div>
      <div class="report-kpi-box">
        <div class="muted" style="font-size:0.75rem">${L === 'vi' ? 'Đạm rửa trôi' : 'N Runoff'}</div>
        <div class="report-kpi-val">${nLeach} kg N/ha</div>
        <div style="color:#b45309;font-size:0.72rem">${L === 'vi' ? `Né ${f.trapsAvoided} bẫy NASA` : `${f.trapsAvoided} NASA traps avoided`}</div>
      </div>
      <div class="report-kpi-box">
        <div class="muted" style="font-size:0.75rem">${L === 'vi' ? 'Quỹ Xu cuối vụ' : 'Final Coins'}</div>
        <div class="report-kpi-val">${f.coins} ${L === 'vi' ? 'Xu' : 'Coins'}</div>
        <div class="muted" style="font-size:0.72rem">${L === 'vi' ? `${(f.barns || []).length} vật nuôi · ${(f.meadowFlowers || []).length} khóm hoa` : `${(f.barns || []).length} animals · ${(f.meadowFlowers || []).length} flowers`}</div>
      </div>
    `;

  // Build real weekly simulated NDVI curve vs actual station soil/temp reference curve
  const hist = (f.weeklyNdviHistory && f.weeklyNdviHistory.length >= 2) ? f.weeklyNdviHistory : [0.24, 0.24];
  const xStep = hist.length > 1 ? 520 / (hist.length - 1) : 520;
  const simPts = hist.map((v, i) => {
    const x = 24 + i * xStep;
    const y = 148 - Math.min(0.95, Math.max(0.12, v)) * 125;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const startRowIdx = Math.max(0, f.dayIdx - hist.length * 7);
  const hlsPts = hist.map((_, i) => {
    const sampleRow = f.dailyRows[Math.min(f.dailyRows.length - 1, startRowIdx + i * 7)] || f.dailyRows[0];
    const gwet = sampleRow[7] || 0.5;
    const temp = sampleRow[1] || 22;
    const tempFactor = temp < 5 ? 0.18 : Math.min(0.32, (temp - 5) * 0.012);
    const refNdvi = Math.max(0.2, Math.min(0.82, 0.18 + gwet * 0.42 + tempFactor));
    const x = 24 + i * xStep;
    const y = 148 - refNdvi * 125;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');

  const twin = findClimateTwin(f.station.climatology, state.regions, f.station.id);
  const twinHtml = twin
    ? `<div style="margin-top:8px;padding:7px 10px;border-radius:10px;background:var(--surface-2);border:1px solid var(--border);font-size:0.73rem;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px">
        <span>🌍 <strong>${L === 'vi' ? 'Bản sao Khí hậu NASA (Climate Twin):' : 'NASA Climate Twin:'}</strong> ${twin.region.name[L]} (${Math.round(twin.similarity * 100)}% ${L === 'vi' ? 'tương đồng nhiệt–ẩm' : 'cosine match'})</span>
        <span class="muted">${L === 'vi' ? `Rủi ro chung: ${twin.region.primary_risk.vi}` : `Shared risk: ${twin.region.primary_risk.en}`}</span>
      </div>`
    : '';

  const badges = [
    { ok: (f.satCheckedCount || 0) >= 2, lbl: L === 'vi' ? '🛰️ Thám tử Vệ tinh' : '🛰️ Satellite Detective' },
    { ok: gtCount >= 1, lbl: L === 'vi' ? '🔍 Chuyên gia HLS 30m' : '🔍 HLS 30m Scout' },
    { ok: waterShown >= 88 && !isIdleRun, lbl: L === 'vi' ? '💧 Vua Cân bằng Nước' : '💧 Water Balance Pro' },
    { ok: orgCount >= 2 && nLeach === 0, lbl: L === 'vi' ? '♻️ Nông sinh thái Xanh' : '♻️ Zero-Runoff Eco' },
    { ok: Boolean(f.farmUpgrades?.hasMulch || f.farmUpgrades?.hasLevee), lbl: L === 'vi' ? '🛡️ Kiến trúc sư Khí hậu' : '🛡️ Climate Builder' },
  ];
  const badgesHtml = `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">
    ${badges.map((b) => `<span style="padding:3px 9px;border-radius:999px;font-size:0.70rem;font-weight:700;border:1px solid ${b.ok ? '#22c55e' : 'var(--border)'};background:${b.ok ? 'rgba(34,197,94,0.16)' : 'var(--surface-2)'};opacity:${b.ok ? '1' : '0.48'}">${b.ok ? '🏅 ' : '🔒 '}${b.lbl}</span>`).join('')}
  </div>`;

  if (sustScore100 >= 55) playGameSfx('harvest');

  const ndviCardEl = document.getElementById('report-ndvi-card');
  ndviCardEl.classList.toggle('report-basic-badges-card', isKid);
  ndviCardEl.innerHTML = isKid
    ? `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
        <strong style="font-size:0.92rem">🏅 ${L === 'vi' ? 'Huy hiệu đạt được trong mùa vụ' : 'Season Badges Earned'}</strong>
        <span class="muted" style="font-size:0.78rem">${badges.filter((b) => b.ok).length}/${badges.length}</span>
      </div>
      <div class="muted" style="font-size:0.8rem;margin-bottom:4px">
        ${hasRealEffort
          ? (L === 'vi' ? 'Mỗi lần bạn soi vệ tinh, tiết kiệm nước và bón phân hữu cơ, bạn sẽ mở khóa thêm huy hiệu!' : 'Inspect satellites, save water, and use organic care to unlock every badge!')
          : (L === 'vi' ? 'Hãy chọn giống cây và chăm sóc khu vườn mỗi tuần để mở khóa huy hiệu nhé!' : 'Plant a crop and care for your farm each week to unlock badges!')}
      </div>
      ${badgesHtml}
    `
    : `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px">
        <strong>${L === 'vi' ? 'Chỉ số xanh tán lá mô phỏng: Ruộng bạn vs. Đường tham chiếu từ NASA POWER' : 'Modeled Canopy Greenness Index: Your Plots vs. NASA POWER Weather-Derived Reference'}</strong>
        <div style="display:flex;gap:14px;font-size:0.75rem">
          <span><strong style="color:#15803d">━━</strong> ${L === 'vi' ? 'Ruộng của bạn (mô hình giai đoạn)' : 'Your Plots (stage/stress model)'}</span>
          <span><strong style="color:#b45309">╌╌</strong> ${L === 'vi' ? `Tham chiếu thời tiết (${f.station.name[L]} · T2M & GWETROOT)` : `Weather Reference (${f.station.name[L]} · T2M & GWETROOT)`}</span>
        </div>
      </div>
      <svg viewBox="0 0 580 165" style="width:100%;height:145px;display:block">
        <rect x="352" y="8" width="112" height="142" fill="#fef3c7" rx="4" />
        <text x="360" y="22" font-size="10" font-weight="700" fill="#92400e">${L === 'vi' ? 'Giai đoạn trổ bông' : 'Flowering window'}</text>
        <line x1="20" y1="40" x2="565" y2="40" stroke="#e2e8f0" stroke-width="1" />
        <line x1="20" y1="80" x2="565" y2="80" stroke="#e2e8f0" stroke-width="1" />
        <line x1="20" y1="120" x2="565" y2="120" stroke="#e2e8f0" stroke-width="1" />
        <line x1="20" y1="150" x2="565" y2="150" stroke="#cbd5e1" stroke-width="1" />
        <polyline fill="none" stroke="#15803d" stroke-width="3" points="${simPts}" />
        <polyline fill="none" stroke="#b45309" stroke-width="2.2" stroke-dasharray="6,5" points="${hlsPts}" />
      </svg>
      <div class="muted" style="font-size:0.71rem;margin-top:3px">${L === 'vi' ? 'Lưu ý minh bạch: Cả 2 đường đều là chỉ số mô phỏng (đường đứt nét tính từ NASA POWER T2M & GWETROOT, không phải ảnh đo NDVI độc lập).' : 'Provenance note: Both curves are modeled educational indices (dashed baseline derived from NASA POWER T2M & GWETROOT, not an independent measured NDVI series).'}</div>
      ${badgesHtml}
      ${twinHtml}
    `;

  // Dynamically generate the 3 feedback cards from the player's REAL recorded decisions!
  const allGoods = log.flatMap((w) => w.goodMoves || []);
  const allMistakes = log.flatMap((w) => w.mistakes || []);
  const builtNames = [];
  if (f.farmUpgrades?.hasMulch) builtNames.push(L === 'vi' ? 'Phủ rơm' : 'Mulch');
  if (f.farmUpgrades?.hasLevee) builtNames.push(L === 'vi' ? 'Bờ bao' : 'Levee');
  if (f.barnUpgrades?.hasCooler) builtNames.push(L === 'vi' ? 'Làm mát chuồng' : 'Barn Cooler');

  const card1 = !hasRealEffort
    ? (L === 'vi' ? 'Bạn chưa thực hiện tuần chăm sóc nào, nên điểm Năng suất và Bền vững bằng 0.' : 'No weekly care recorded yet, so Yield and Sustainability are 0.')
    : isIdleRun
      ? (L === 'vi' ? '⚠️ Chưa có hành động chăm sóc nào! Bạn chỉ bấm qua tuần mà chưa áp dụng dữ liệu GPM / SMAP / HLS 30 m.' : '⚠️ Zero care actions taken! You skipped weeks without using GPM / SMAP / HLS 30 m data.')
      : (allGoods.length
          ? allGoods[allGoods.length - 1]
          : (L === 'vi' ? `Bạn đã thực hiện ${totalActiveActions} thao tác chăm sóc cho ${chosenCrop.icon} ${chosenCrop.name.vi}.` : `You performed ${totalActiveActions} care actions for ${chosenCrop.icon} ${chosenCrop.name.en}.`));

  const card2 = !hasRealEffort
    ? (L === 'vi' ? 'Hãy chơi ít nhất 1 tuần và đọc GPM / SMAP / HLS 30 m bên phải để nhận phân tích.' : 'Play at least 1 week reading GPM / SMAP / HLS 30 m for real analysis.')
    : (allMistakes.length
        ? allMistakes[0]
        : (L === 'vi'
            ? `Không mắc lỗi nghiêm trọng nào trong ${weeksPlayed} tuần! Công trình đã xây: ${builtNames.length ? builtNames.join(', ') : 'Chưa xây thêm'}.`
            : `Zero major mistakes across ${weeksPlayed} weeks! Structures built: ${builtNames.length ? builtNames.join(', ') : 'None yet'}.`));

  const card3 = isIdleRun
    ? (L === 'vi'
        ? 'Hãy đọc bảng NASA bên phải mỗi tuần: bón ♻️ Hữu cơ nuôi đất, xây 🌾 Phủ rơm / 🛡️ Bờ bao, tưới khi GPM báo khô và bấm 🔍 Thăm đồng khi HLS 30 m báo ô sâu!'
        : 'Read the right NASA panel each week: apply ♻️ Organic manure, build 🌾 Mulch / 🛡️ Levee, irrigate on dry GPM weeks, and click 🔍 Ground-Truth for HLS 30 m pests!')
    : cropSuit.score < 65
      ? (L === 'vi' ? `Giống ${chosenCrop.name.vi} chỉ hợp ${cropSuit.score}% với ${f.station.name.vi} — vụ sau hãy chọn giống ≥80% ngay ở Bước 1!` : `${chosenCrop.name.en} is only a ${cropSuit.score}% match here — pick an ≥80% crop at Step 1 next time!`)
      : nLeach > 0
        ? (L === 'vi' ? `Đã rửa trôi ${nLeach} kg N/ha do bón Urea gần mưa lớn — vụ sau ưu tiên ♻️ Hữu cơ & xây 🛡️ Bờ bao!` : `${nLeach} kg N/ha leached from Urea before rain — switch to ♻️ Organic & build 🛡️ Levees!`)
        : nasaSkillScore < 55
          ? (L === 'vi' ? `Điểm Ứng dụng NASA mới đạt ${nasaSkillScore}/100 — hãy tích cực bấm 🔍 Thăm đồng khi HLS 30 m báo sâu và xây công trình chống hạn/úng nhé!` : `NASA Data Skill is ${nasaSkillScore}/100 — use 🔍 Ground-Truth for HLS 30 m alerts and build Mulch/Levee!`)
          : (L === 'vi' ? `Chiến thuật ứng dụng NASA rất chắc! Thử đổi sang vùng khí hậu khắc nghiệt hơn (Xavan Ghana hoặc Khô hạn Úc) để thử sức thêm.` : `Strong NASA-guided strategy! Try a tougher climate zone (Ghana Savanna or Australia Dryland) next.`);

  const basicGoodText = !hasRealEffort
    ? (L === 'vi' ? 'Vụ này bạn chưa gieo cây — hãy thử chọn 1 giống cây phù hợp và chăm sóc mỗi tuần nhé!' : 'You did not plant a crop this season — pick a suitable crop and care for it weekly!')
    : isIdleRun
      ? (L === 'vi' ? 'Cây đã lớn theo thời tiết, nhưng bạn chưa tưới, bón phân hay kiểm tra sâu bệnh.' : 'Crops grew naturally, but no weekly care actions were taken.')
      : (allGoods.length
          ? allGoods[allGoods.length - 1]
          : (L === 'vi' ? `Bạn đã chăm sóc khu vườn ${chosenCrop.icon} ${chosenCrop.name.vi} rất đều đặn (${totalActiveActions} thao tác)!` : `You cared for your ${chosenCrop.icon} ${chosenCrop.name.en} farm (${totalActiveActions} actions)!`));

  const basicTipText = !hasRealEffort || isIdleRun
    ? (L === 'vi' ? 'Mẹo: Mỗi tuần hãy bấm 1 nút vệ tinh bên phải để nhận +10 Xu, chọn tưới nước vừa đủ, bón Hữu cơ và kiểm tra sâu bệnh!' : 'Tip: Tap a satellite view each week for +10 Coins, water only when dry, use Organic care, and check for pests!')
    : nLeach > 0
      ? (L === 'vi' ? 'Mẹo: Khi trời sắp mưa to, bạn nhớ chọn Không tưới và ưu tiên phân Hữu cơ thay cho Hóa học nhé!' : 'Tip: Before heavy rain, skip watering and use Organic instead of Chemical fertilizer!')
      : nasaSkillScore < 60
        ? (L === 'vi' ? 'Mẹo: Bấm "🔍 Ra ruộng kiểm tra sâu & độ ẩm" khi thấy cảnh báo và xây thêm Phủ rơm hoặc Bờ bao để đạt điểm tối đa!' : 'Tip: Click "Check Field" when alerts appear and build Mulch or a Levee to boost your score!')
        : (L === 'vi' ? 'Bạn chơi rất giỏi! Thử sang một vùng khí hậu mới hoặc bật chế độ Chiến dịch để chinh phục 5 châu lục nhé!' : 'Great job! Try a new climate zone or Campaign mode to conquer all 5 continents!');

  const insightsEl = document.getElementById('report-insights');
  insightsEl.className = isKid ? 'report-insights-row basic-2col' : 'report-insights-row';
  insightsEl.innerHTML = isKid
    ? `
      <div class="insight-card insight-green">
        <strong>${L === 'vi' ? '✅ Điểm bạn làm tốt' : '✅ What Went Well'}</strong><br/>${basicGoodText}
      </div>
      <div class="insight-card insight-amber">
        <strong>${L === 'vi' ? '💡 Mẹo hay cho vụ sau' : '💡 Tip for Next Season'}</strong><br/>${basicTipText}
      </div>
    `
    : `
      <div class="insight-card insight-green">
        <strong>${L === 'vi' ? '✅ Điểm làm tốt nhất' : '✅ Best Move'}</strong><br/>${card1}
      </div>
      <div class="insight-card insight-blue">
        <strong>${L === 'vi' ? '📋 Ghi nhận & Cảnh báo thực tế' : '📋 Real Decisions & Alerts'}</strong><br/>${card2}
      </div>
      <div class="insight-card insight-amber">
        <strong>${L === 'vi' ? '🎯 Gợi ý cải thiện vụ sau' : '🎯 Tip for Next Season'}</strong><br/>${card3}
      </div>
    `;

  const proTeaser = document.getElementById('report-pro-teaser');
  if (proTeaser) {
    proTeaser.classList.toggle('hidden', !isKid);
    if (isKid) {
      proTeaser.innerHTML = `
        <div>
          <strong>📊 ${L === 'vi' ? 'Muốn xem báo cáo khoa học đầy đủ?' : 'Want the full scientific report?'}</strong>
          <div class="muted" style="font-size:0.8rem">${L === 'vi' ? 'Chuyển sang chế độ Chuyên nghiệp để xem Biểu đồ NDVI, Đối chứng canh tác, Câu hỏi phản tư, Xuất PDF & Kiểm chứng 10 năm (2006–2015).' : 'Switch to Pro Mode for NDVI charts, Blind-Farming Benchmark, Reflection Quiz, PDF Export & 10-Year Stress-Test (2006–2015).'}</div>
        </div>
        <button type="button" id="btn-switch-report-pro" class="btn-outline ui-mode-pill"><img class="ui-mode-icon" src="./assets/mode_pro_icon.png?v=20261207d" alt="" aria-hidden="true" /><span>${L === 'vi' ? 'Mở chế độ Chuyên nghiệp' : 'Open Pro Mode'}</span></button>
      `;
      const swBtn = document.getElementById('btn-switch-report-pro');
      if (swBtn) {
        swBtn.onclick = () => {
          state.uiMode = 'expert';
          try { localStorage.setItem('farm_with_nasa_ui_mode', 'expert'); } catch (err) { console.warn('[FarmWithNASA] Could not save expert UI mode:', err); }
          playGameSfx('click');
          openReportScreen();
        };
      }
    }
  }

  // 1) Same-Season Modeled Baseline Comparison: run fixed-routine policy through the SAME weekly engine & weather (Q09)
  const baseCard = document.getElementById('report-baseline-card');
  if (baseCard) {
    const blindWeeks = Math.max(1, weeksPlayed || f.totalWeeks || 7);
    const rows = f.dailyRows || [];
    const startIdxBase = Math.max(0, (f.dayIdx || 0) - blindWeeks * 7);
    const seasonWeeks = [];
    for (let w = 0; w < blindWeeks; w++) {
      const ch = rows.slice(startIdxBase + w * 7, startIdxBase + (w + 1) * 7);
      if (!ch.length) break;
      const solarAvg = ch.some((r) => Number.isFinite(r[9]))
        ? ch.reduce((s, r) => s + (Number.isFinite(r[9]) ? r[9] : 18), 0) / ch.length
        : 18;
      seasonWeeks.push({
        week: w + 1,
        t2m_c: ch.reduce((s, r) => s + r[1], 0) / ch.length,
        rain_mm: ch.reduce((s, r) => s + r[4], 0),
        solar_mj_m2: solarAvg,
        rh_pct: ch.reduce((s, r) => s + r[5], 0) / ch.length,
        gwetroot: ch.reduce((s, r) => s + r[7], 0) / ch.length,
      });
    }
    const baseLiv = (state.profiles?.livestock?.[0]) || { id: 'duck', thi_comfort_max: 78, thi_severe: 84, organic_manure_bonus: 6, base_output_usd_per_ha: 200 };
    const baseCfg = { scaleMode: f.scaleMode || 'smallholder', hasDrainage: false, hasDrip: false, hasMulch: false, hasShelter: false };
    const baseDecs = seasonWeeks.map((_, idx) => ({
      irrigate: true,
      irrigMm: 20,
      drain: false,
      fertilizer: idx % 2 === 1 ? 'urea' : 'none',
      coolLivestock: false,
    }));
    const baseSim = seasonWeeks.length ? runStressTestJS({ [String(state.startYear || '2018')]: seasonWeeks }, baseDecs, chosenCrop, baseLiv, baseCfg) : null;
    const baseRes = baseSim?.results?.[0];
    const blindIrrigMm = seasonWeeks.length * 20;
    const blindLeachKg = baseRes ? Number(((100 - Math.min(100, baseRes.sustScore)) * 0.45).toFixed(1)) : 0;
    const blindScore = baseRes ? Math.max(5, Math.min(100, Math.round(baseRes.sustScore))) : 0;
    const savedWater = blindIrrigMm - irrigMm;
    const savedN = Number((blindLeachKg - nLeach).toFixed(1));
    const scoreDelta = sustScore100 - blindScore;
    baseCard.innerHTML = `
      <div class="card-head" style="margin-bottom:6px">
        <strong style="font-size:0.88rem">⚖️ ${L === 'vi' ? 'So sánh mô phỏng cùng thời tiết: Chạy của bạn vs. Chính sách cơ sở (tưới 20 mm/tuần + Urea định kỳ)' : 'Same-Weather Model Comparison: Your Run vs. Baseline Policy (20 mm/wk + Periodic Urea)'}</strong>
      </div>
      <div class="baseline-grid">
        <div class="baseline-col">
          <div class="muted" style="font-size:0.72rem">${L === 'vi' ? 'Chỉ số so sánh' : 'Metric'}</div>
          <div>💧 ${L === 'vi' ? 'Nước tưới' : 'Irrigation'}</div>
          <div>🧪 ${L === 'vi' ? 'Đạm rửa trôi' : 'N Leaching'}</div>
          <div>🏆 ${L === 'vi' ? 'Điểm Bền vững' : 'Sust. Score'}</div>
        </div>
        <div class="baseline-col">
          <div class="muted" style="font-size:0.72rem">${L === 'vi' ? 'Chính sách cơ sở*' : 'Baseline Policy*'}</div>
          <div><strong>${blindIrrigMm} mm</strong></div>
          <div class="err-txt"><strong>${blindLeachKg} kg/ha</strong></div>
          <div class="warn-txt"><strong>${blindScore}/100</strong></div>
        </div>
        <div class="baseline-col highlight">
          <div class="muted" style="font-size:0.72rem">🛰️ ${L === 'vi' ? 'Bạn (Có NASA)' : 'You (w/ NASA)'}</div>
          <div class="${savedWater >= 0 ? 'ok-txt' : 'warn-txt'}"><strong>${irrigMm} mm</strong> ${savedWater > 0 ? `(-${savedWater})` : ''}</div>
          <div class="${savedN >= 0 ? 'ok-txt' : 'err-txt'}"><strong>${nLeach} kg/ha</strong> ${savedN > 0 ? `(-${savedN})` : ''}</div>
          <div class="${scoreDelta >= 0 ? 'ok-txt' : 'err-txt'}"><strong>${sustScore100}/100</strong> (${scoreDelta >= 0 ? `+${scoreDelta}` : scoreDelta})</div>
        </div>
      </div>
      <div class="muted" style="font-size:0.71rem;margin-top:6px">
        ${L === 'vi'
          ? '*Chính sách cơ sở chạy cùng bộ mô phỏng tuần trên đúng chuỗi thời tiết NASA vừa chơi (tưới cố định 20 mm/tuần + bón Urea cách tuần, không dùng dữ liệu hay công trình). Chỉ mang tính minh họa.'
          : '*Baseline policy runs through the same weekly engine on the exact same NASA weather series (fixed 20 mm/wk irrigation + biweekly Urea, no data/upgrades). Illustrative model comparison only.'}
      </div>
    `;
  }

  // 2) Stage-Specific (Campaign 5 Stages) & Rotating Varied NASA Reflection Mini-Quiz
  const quizCard = document.getElementById('report-quiz-card');
  if (quizCard) {
    const STAGE_QUIZZES = {
      stage_1_asia: {
        q: L === 'vi'
          ? '🌧️ Phản tư Màn 1 (ĐBSCL): Vì sao trong tuần mưa lớn GPM (≥35 mm), bón phân đạm Urea lại gây hại dù cây lúa đang cần dinh dưỡng?'
          : '🌧️ Stage 1 Check (Mekong Delta): Why does applying Urea before a heavy GPM rain week (≥35 mm) harm your farm?',
        opts: L === 'vi'
          ? [
              { ok: false, txt: 'Vì nước mưa làm hạt Urea đóng băng trên mặt đất.' },
              { ok: true, txt: 'Vì mưa lớn gây rửa trôi đạm theo dòng chảy, làm ô nhiễm nguồn nước và giảm điểm Môi trường.' },
              { ok: false, txt: 'Vì vệ tinh GPM không đo được mưa khi có phân đạm.' },
            ]
          : [
              { ok: false, txt: 'Rainwater freezes Urea granules on the surface.' },
              { ok: true, txt: 'Heavy rain washes nitrogen into runoff, polluting waterways and lowering Clean Env score.' },
              { ok: false, txt: 'GPM satellites cannot sense rain when fertilizer is applied.' },
            ],
        exp: L === 'vi'
          ? '✅ Chính xác! Dữ liệu mưa GPM kết hợp Bờ bao & Phân Hữu cơ giúp bảo vệ ĐBSCL khỏi ngập úng và rửa trôi đạm.'
          : '✅ Correct! Combining GPM rain data with Levees and Organic Manure protects the Mekong Delta from leaching.',
      },
      stage_2_europe: {
        q: L === 'vi'
          ? '🍇 Phản tư Màn 2 (Bordeaux): Vì sao SMAP 5 cm báo đất mặt khô nhưng bấm Thăm đồng (±3%) lại giúp bạn tiết kiệm nước?'
          : '🍇 Stage 2 Check (Bordeaux): Why does Ground-Truthing (±3%) save water even when SMAP 5 cm shows dry topsoil?',
        opts: L === 'vi'
          ? [
              { ok: true, txt: 'Vì SMAP chỉ đo 5 cm lớp mặt dễ bị gió thổi khô, trong khi tầng rễ sâu vẫn còn đủ ẩm nên chưa cần tưới thừa.' },
              { ok: false, txt: 'Vì cây nho ở châu Âu không bao giờ cần nước.' },
              { ok: false, txt: 'Vì Thăm đồng làm tăng lượng mưa tự nhiên.' },
            ]
          : [
              { ok: true, txt: 'SMAP only senses the top 5 cm dried by wind, while deeper root-zone moisture is still sufficient.' },
              { ok: false, txt: 'European vineyards never need water.' },
              { ok: false, txt: 'Ground-Truthing increases natural rainfall.' },
            ],
        exp: L === 'vi'
          ? '✅ Chuẩn xác! Hiểu giới hạn độ sâu 5 cm của SMAP giúp tránh "bẫy tưới thừa" ở vùng Địa Trung Hải.'
          : '✅ Spot on! Knowing SMAP’s 5 cm depth limit prevents unnecessary irrigation in Mediterranean climates.',
      },
      stage_3_africa: {
        q: L === 'vi'
          ? '☀️ Phản tư Màn 3 (Sahel): Khi chỉ số THI ≥ 78 ở vùng Xavan nóng, hành động nào vừa bảo vệ đàn vật nuôi vừa phục hồi đất bạc màu (SOM)?'
          : '☀️ Stage 3 Check (Sahel): When THI ≥ 78 in the hot Savanna, which pair of actions protects livestock AND restores degraded SOM?',
        opts: L === 'vi'
          ? [
              { ok: false, txt: 'Thả đàn ngoài bãi cỏ nắng gắt và bón Urea liên tục.' },
              { ok: true, txt: 'Đưa đàn về chuồng có mái (kết hợp Làm mát) và dùng Phân Hữu cơ 0 Xu từ đàn vật nuôi bón phục hồi SOM.' },
              { ok: false, txt: 'Bán hết đàn vật nuôi và bỏ ruộng trống.' },
            ]
          : [
              { ok: false, txt: 'Keep livestock grazing in the heat and apply synthetic Urea.' },
              { ok: true, txt: 'Shelter the herd in the roofed barn (with cooling) and recycle 0-Coin Organic Manure to rebuild SOM.' },
              { ok: false, txt: 'Sell all livestock and leave plots empty.' },
            ],
        exp: L === 'vi'
          ? '✅ Tuyệt vời! Vòng tuần hoàn Cây trồng – Vật nuôi – Đất là chìa khóa sống còn ở vùng Sahel.'
          : '✅ Great! The circular Crop–Livestock–Soil loop is vital for resilience in the Sahel.',
      },
      stage_4_americas: {
        q: L === 'vi'
          ? '⛈️ Phản tư Màn 4 (Iowa · 57 ha): Vì sao trên đại điền 57 ha, việc chuyển từ MODIS 250 m sang HLS 30 m lại cực kỳ quan trọng?'
          : '⛈️ Stage 4 Check (Iowa · 57 ha): Why is switching from MODIS 250 m to HLS 30 m critical on a 57 ha commercial farm?',
        opts: L === 'vi'
          ? [
              { ok: false, txt: 'Vì MODIS 250 m chỉ chụp được vào mùa đông.' },
              { ok: true, txt: 'Vì MODIS 250 m gộp mờ 9 thửa làm ẩn ổ sâu cục bộ, còn HLS 30 m chỉ rõ đúng thửa bệnh để xử lý kịp thời mà không rải phân đại trà (tránh phạt 1.6×).' },
              { ok: false, txt: 'Vì HLS 30 m tự động diệt sâu bệnh từ vũ trụ.' },
            ]
          : [
              { ok: false, txt: 'MODIS 250 m only works in winter.' },
              { ok: true, txt: 'MODIS 250 m blurs localized plot stress, whereas HLS 30 m pinpoints the affected plot so you avoid wasteful broadcasting (1.6× penalty).' },
              { ok: false, txt: 'HLS 30 m eliminates pests from orbit.' },
            ],
        exp: L === 'vi'
          ? '✅ Xuất sắc! Nông nghiệp chính xác 30 m giúp giảm hóa chất dư thừa và ngăn rửa trôi đạm quy mô lớn.'
          : '✅ Excellent! 30 m precision sensing cuts excess inputs and prevents large-scale runoff.',
      },
      stage_5_oceania: {
        q: L === 'vi'
          ? '🏜️ Phản tư Màn 5 (Mildura, Úc): Trong mùa hạn hán có tốc độ gió WS2M cao, biện pháp nào giúp giữ ẩm đất và tiết kiệm Quỹ nước 650 m³ tốt nhất?'
          : '🏜️ Stage 5 Check (Mildura, Australia): During severe drought with strong WS2M winds, what best protects soil moisture and your 650 m³ water budget?',
        opts: L === 'vi'
          ? [
              { ok: true, txt: 'Xây Phủ rơm sớm (giảm 22% bốc hơi do gió/nắng) và chỉ tưới đúng mức chênh lệch giữa ETc* với mưa dự báo.' },
              { ok: false, txt: 'Tưới tối đa 40 mm mỗi tuần bất kể quỹ nước cạn kiệt.' },
              { ok: false, txt: 'Chỉ nhìn nhiệt độ không khí mà bỏ qua tốc độ gió WS2M.' },
            ]
          : [
              { ok: true, txt: 'Build Mulch early (-22% wind/solar evaporation) and irrigate only the deficit between crop ETc* and forecast rain.' },
              { ok: false, txt: 'Irrigate 40 mm every week until the budget hits zero.' },
              { ok: false, txt: 'Ignore WS2M wind speed and only check air temperature.' },
            ],
        exp: L === 'vi'
          ? '✅ Chuẩn khoa học! Tốc độ gió WS2M và bức xạ mặt trời làm bốc hơi rất mạnh ở vùng khô hạn Úc.'
          : '✅ Scientifically sound! Strong WS2M winds and solar radiation rapidly drive evaporation in Australian drylands.',
      },
    };

    const GENERAL_QUIZ_BANK = [
      STAGE_QUIZZES.stage_1_asia,
      STAGE_QUIZZES.stage_2_europe,
      STAGE_QUIZZES.stage_3_africa,
      STAGE_QUIZZES.stage_4_americas,
      STAGE_QUIZZES.stage_5_oceania,
      {
        q: L === 'vi'
          ? '📅 Phản tư Luân canh NASA: Vì sao trồng độc canh 1 giống cây nhiều năm liền làm tụt Mùn đất (SOM), còn luân canh Đậu tương lại giúp đất khỏe hơn?'
          : '📅 NASA Rotation Check: Why does monoculture deplete Soil Organic Matter (SOM) across years, while rotating to Soybean helps restore it?',
        opts: L === 'vi'
          ? [
              { ok: true, txt: 'Vì cây họ đậu (Đậu tương) cộng sinh cố định đạm tự nhiên giúp phục hồi SOM (+12%) và cắt đứt chu kỳ sâu bệnh tích tụ.' },
              { ok: false, txt: 'Vì Đậu tương không cần ánh sáng mặt trời.' },
              { ok: false, txt: 'Vì vệ tinh NASA chỉ đo được cây Đậu tương.' },
            ]
          : [
              { ok: true, txt: 'Legumes like Soybean fix atmospheric nitrogen (+12% SOM) and break multi-year pest buildup.' },
              { ok: false, txt: 'Soybean does not require sunlight.' },
              { ok: false, txt: 'NASA satellites only observe Soybean fields.' },
            ],
        exp: L === 'vi'
          ? '✅ Chính xác! Canh tác bền vững được đo qua nhiều năm biến động khí hậu, không chỉ 1 vụ đơn lẻ.'
          : '✅ Correct! Sustainability is proven across multi-year climate variability, not a single season.',
      },
    ];

    const seedStr = `${f.station.id}_${state.startYear}_${chosenCrop.id}_${weeksPlayed}`;
    let hash = 0;
    for (let i = 0; i < seedStr.length; i++) hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
    const quiz = (curStage && STAGE_QUIZZES[curStage.id])
      ? STAGE_QUIZZES[curStage.id]
      : GENERAL_QUIZ_BANK[hash % GENERAL_QUIZ_BANK.length];

    quizCard.innerHTML = `
      <strong style="font-size:0.86rem;display:block;margin-bottom:6px">${quiz.q}</strong>
      <div class="quiz-opts">
        ${quiz.opts.map((o, idx) => `<button type="button" class="quiz-opt-btn" data-qok="${o.ok ? '1' : '0'}" data-qidx="${idx}">${String.fromCharCode(65 + idx)}. ${o.txt}</button>`).join('')}
      </div>
      <div id="quiz-feedback" class="muted" style="font-size:0.74rem;margin-top:6px"></div>
    `;
    quizCard.querySelectorAll('.quiz-opt-btn').forEach((btn) => {
      btn.onclick = () => {
        const isOk = btn.dataset.qok === '1';
        quizCard.querySelectorAll('.quiz-opt-btn').forEach((b) => {
          b.disabled = true;
          if (b.dataset.qok === '1') b.classList.add('quiz-correct');
          else if (b === btn && !isOk) b.classList.add('quiz-wrong');
        });
        const fb = document.getElementById('quiz-feedback');
        if (fb) {
          fb.className = isOk ? 'ok-txt' : 'warn-txt';
          fb.innerHTML = isOk ? quiz.exp : (L === 'vi' ? `💡 Gợi ý khoa học: ${quiz.exp}` : `💡 Science note: ${quiz.exp}`);
        }
        if (isOk) playGameSfx('harvest');
      };
    });
  }

  document.getElementById('stress-title').textContent = L === 'vi' ? '⏳ Kiểm chứng Chiến thuật Của Bạn trên 10 Năm (2006–2015)' : '⏳ Test YOUR Strategy Across 10 Years (2006–2015)';
  document.getElementById('btn-run-stress').textContent = L === 'vi' ? 'Chạy lại 2006–2015' : 'Re-run 2006–2015';
  document.getElementById('btn-new-world').textContent = L === 'vi' ? '↺ Đổi vị trí & Giống' : '↺ Change Site & Crop';
  document.getElementById('stress-desc').textContent = L === 'vi'
    ? 'Hệ thống lấy ĐÚNG giống cây bạn chọn, công trình bạn đã xây và lịch tưới/bón phân từng tuần của bạn để chạy thử trên 10 năm thời tiết NASA POWER độc lập (2006–2015):'
    : 'Replays YOUR exact chosen crop, built structures, and recorded weekly irrigation/fertilizer/shelter decisions across 10 independent NASA POWER years (2006–2015):';

  renderIndependentStressTest();
}

async function renderIndependentStressTest() {
  const f = state.farm;
  const L = state.lang;
  const log = f.weeklyDecisionLog || [];
  const gridEl = document.getElementById('stress-grid');
  const sumEl = document.getElementById('stress-summary');

  // If the player never planted any crop or never played a week, show honest 0/10 result!
  if (log.length === 0 || (!f.selectedCropId && (f.plantedCountTotal || 0) === 0)) {
    if (gridEl) gridEl.innerHTML = '';
    if (sumEl) {
      sumEl.innerHTML = (!f.selectedCropId && (f.plantedCountTotal || 0) === 0)
        ? (L === 'vi'
            ? '⚠️ <strong>Bỏ ruộng trống suốt 7 tuần (0 giống cây):</strong> Đạt <strong>0/10 năm có lãi (0%)</strong> — không gieo trồng nên không có sản lượng thu hoạch!'
            : '⚠️ <strong>Left Field Empty for 7 Weeks (0 crops):</strong> <strong>0/10 profitable years (0%)</strong> — nothing planted, zero harvest!')
        : (L === 'vi'
            ? '⏳ <strong>Chưa có dữ liệu chiến thuật của bạn!</strong> Hãy quay lại nông trại, chọn giống cây và hoàn thành ít nhất 1 tuần quyết định.'
            : '⏳ <strong>No player strategy recorded yet!</strong> Return to your farm, choose a crop, and complete at least 1 week of decisions.');
    }
    return;
  }

  const crop = state.profiles.crops.find((c) => c.id === f.selectedCropId) || state.profiles.crops[0];
  const ownedLiveId = (f.barns && f.barns.length) ? f.barns[0].livestockId : null;
  const livestock = ownedLiveId
    ? (state.profiles.livestock.find((l) => l.id === ownedLiveId) || state.profiles.livestock[0])
    : { ...state.profiles.livestock[0], base_output_usd_per_ha: 0, organic_manure_bonus: 0 };

  // Build 10 independent seasons from 2006..2015 using per-station NASA POWER shard + real solar_monthly (ALLSKY_SFC_SW_DWN)
  const seasons0615 = {};
  const mmdd = f.station.season_start_mmdd || '0501';
  const stressStationId = f.station.twinStationId || f.station.id;
  const stressDailyRows = (await ensureStationDaily(stressStationId, state.dailyStations)) || f.dailyRows;
  const solarMonthly = f.station.climatology?.solar_monthly || [];
  for (let yr = 2006; yr <= 2015; yr++) {
    const startStr = `${yr}${mmdd}`;
    const slice = stressDailyRows.filter((r) => r[0] >= startStr).slice(0, 84);
    const weeks = [];
    for (let w = 0; w < 12; w++) {
      const ch = slice.slice(w * 7, (w + 1) * 7);
      if (ch.length < 7) break; // Require complete 7-day weeks (Q15)
      const monthIdx = Math.max(0, Math.min(11, Number(String(ch[0][0]).slice(4, 6)) - 1));
      const fallbackSolar = solarMonthly[monthIdx] ?? 18;
      // Aggregate daily solar when available instead of monthly climatology (Q14)
      const realSolar = ch.some((r) => Number.isFinite(r[9]))
        ? ch.reduce((s, r) => s + (Number.isFinite(r[9]) ? r[9] : fallbackSolar), 0) / ch.length
        : fallbackSolar;
      weeks.push({
        week: w + 1,
        t2m_c: ch.reduce((s, r) => s + r[1], 0) / ch.length,
        rain_mm: ch.reduce((s, r) => s + r[4], 0),
        solar_mj_m2: realSolar,
        rh_pct: ch.reduce((s, r) => s + r[5], 0) / ch.length,
        gwetroot: ch.reduce((s, r) => s + r[7], 0) / ch.length,
      });
    }
    seasons0615[String(yr)] = weeks;
  }

  const config = {
    scaleMode: f.scaleMode || 'smallholder',
    hasDrainage: Boolean(f.farmUpgrades?.hasLevee),
    hasDrip: false,
    hasMulch: Boolean(f.farmUpgrades?.hasMulch),
    hasShelter: Boolean(f.barnUpgrades?.hasCooler),
  };

  // Replay the player's recorded weekly decisions with exact irrigMm (Q07)
  const decs = log.map((rec) => ({
    irrigate: Boolean(rec.irrigate) || (Number(rec.irrigMm) > 0),
    irrigMm: Number.isFinite(rec.irrigMm) ? rec.irrigMm : (rec.irrigate ? 20 : 0),
    drain: false,
    fertilizer: rec.fertilizer || 'none',
    coolLivestock: Boolean(rec.coolLivestock),
  }));

  // Truncate each year's weather to the recorded log length so short runs aren't padded
  const trimmedSeasons = {};
  for (const [yr, wks] of Object.entries(seasons0615)) {
    trimmedSeasons[yr] = wks.slice(0, Math.max(1, decs.length));
  }

  const res = runStressTestJS(trimmedSeasons, decs, crop, livestock, config);
  const irrCount = log.filter((w) => w.irrigate || Number(w.irrigMm) > 0).length;
  const orgCount = log.filter((w) => w.fertilizer === 'organic').length;
  const ureaCount = log.filter((w) => w.fertilizer === 'urea').length;
  // Count ground-truth actions once, not twice (Q06)
  const gtCount = log.some((w) => w.groundTruth) ? log.filter((w) => w.groundTruth).length : (f.groundTruthCount || 0);
  const activeCount = irrCount + orgCount + ureaCount + gtCount + (config.hasMulch ? 1 : 0) + (config.hasDrainage ? 1 : 0) + (config.hasShelter ? 1 : 0) + (f.barns?.length || 0);

  // Modeled operating overhead (~52% of baseline revenue) — no artificial action-count multiplier (Q06)
  const avgBaselineRev = res.results.length
    ? res.results.reduce((s, r) => s + Math.max(0, r.finalReward), 0) / res.results.length
    : 1200;
  const fixedOperatingCost = Math.round(Math.max(420, avgBaselineRev * 0.52));
  const adjustedResults = res.results.map((r) => {
    const netProfit = Math.round(r.finalReward - fixedOperatingCost);
    const adjMult = Number(r.sustMult.toFixed(2));
    return { ...r, netProfit, adjMult, ok: netProfit > 0 };
  });
  const profYrs = adjustedResults.filter((r) => r.ok).length;
  const survPct = Math.round((profYrs / Math.max(1, adjustedResults.length)) * 100);
  const refStationNote = f.station?.twinStationId && f.station.twinStationId !== f.station.id
    ? (L === 'vi' ? ` (dữ liệu trạm đối chứng: ${f.station.twinStationId})` : ` (reference station: ${f.station.twinStationId})`)
    : '';

  gridEl.innerHTML = adjustedResults
    .map((r) => `<div class="stress-card"><div class="muted">${r.year}</div><div class="${r.ok ? 'ok-txt' : 'err-txt'}">${r.netProfit >= 0 ? `+$${r.netProfit}` : `-$${Math.abs(r.netProfit)}`}</div><div>×${r.adjMult}</div></div>`)
    .join('');
  sumEl.innerHTML = activeCount === 0
    ? (L === 'vi'
        ? `📊 <strong>Mô phỏng lại ${log.length} tuần đã ghi (${crop.icon} ${crop.name.vi} · 0 thao tác${refStationNote}):</strong> Đạt <strong>${profYrs}/${adjustedResults.length} năm vượt ngưỡng chi phí giả định ($${fixedOperatingCost})</strong> trên thời tiết NASA POWER 2006–2015.`
        : `📊 <strong>Model Replay of ${log.length} Recorded Weeks (${crop.icon} ${crop.name.en} · 0 care actions${refStationNote}):</strong> Exceeded modeled operating cost ($${fixedOperatingCost}) in <strong>${profYrs}/${adjustedResults.length} years (${survPct}%)</strong> using 2006–2015 NASA POWER weather.`)
    : (L === 'vi'
        ? `📊 <strong>Mô phỏng lại ${log.length} tuần đã ghi (${crop.icon} ${crop.name.vi} · Tưới ${irrCount}/${log.length} tuần · Hữu cơ ${orgCount} · Urea ${ureaCount} · Thăm đồng ${gtCount}${refStationNote}):</strong> Đạt <strong>${profYrs}/${adjustedResults.length} năm vượt chi phí giả định ($${fixedOperatingCost})</strong> (${survPct}%), chỉ mang tính minh họa giáo dục.`
        : `📊 <strong>Model Replay of ${log.length} Recorded Weeks (${crop.icon} ${crop.name.en} · Irrigated ${irrCount}/${log.length} wks · Org ${orgCount} · Urea ${ureaCount} · Ground-Truth ${gtCount}${refStationNote}):</strong> Exceeded modeled operating cost ($${fixedOperatingCost}) in <strong>${profYrs}/${adjustedResults.length} years (${survPct}%)</strong> — illustrative educational model.`);
}

function showModal(title, html, opts = {}) {
  const modal = document.getElementById('action-modal');
  if (modal && modal.classList.contains('hidden')) {
    window.__lastFocusedBeforeModal = document.activeElement;
  }
  const card = document.querySelector('#action-modal .modal-card');
  if (card) card.classList.toggle('wide', Boolean(opts.wide));
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = html;
  modal.classList.remove('hidden');
  const closeBtn = document.getElementById('btn-close-modal');
  if (closeBtn) setTimeout(() => closeBtn.focus(), 10);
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
      ? `💧 Quỹ nước mùa vụ còn <strong>${f.waterBudgetM3 ?? 900} m³</strong>; ẩm rễ Thửa #${sel.tileNum} là <strong>${Math.round(sel.moisture)}%</strong> (SMAP 5cm mặt đất: ${Math.round(obs.gwettop * 100)}%). Xem mưa GPM 7 ngày bên phải — nếu sắp mưa ≥35mm thì chọn Tưới 0 mm để tiết kiệm Quỹ nước!`
      : `💧 Seasonal Water Budget left: <strong>${f.waterBudgetM3 ?? 900} m³</strong>; Plot #${sel.tileNum} root moisture is <strong>${Math.round(sel.moisture)}%</strong> (SMAP 5cm: ${Math.round(obs.gwettop * 100)}%). Check 7-day GPM rain before irrigating!`;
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
  if ((f.waterBudgetM3 ?? 900) < 180) {
    warnings.push(L === 'vi'
      ? `💧 <strong>Quỹ nước mùa vụ còn ít (${f.waterBudgetM3} m³):</strong> Chỉ tưới khi đất khô và GPM báo ít mưa!`
      : `💧 <strong>Seasonal Water Budget low (${f.waterBudgetM3} m³):</strong> Only irrigate during dry GPM weeks!`);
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
      <div class="small-label" style="margin:0">${L === 'vi' ? '💬 Trợ lý Nông trại (theo quy tắc & dữ liệu trạm hiện tại):' : '💬 Farm Advisor (rule-based helper using current station & catalog data):'}</div>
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

function openHandbookModal(initialTab = 'dict') {
  state.handbookTab = initialTab;
  const L = state.lang;
  const isKid = state.uiMode === 'kid';

  const renderTab = () => {
    const isDict = state.handbookTab === 'dict';
    const dictTerms = L === 'vi'
      ? (isKid
          ? [
              ['🌿 Soi cây xanh (NDVI)', 'Kính thần vệ tinh nhìn từ vũ trụ xem lá cây đang xanh tốt hay bị vàng úa, sâu bệnh.'],
              ['💧 Soi ẩm đất (SMAP 5 cm)', 'Đo độ ẩm lớp đất mặt trên cùng (5 cm). Đôi khi đất mặt khô vì gió nhưng rễ bên dưới vẫn ẩm, nên cần Ra ruộng kiểm tra!'],
              ['🌧️ Xem mây mưa (GPM)', 'Báo trước tuần tới mưa to hay ít mưa để biết lúc nào nên chọn Không tưới và tránh bón phân Hóa học.'],
              ['🌡️ Xem nắng nóng (THI)', 'Đo độ nóng bức cho bò, dê, vịt. Khi trời nóng quá (báo đỏ), hãy đưa vật nuôi vào chuồng cho mát!'],
              ['♻️ Phân Hữu cơ & Độ màu mỡ đất (SOM)', 'Phân hữu cơ từ vật nuôi giúp đất tơi xốp, giàu dinh dưỡng và không làm ô nhiễm sông ngòi khi trời mưa to.'],
              ['🔍 Kính rõ nét (30 m) vs Nhìn xa (250 m)', 'Kính 250 m nhìn mờ gộp cả 9 ô; bấm sang Kính rõ nét 30 m (HLS) sẽ thấy rõ ngay ô nào có sâu bệnh!'],
              ['⌨️ Phím tắt nhanh trên máy tính', 'Phím 1–9 chọn thửa ruộng; G Thăm đồng (±3%); N bật/tắt NDVI; Space kết thúc tuần; Esc đóng hộp thoại.'],
            ]
          : [
              ['NASA POWER', 'Bộ dữ liệu khí tượng nông nghiệp toàn cầu (T2M, T2M_MAX, T2M_MIN, PRECTOTCORR, RH2M, WS2M, ALLSKY_SFC_SW_DWN) theo ngày trên lưới 0.5° × 0.5° (~50 km).'],
              ['NASA POWER GWETTOP', 'Độ bão hòa tương đối lớp đất mặt 0–5 cm từ NASA POWER / MERRA-2 (khác với sản phẩm ảnh vùng rễ SMAP L4 trên GIBS).'],
        ['SMAP L4 Root-Zone (GIBS)', 'Lớp ảnh vệ tinh độ ẩm đất vùng rễ hiển thị trên bản đồ GIBS (chỉ tham khảo trực quan, tách biệt với số liệu POWER GWETTOP).'],
              ['NASADEM / Open-Meteo DEM', 'Mô hình số độ cao (Elevation m) và độ dốc (Slope °) quyết định nguy cơ rửa trôi phân bón & ngập úng.'],
              ['NOAA THI (Temperature-Humidity Index)', 'Chỉ số Nhiệt–Ẩm cho vật nuôi. Khi THI ≥ 78–80, gia súc gia cầm bị stress nhiệt, cần đưa vào chuồng & bật làm mát.'],
              ['GDD (Growing Degree Days)', 'Tổng tích ôn hữu hiệu tích lũy hằng ngày trên ngưỡng nhiệt cơ bản để cây chuyển qua các giai đoạn nảy mầm → trổ bông → chín.'],
              ['SOM (Soil Organic Matter)', 'Chất hữu cơ trong đất (%). Bón phân hữu cơ & luân canh đậu tương giúp tăng SOM, giữ nước và nâng Hệ số Bền vững.'],
              ['NDVI (HLS 30 m vs MODIS 250 m)', 'NDVI = (NIR − Red) / (NIR + Red) đo độ xanh tán lá (−1 đến 1; > 0,5 cây khỏe). HLS 30 m giúp phát hiện ổ sâu/khô cục bộ mà MODIS 250 m bị làm mờ.'],
              ['GPM IMERG', 'Dữ liệu lượng mưa vệ tinh toàn cầu (mm/ngày) giúp cảnh báo sớm mưa lớn để tránh bón phân Urea trước bão.'],
              ['Phím tắt & Trợ năng', 'Phím 1–9 chọn thửa; G Thăm đồng; N bật/tắt NDVI; Space qua tuần; Esc đóng bảng. Bản đồ gắn mã [G1]–[G5] hỗ trợ người mù màu.'],
            ])
      : [
          ['🌿 Plant Health (NDVI / HLS 30 m)', 'Satellite canopy greenness index. Sharp 30 m HLS reveals single-plot pests that blurry 250 m MODIS misses.'],
          ['💧 Soil Moisture (SMAP 5 cm)', 'Measures only the top 5 cm surface layer. Pair with Ground-Truthing (±3%) to check true deeper root moisture.'],
          ['🌧️ Rainfall (GPM IMERG)', 'Global precipitation dataset helping you skip irrigation and avoid Urea leaching before heavy storms.'],
          ['🌡️ Livestock Heat (NOAA THI)', 'Temperature-Humidity Index from NASA T2M & RH2M. Shelter or cool livestock when THI ≥ 78.'],
          ['♻️ Soil Carbon (SOM) & Rotation', 'Organic manure and Soybean rotation build Soil Organic Matter (SOM), water retention, and Sustainability score.'],
          ['⌨️ Keyboard Shortcuts & Accessibility', 'Keys 1–9 select plots; G Ground-Truth (±3%); N toggle NDVI; Space end week; Esc close modal. Map zones include [G1]–[G5] tags.'],
        ];

    const dictBody = `<div class="dict-list">${dictTerms.map(([k, v]) => `<div class="dict-item"><strong>${k}</strong><br/><span class="muted">${v}</span></div>`).join('')}</div>`;
    const limitsBody = `
      <div class="dict-item" style="border-left:4px solid #16a34a">
        <strong>✅ ${L === 'vi' ? '1. Dữ liệu thật tải trực tiếp từ NASA & DEM API:' : '1. Real Observations from NASA & DEM APIs:'}</strong><br/>
        • <strong>NASA POWER (2006–2025):</strong> ${L === 'vi' ? '7.305 ngày × 10 trạm toàn cầu + gọi trực tiếp khi bấm tọa độ tự do' : '7,305 days × 10 global stations + live API fetch for custom coordinates'} (<code>T2M</code>, <code>T2M_MAX</code>, <code>T2M_MIN</code>, <code>PRECTOTCORR</code>, <code>RH2M</code>, <code>GWETTOP</code>, <code>GWETROOT</code>, <code>WS2M</code>, <code>ALLSKY_SFC_SW_DWN</code>).<br/>
        • <strong>${L === 'vi' ? 'Địa hình thực tế (Open-Meteo DEM / Open-Elevation):' : 'Real Terrain (Open-Meteo DEM / Open-Elevation):'}</strong> ${L === 'vi' ? 'Lấy cao độ (m) và ước tính độ dốc (°) tại đúng tọa độ tự do người chơi chọn.' : 'Fetches live elevation (m) and estimated slope (°) at any custom coordinate.'}<br/>
        • <strong>NASA GIBS WMTS:</strong> ${L === 'vi' ? 'Lớp bản đồ vệ tinh thật MODIS NDVI, GPM IMERG và SMAP trong Máy tính bảng Vệ tinh (có lớp dự phòng khi ngoại tuyến).' : 'Live MODIS NDVI, GPM IMERG, and SMAP map tiles inside the Satellite Tablet (with offline fallback).'}
      </div>
      <div class="dict-item" style="border-left:4px solid #f59e0b">
        <strong>🧪 ${L === 'vi' ? '2. Lớp mô phỏng giáo dục của Game (KHÔNG thay thế khuyến cáo thực địa):' : '2. Educational Game Simulations (Not real-world field advice):'}</strong><br/>
        • ${L === 'vi' ? '<strong>Dự báo mưa 7 ngày*:</strong> GPM/POWER là dữ liệu quan trắc lịch sử (~4 giờ – 2–3 ngày trễ); dự báo tuần tới trong game được mô phỏng kèm nhiễu ±15% để rèn kỹ năng quản trị rủi ro.' : '<strong>7-day Rain Forecast*:</strong> GPM/POWER are historical observations; in-game forecasts add ±15% modeled noise for risk training.'}<br/>
        • ${L === 'vi' ? '<strong>Nhu cầu ETc*, HLS 30 m vs MODIS 250 m, Luân canh SOM & Quỹ nước:</strong> Công thức nông học rút gọn giúp người học hiểu rõ giới hạn độ sâu SMAP (5 cm), lưới thô POWER (~50 km), bốc hơi gió WS2M và vai trò Thăm đồng (±3%).' : '<strong>Modeled ETc*, HLS 30 m vs MODIS 250 m, SOM Rotation & Water Budget:</strong> Stylized agronomic models teaching SMAP 5 cm depth limits, 50 km pixel scale, WS2M wind evaporation, and Ground-Truthing (±3%).'}
      </div>
    `;

    showModal(L === 'vi' ? '📚 Cẩm nang Nông dân Vũ trụ NASA' : '📚 NASA Space Farmer Handbook', `
      <div class="handbook-tabs">
        <button type="button" class="dec-seg-btn ${isDict ? 'active' : ''}" id="hb-tab-dict">📖 ${L === 'vi' ? 'Giải nghĩa & Từ điển' : 'Glossary & Guide'}</button>
        <button type="button" class="dec-seg-btn ${!isDict ? 'active' : ''}" id="hb-tab-limits">🛰️ ${L === 'vi' ? 'Minh bạch Dữ liệu NASA' : 'NASA Data & Limits'}</button>
      </div>
      ${isDict ? dictBody : limitsBody}
    `, { wide: true });

    const dBtn = document.getElementById('hb-tab-dict');
    const lBtn = document.getElementById('hb-tab-limits');
    if (dBtn) dBtn.onclick = () => { state.handbookTab = 'dict'; renderTab(); };
    if (lBtn) lBtn.onclick = () => { state.handbookTab = 'limits'; renderTab(); };
  };

  renderTab();
}

function openDataLimitsModal() {
  openHandbookModal('limits');
}

function applyCampaignStageSelection(stageId) {
  const stg = getCampaignStageById(stageId) || CAMPAIGN_STAGES[0];
  state.activeCampaignStageId = stg.id;
  const found = state.regions.find((r) => r.id === stg.stationId);
  if (found) {
    state.selectedStation = found;
    state.isFreeCoord = false;
    if (state.setupMap) state.setupMap.setView([found.lat, found.lon], 4);
  }
  state.startYear = stg.startYear;
  state.scaleMode = stg.scaleMode;
  renderSetup();
}

function startNextDynastyYear() {
  const f = state.farm;
  if (!f) return;
  const nextYear = Math.min(2025, Number(state.startYear || 2018) + 1);
  const avgSom = f.grid.reduce((s, t) => s + (t.som || 75), 0) / Math.max(1, f.grid.length);
  state.gameMode = 'dynasty';
  state.startYear = String(nextYear);
  state.dynastyCarryOver = {
    avgSom,
    coins: f.coins,
    farmUpgrades: { ...(f.farmUpgrades || {}) },
    barnUpgrades: { ...(f.barnUpgrades || {}) },
    barns: (f.barns || []).map((b) => ({ ...b })),
    meadowFlowers: [...(f.meadowFlowers || [])],
    dynastyStreak: (f.dynastyStreak || 1) + 1,
    previousCropId: f.selectedCropId || null,
  };
  startFarmGame({ resumeSaved: false });
  state.dynastyCarryOver = null;
}

function openTutorialModal() {
  const L = state.lang;
  const eng = state.tutorialEngine;
  if (eng.completed) eng.reset();

  const renderStep = (feedbackHtml = '') => {
    const st = eng.getCurrentState();
    const dots = Array.from({ length: st.totalSteps }, (_, i) => {
      const idx = i + 1;
      const cls = st.completed || idx < st.currentStep ? 'done' : idx === st.currentStep ? 'active' : '';
      return `<div class="v2-tut-dot ${cls}"></div>`;
    }).join('');

    if (st.completed) {
      const p = loadPlayerProfile();
      p.tutorialCompleted = true;
      if (!p.badgesEarned.includes('cadet_training')) p.badgesEarned.push('cadet_training');
      savePlayerProfile(p);
      showModal(L === 'vi' ? '🎓 Hoàn thành Khóa Huấn luyện 5 Bước!' : '🎓 5-Step Training Complete!', `
        <div class="v2-tut-step-bar">${dots}</div>
        <div class="dict-item" style="border-left:4px solid #16a34a">
          <strong>🎉 ${L === 'vi' ? 'Chúc mừng! Bạn đã nhận Huy hiệu Tập sự Nông dân Vũ trụ.' : 'Congrats! You earned the Space Farmer Cadet badge.'}</strong><br/>
          ${L === 'vi' ? `Xu thực hành: <strong>${st.resources.coins} Xu</strong> · Quỹ nước giữ nguyên: <strong>${st.resources.waterBudgetM3} m³</strong> · Chế độ ảnh: <strong>${st.resources.resolutionMode}</strong>.` : `Practice Coins: <strong>${st.resources.coins}</strong> · Water Saved: <strong>${st.resources.waterBudgetM3} m³</strong> · Lens: <strong>${st.resources.resolutionMode}</strong>.`}
        </div>
        ${feedbackHtml}
        <div class="v2-tut-choice-row">
          <button type="button" id="btn-tut-finish" class="btn-primary-sm">${L === 'vi' ? '🚀 Bắt đầu chơi ngay' : '🚀 Start Playing'}</button>
          <button type="button" id="btn-tut-restart" class="btn-outline">${L === 'vi' ? '↺ Học lại từ Bước 1' : '↺ Replay Training'}</button>
        </div>
      `, { wide: true });
      document.getElementById('btn-tut-finish').onclick = () => document.getElementById('action-modal').classList.add('hidden');
      document.getElementById('btn-tut-restart').onclick = () => { eng.reset(); renderStep(); };
      return;
    }

    const d = st.data;
    showModal(L === 'vi' ? '🎓 Khóa Huấn luyện Thực hành 5 Bước' : '🎓 Interactive 5-Step NASA Training', `
      <div class="v2-tut-step-bar">${dots}</div>
      <div class="dict-item" style="margin-bottom:8px">
        <div class="muted" style="font-size:0.75rem;margin-bottom:4px">
          💰 ${st.resources.coins} ${L === 'vi' ? 'Xu' : 'Coins'} · 💧 ${st.resources.waterBudgetM3} m³ · 🛰️ ${st.resources.resolutionMode}
        </div>
        <strong style="font-size:0.96rem">${d.title[L]}</strong>
      </div>
      <div class="dict-item" style="border-left:4px solid #2563eb;margin-bottom:8px">
        ${d.nasaPanel[L].map((line) => `<div>${line}</div>`).join('')}
      </div>
      <p style="font-size:0.86rem;line-height:1.45;margin:6px 0">${d.prompt[L]}</p>
      ${feedbackHtml}
      <div class="v2-tut-choice-row">
        ${d.choices.map((ch) => `<button type="button" class="btn-primary-sm v2-tut-act-btn" data-tact="${ch.id}">${ch.label[L]}</button>`).join('')}
      </div>
    `, { wide: true });

    document.querySelectorAll('.v2-tut-act-btn').forEach((btn) => {
      btn.onclick = () => {
        const res = eng.submitAction(btn.dataset.tact);
        const fb = res.feedback
          ? `<div class="dict-item" style="margin-top:8px;border-left:4px solid ${res.ok ? '#16a34a' : '#ef4444'}">${res.ok ? '✅' : '⚠️'} ${res.feedback[L]}</div>`
          : '';
        if (res.ok) playGameSfx('harvest');
        renderStep(fb);
      };
    });
  };

  renderStep();
}

async function openProfileLeaderboardModal() {
  const L = state.lang;
  const prof = loadPlayerProfile();
  const lb = await fetchLeaderboard(12);
  const earnedSet = new Set(prof.badgesEarned || []);
  if (prof.tutorialCompleted) earnedSet.add('cadet_training');
  if ((prof.completedCampaignStages || []).length >= 1) earnedSet.add('continent_conqueror');
  if ((prof.maxRotationStreak || 0) >= 2) earnedSet.add('rotation_master');
  const earnedCount = ACHIEVEMENT_CATALOG.filter((a) => earnedSet.has(a.id)).length;

  showModal(L === 'vi' ? '🏆 Hồ sơ Nông dân Vũ trụ & Bảng xếp hạng' : '🏆 Space Farmer Profile & Leaderboard', `
    <div class="v2-profile-grid">
      <div class="v2-profile-stat"><span class="muted">${L === 'vi' ? 'Chiến dịch' : 'Campaign'}</span><strong>${prof.completedCampaignStages.length} / 5</strong></div>
      <div class="v2-profile-stat"><span class="muted">${L === 'vi' ? 'Chuỗi Luân canh' : 'Max Rotation'}</span><strong>${prof.maxRotationStreak || 0} ${L === 'vi' ? 'năm' : 'yrs'}</strong></div>
      <div class="v2-profile-stat"><span class="muted">${L === 'vi' ? 'Tổng số vụ' : 'Seasons'}</span><strong>${prof.totalSeasonsPlayed || 0}</strong></div>
      <div class="v2-profile-stat"><span class="muted">${L === 'vi' ? 'Huấn luyện' : 'Training'}</span><strong>${prof.tutorialCompleted ? '✅' : '⏳'}</strong></div>
      <button type="button" id="btn-toggle-badges-panel" class="v2-profile-stat clickable" title="${L === 'vi' ? 'Bấm để xem chi tiết từng danh hiệu' : 'Click to inspect each badge'}">
        <span class="muted">${L === 'vi' ? '🏅 Danh hiệu ▾' : '🏅 Badges ▾'}</span>
        <strong>${earnedCount} / ${ACHIEVEMENT_CATALOG.length}</strong>
      </button>
    </div>
    <div id="v2-badges-panel" class="dict-item hidden" style="margin-bottom:8px;border-left:4px solid #2563eb">
      <strong>🏅 ${L === 'vi' ? 'Danh sách Danh hiệu (Bấm vào từng danh hiệu để xem cách đạt):' : 'Achievements (Click any badge to see how to unlock):'}</strong>
      <div class="v2-badge-grid">
        ${ACHIEVEMENT_CATALOG.map((ach, idx) => {
          const isEarned = earnedSet.has(ach.id);
          return `<button type="button" class="v2-badge-chip ${isEarned ? 'earned' : 'locked'} ${idx === 0 ? 'active' : ''}" data-ach-id="${ach.id}">${ach.icon} ${ach.name[L]} ${isEarned ? '✅' : '🔒'}</button>`;
        }).join('')}
      </div>
      <div id="v2-badge-detail" class="info-banner" style="margin-top:8px;font-size:0.8rem"></div>
    </div>
    <div class="dict-item" style="margin-bottom:8px">
      <strong>🏅 ${L === 'vi' ? 'Bảng xếp hạng Điểm Bền vững' : 'Sustainability Leaderboard'}</strong>
      <span class="muted" style="font-size:0.74rem;margin-left:6px">(${lb.source === 'supabase' ? '☁️ Cloud Supabase' : (L === 'vi' ? '💾 Cục bộ + Mốc đối chứng NASA' : '💾 Local + NASA Benchmarks')})</span>
      <table class="v2-lb-table">
        <thead>
          <tr><th>#</th><th>${L === 'vi' ? 'Người chơi' : 'Player'}</th><th>${L === 'vi' ? 'Vùng' : 'Region'}</th><th>${L === 'vi' ? 'Chế độ' : 'Mode'}</th><th>${L === 'vi' ? 'Điểm' : 'Score'}</th></tr>
        </thead>
        <tbody>
          ${lb.entries.map((e, i) => `
            <tr>
              <td><strong>${i + 1}</strong></td>
              <td>${escapeHtml(L === 'vi' ? (e.nameVi || e.name) : e.name)}</td>
              <td>${escapeHtml(L === 'vi' ? (e.regionNameVi || e.regionName) : e.regionName)}</td>
              <td>${e.mode === 'dynasty' ? `📅 ${escapeHtml(e.streakYears)} ${L === 'vi' ? 'năm' : 'y'}` : e.mode === 'campaign' ? '🏆' : '🌍'}</td>
              <td><strong>${escapeHtml(e.score)}/100</strong></td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    <div class="dict-item">
      <strong>🔄 ${L === 'vi' ? 'Đồng bộ tiến độ sang máy khác (Không cần đăng nhập):' : 'Transfer Progress Across Devices (No Login Needed):'}</strong>
      <div class="v2-lb-inline-form">
        <button type="button" id="btn-export-sync" class="btn-outline">${L === 'vi' ? '📤 Sao chép Mã đồng bộ' : '📤 Copy Sync Code'}</button>
        <input id="inp-import-sync" type="text" placeholder="${L === 'vi' ? 'Dán mã đồng bộ vào đây...' : 'Paste sync code here...'}" />
        <button type="button" id="btn-import-sync" class="btn-primary-sm">${L === 'vi' ? '📥 Khôi phục' : '📥 Import'}</button>
      </div>
      <div id="sync-status-msg" class="muted" style="font-size:0.76rem;margin-top:4px"></div>
    </div>
  `, { wide: true });

  const renderBadgeDetail = (achId) => {
    const ach = ACHIEVEMENT_CATALOG.find((a) => a.id === achId) || ACHIEVEMENT_CATALOG[0];
    const isEarned = earnedSet.has(ach.id);
    const det = document.getElementById('v2-badge-detail');
    if (det) {
      det.innerHTML = `
        <strong>${ach.icon} ${ach.name[L]}</strong> — <span class="${isEarned ? 'ok-txt' : 'warn-txt'}">${isEarned ? (L === 'vi' ? '✅ Đã đạt được!' : '✅ Unlocked!') : (L === 'vi' ? '🔒 Chưa đạt' : '🔒 Locked')}</span><br/>
        <div style="margin-top:3px">📌 <strong>${L === 'vi' ? 'Cách đạt danh hiệu:' : 'How to unlock:'}</strong> ${ach.howTo[L]}</div>
      `;
    }
  };
  renderBadgeDetail(ACHIEVEMENT_CATALOG[0].id);

  const togBadges = document.getElementById('btn-toggle-badges-panel');
  const badgesPanel = document.getElementById('v2-badges-panel');
  if (togBadges && badgesPanel) {
    togBadges.onclick = () => badgesPanel.classList.toggle('hidden');
  }
  document.querySelectorAll('.v2-badge-chip').forEach((chip) => {
    chip.onclick = () => {
      document.querySelectorAll('.v2-badge-chip').forEach((c) => c.classList.toggle('active', c === chip));
      renderBadgeDetail(chip.dataset.achId);
    };
  });

  const expBtn = document.getElementById('btn-export-sync');
  if (expBtn) {
    expBtn.onclick = async () => {
      const code = exportProfileSyncCode(state.currentUser || 'guest_v2');
      const copied = await copyTextSafe(code);
      const inpEl = document.getElementById('inp-import-sync');
      if (!copied && inpEl) inpEl.value = code;
      const msg = document.getElementById('sync-status-msg');
      if (msg) {
        msg.className = copied ? 'ok-txt' : 'warn-txt';
        msg.textContent = copied
          ? (L === 'vi' ? '✅ Đã sao chép Mã đồng bộ (gồm hồ sơ & nông trại đang lưu) vào bộ nhớ tạm!' : '✅ Sync code (profile + saved farm) copied to clipboard!')
          : (L === 'vi' ? '⚠️ Trình duyệt chặn tự động sao chép — mã đã được điền vào ô bên dưới để bạn tự copy.' : '⚠️ Clipboard blocked — code placed in the input box below for manual copy.');
      }
    };
  }
  const impBtn = document.getElementById('btn-import-sync');
  if (impBtn) {
    impBtn.onclick = () => {
      const inp = document.getElementById('inp-import-sync')?.value || '';
      const msg = document.getElementById('sync-status-msg');
      try {
        const userKey = state.currentUser || 'guest_v2';
        importProfileSyncCode(inp, userKey);
        loadUserProgress(userKey);
        if (msg) {
          msg.className = 'ok-txt';
          msg.textContent = L === 'vi' ? '✅ Đã khôi phục hồ sơ & tiến độ thành công!' : '✅ Profile & progress restored!';
        }
        renderSetup();
      } catch (_) {
        if (msg) {
          msg.className = 'err-txt';
          msg.textContent = L === 'vi' ? '⚠️ Mã đồng bộ không hợp lệ hoặc bị hỏng.' : '⚠️ Invalid or corrupted sync code.';
        }
      }
    };
  }
}

init();
