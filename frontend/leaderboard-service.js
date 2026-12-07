/**
 * Auto-Save Profile, Achievements & Cloud-Ready Leaderboard Service (Bản 2 — Team SIRIUS)
 *  - Zero-login-wall: automatically persists progress to localStorage under a default profile
 *  - Tracks Campaign stages, Multi-Season Rotation streaks, Best scores per region, Tutorial badge
 *  - Supports 1-click Export/Import Sync Code across devices
 *  - Supabase-ready: if window.SIRIUS_SUPABASE_CONFIG = { url, anonKey } is provided, syncs Global Leaderboard live!
 */

const PROFILE_KEY = 'sirius_v2_player_profile';
const LEADERBOARD_KEY = 'sirius_v2_leaderboard_entries';

export const ACHIEVEMENT_CATALOG = [
  {
    id: 'cadet_training',
    icon: '🎓',
    name: { vi: 'Tập sự Nông dân Vũ trụ', en: 'Space Farmer Cadet' },
    howTo: {
      vi: 'Hoàn thành đủ 5 bước trong Khóa Huấn luyện Thực hành NASA (nút 🎓 Huấn luyện 5 bước trên thanh công cụ).',
      en: 'Complete all 5 interactive steps in the NASA Training Course (🎓 5-Step Training button in the top bar).',
    },
  },
  {
    id: 'satellite_detective',
    icon: '🛰️',
    name: { vi: 'Thám tử Vệ tinh NASA', en: 'NASA Satellite Detective' },
    howTo: {
      vi: 'Chủ động soi ảnh vệ tinh (NDVI / HLS 30 m / SMAP / GPM) và bấm Thăm đồng (±3%) ít nhất 2 lần trong một mùa vụ.',
      en: 'Inspect NASA satellite layers (NDVI / HLS 30 m / SMAP / GPM) and run Ground-Truthing (±3%) at least twice in one season.',
    },
  },
  {
    id: 'water_master',
    icon: '💧',
    name: { vi: 'Vua Cân bằng Nước', en: 'Water Balance Master' },
    howTo: {
      vi: 'Hoàn thành mùa vụ với Điểm Tiết kiệm Nước ≥ 85/100 nhờ đối chiếu nhu cầu ETc* với dự báo mưa GPM.',
      en: 'Finish a season with Water Saving Score ≥ 85/100 by matching irrigation to ETc* and GPM rain forecasts.',
    },
  },
  {
    id: 'agroecology_master',
    icon: '🌱',
    name: { vi: 'Bậc thầy Nông sinh thái', en: 'NASA Agroecology Master' },
    howTo: {
      vi: 'Đạt Tổng điểm Bền vững ≥ 85/100 và Điểm Môi trường sạch ≥ 80/100 (tránh rửa trôi đạm Urea).',
      en: 'Achieve Sustainability Score ≥ 85/100 and Clean Environment ≥ 80/100 (zero heavy Urea leaching).',
    },
  },
  {
    id: 'continent_conqueror',
    icon: '🏆',
    name: { vi: 'Nhà Chinh phục Châu lục', en: 'Continent Conqueror' },
    howTo: {
      vi: 'Vượt qua ít nhất 1 màn trong chế độ Chiến dịch 5 Châu lục để thắp sáng vùng khí hậu đầu tiên trên bản đồ.',
      en: 'Pass at least 1 stage in the 5-Continent Campaign mode to light up your first climate zone on the map.',
    },
  },
  {
    id: 'rotation_master',
    icon: '📅',
    name: { vi: 'Bậc thầy Luân canh Đa niên', en: 'Multi-Season Rotation Master' },
    howTo: {
      vi: 'Duy trì chuỗi Luân canh Đa niên từ 2 năm liên tiếp trở lên (giữ Mùn đất SOM ≥ 75% qua nhiều vụ).',
      en: 'Maintain a Multi-Season Rotation streak of 2+ consecutive years while keeping Soil Organic Matter ≥ 75%.',
    },
  },
];

const SEED_LEADERBOARD = [
  { name: 'NASA Reference · Mekong', nameVi: 'Mốc chuẩn NASA · ĐBSCL', regionId: 'asia_mekong', regionName: 'Mekong Delta', regionNameVi: 'ĐBSCL (Cà Mau)', mode: 'campaign', score: 91, streakYears: 1, date: '2026-11-30', isSeed: true },
  { name: 'SIRIUS Agro-Lab · Iowa', nameVi: 'Phòng thí nghiệm SIRIUS · Iowa', regionId: 'americas_iowa', regionName: 'Iowa, USA', regionNameVi: 'Iowa, Hoa Kỳ', mode: 'dynasty', score: 88, streakYears: 4, date: '2026-11-30', isSeed: true },
  { name: 'Space Cadet · Sahel', nameVi: 'Học viên Vũ trụ · Sahel', regionId: 'africa_kumasi', regionName: 'Sahel Belt', regionNameVi: 'Vành đai Sahel', mode: 'campaign', score: 84, streakYears: 2, date: '2026-11-30', isSeed: true },
  { name: 'Eco-Navigator · Mildura', nameVi: 'Nông dân Sinh thái · Mildura', regionId: 'oceania_mildura', regionName: 'Mildura, Australia', regionNameVi: 'Mildura, Úc', mode: 'dynasty', score: 82, streakYears: 3, date: '2026-11-30', isSeed: true },
  { name: 'Traditional Blind Farm', nameVi: 'Canh tác mù truyền thống', regionId: 'asia_mekong', regionName: 'Mekong Delta', regionNameVi: 'ĐBSCL (Cà Mau)', mode: 'sandbox', score: 42, streakYears: 1, date: '2026-11-30', isSeed: true },
];

export function loadPlayerProfile() {
  const fallback = {
    nickname: '',
    tutorialCompleted: false,
    completedCampaignStages: [],
    bestScoreByStation: {},
    maxRotationStreak: 0,
    totalSeasonsPlayed: 0,
    badgesEarned: [],
    updatedAt: Date.now(),
  };
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return { ...fallback, ...parsed };
  } catch (_) {
    return fallback;
  }
}

export function savePlayerProfile(profile) {
  const next = { ...profile, updatedAt: Date.now() };
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
  } catch (_) {}
  return next;
}

export function recordSeasonOutcome({ stationId, score, mode, rotationStreak = 1, campaignStageId = null, campaignPassed = false, badgeNames = [], runId = null }) {
  const p = loadPlayerProfile();
  if (!Array.isArray(p.recordedRunIds)) p.recordedRunIds = [];
  if (runId && p.recordedRunIds.includes(runId)) {
    return p;
  }
  if (runId) {
    p.recordedRunIds = [...p.recordedRunIds.slice(-49), runId];
  }
  p.totalSeasonsPlayed = (p.totalSeasonsPlayed || 0) + 1;
  if (!p.bestScoreByStation || typeof p.bestScoreByStation !== 'object' || Array.isArray(p.bestScoreByStation)) {
    p.bestScoreByStation = {};
  }
  p.bestScoreByStation[stationId] = Math.max(p.bestScoreByStation[stationId] || 0, score);
  if (mode === 'dynasty') {
    p.maxRotationStreak = Math.max(p.maxRotationStreak || 0, rotationStreak);
  }
  if (!Array.isArray(p.completedCampaignStages)) p.completedCampaignStages = [];
  if (campaignStageId && campaignPassed && !p.completedCampaignStages.includes(campaignStageId)) {
    p.completedCampaignStages.push(campaignStageId);
  }
  const badgeSet = new Set(Array.isArray(p.badgesEarned) ? p.badgesEarned : []);
  badgeNames.forEach((b) => badgeSet.add(b));
  p.badgesEarned = [...badgeSet];
  return savePlayerProfile(p);
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validateAndNormalizeProfile(rawProfile) {
  if (!isPlainObject(rawProfile)) {
    throw new Error('Invalid profile object');
  }
  if (rawProfile.nickname !== undefined && typeof rawProfile.nickname !== 'string') {
    throw new Error('Invalid nickname');
  }
  if (rawProfile.tutorialCompleted !== undefined && typeof rawProfile.tutorialCompleted !== 'boolean') {
    throw new Error('Invalid tutorialCompleted');
  }
  if (!Array.isArray(rawProfile.completedCampaignStages) || !rawProfile.completedCampaignStages.every((s) => typeof s === 'string')) {
    throw new Error('Invalid completedCampaignStages');
  }
  if (!isPlainObject(rawProfile.bestScoreByStation)) {
    throw new Error('Invalid bestScoreByStation');
  }
  const cleanScores = {};
  for (const [k, v] of Object.entries(rawProfile.bestScoreByStation)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) {
      throw new Error('Invalid station score');
    }
    cleanScores[String(k).slice(0, 64)] = v;
  }
  if (!Array.isArray(rawProfile.badgesEarned) || !rawProfile.badgesEarned.every((b) => typeof b === 'string')) {
    throw new Error('Invalid badgesEarned');
  }
  const maxStreak = rawProfile.maxRotationStreak ?? 0;
  const totalSeasons = rawProfile.totalSeasonsPlayed ?? 0;
  if (typeof maxStreak !== 'number' || !Number.isFinite(maxStreak) || maxStreak < 0) {
    throw new Error('Invalid maxRotationStreak');
  }
  if (typeof totalSeasons !== 'number' || !Number.isFinite(totalSeasons) || totalSeasons < 0) {
    throw new Error('Invalid totalSeasonsPlayed');
  }
  return {
    nickname: String(rawProfile.nickname || '').slice(0, 40),
    tutorialCompleted: Boolean(rawProfile.tutorialCompleted),
    completedCampaignStages: rawProfile.completedCampaignStages.slice(0, 20),
    bestScoreByStation: cleanScores,
    maxRotationStreak: Math.floor(maxStreak),
    totalSeasonsPlayed: Math.floor(totalSeasons),
    badgesEarned: rawProfile.badgesEarned.slice(0, 50),
    recordedRunIds: Array.isArray(rawProfile.recordedRunIds)
      ? rawProfile.recordedRunIds.filter((r) => typeof r === 'string').slice(-50)
      : [],
    updatedAt: Date.now(),
  };
}

function validateAndNormalizeBoard(rawBoard) {
  if (!Array.isArray(rawBoard)) {
    throw new Error('Invalid localBoard');
  }
  return rawBoard.slice(0, 50).map((e) => {
    if (!isPlainObject(e) || typeof e.name !== 'string' || typeof e.score !== 'number' || !Number.isFinite(e.score)) {
      throw new Error('Invalid leaderboard entry');
    }
    return {
      name: e.name.slice(0, 60),
      nameVi: typeof e.nameVi === 'string' ? e.nameVi.slice(0, 60) : undefined,
      regionId: typeof e.regionId === 'string' ? e.regionId.slice(0, 64) : 'asia_mekong',
      regionName: typeof e.regionName === 'string' ? e.regionName.slice(0, 80) : '',
      regionNameVi: typeof e.regionNameVi === 'string' ? e.regionNameVi.slice(0, 80) : undefined,
      mode: typeof e.mode === 'string' ? e.mode.slice(0, 24) : 'sandbox',
      score: Math.max(0, Math.min(100, Math.round(e.score))),
      streakYears: typeof e.streakYears === 'number' && Number.isFinite(e.streakYears) ? Math.max(1, Math.floor(e.streakYears)) : 1,
      date: typeof e.date === 'string' ? e.date.slice(0, 20) : '',
      isSeed: Boolean(e.isSeed),
    };
  });
}

export function exportProfileSyncCode(userKey = 'guest_v2') {
  let userProgress = null;
  try {
    const rawUser = localStorage.getItem(`farm_with_nasa_user_${userKey}`);
    if (rawUser) userProgress = JSON.parse(rawUser);
  } catch (_) {}
  const payload = {
    v: 2,
    profile: loadPlayerProfile(),
    localBoard: getLocalLeaderboardRaw(),
    userProgress,
  };
  const json = JSON.stringify(payload);
  return btoa(unescape(encodeURIComponent(json)));
}

export function importProfileSyncCode(code, userKey = 'guest_v2') {
  if (typeof code !== 'string' || !code.trim()) {
    throw new Error('Empty sync code');
  }
  const json = decodeURIComponent(escape(atob(code.trim())));
  const payload = JSON.parse(json);
  if (!isPlainObject(payload) || payload.v !== 2 || !isPlainObject(payload.profile)) {
    throw new Error('Invalid sync code');
  }
  const cleanProfile = validateAndNormalizeProfile(payload.profile);
  const cleanBoard = payload.localBoard !== undefined ? validateAndNormalizeBoard(payload.localBoard) : null;
  let cleanUserProgress = null;
  if (payload.userProgress !== undefined && payload.userProgress !== null) {
    if (!isPlainObject(payload.userProgress)) {
      throw new Error('Invalid userProgress');
    }
    cleanUserProgress = payload.userProgress;
  }

  // Commit only after all validations pass (Q04)
  savePlayerProfile(cleanProfile);
  if (cleanBoard) {
    try { localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(cleanBoard)); } catch (_) {}
  }
  if (cleanUserProgress) {
    try { localStorage.setItem(`farm_with_nasa_user_${userKey}`, JSON.stringify(cleanUserProgress)); } catch (_) {}
  }
  return cleanProfile;
}

function getLocalLeaderboardRaw() {
  try {
    const raw = localStorage.getItem(LEADERBOARD_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch (_) {
    return [];
  }
}

export async function fetchLeaderboard(limit = 15) {
  const cfg = typeof window !== 'undefined' ? window.SIRIUS_SUPABASE_CONFIG : null;
  if (cfg && cfg.url && cfg.anonKey) {
    try {
      const res = await fetch(`${cfg.url}/rest/v1/leaderboard?select=*&order=score.desc,streak_years.desc&limit=${limit}`, {
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
        },
      });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length > 0) {
          return {
            source: 'supabase',
            entries: rows.map((r) => ({
              name: r.player_name,
              regionId: r.region_id,
              regionName: r.region_name,
              mode: r.mode || 'sandbox',
              score: Number(r.score || 0),
              streakYears: Number(r.streak_years || 1),
              date: (r.created_at || '').slice(0, 10),
            })),
          };
        }
      }
    } catch (_) {}
  }

  const combined = [...getLocalLeaderboardRaw(), ...SEED_LEADERBOARD]
    .sort((a, b) => (b.score - a.score) || (b.streakYears - a.streakYears))
    .slice(0, limit);
  return { source: 'local', entries: combined };
}

export async function submitLeaderboardEntry({ name, regionId, regionName, mode, score, streakYears = 1, lang = 'vi' }) {
  const cleanName = String(name || '').trim().slice(0, 28) || (lang === 'vi' ? 'Nông dân Vũ trụ' : 'Space Farmer');
  const entry = {
    name: cleanName,
    regionId,
    regionName,
    mode,
    score: Math.max(0, Math.min(100, Math.round(score))),
    streakYears: Math.max(1, Number(streakYears || 1)),
    date: new Date().toISOString().slice(0, 10),
    isSeed: false,
  };

  // Always save locally
  const local = getLocalLeaderboardRaw();
  local.push(entry);
  local.sort((a, b) => (b.score - a.score) || (b.streakYears - a.streakYears));
  try {
    localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(local.slice(0, 40)));
  } catch (_) {}

  const p = loadPlayerProfile();
  p.nickname = cleanName;
  savePlayerProfile(p);

  // If Supabase is configured, push to cloud too
  const cfg = typeof window !== 'undefined' ? window.SIRIUS_SUPABASE_CONFIG : null;
  if (cfg && cfg.url && cfg.anonKey) {
    try {
      const res = await fetch(`${cfg.url}/rest/v1/leaderboard`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify({
          player_name: entry.name,
          region_id: entry.regionId,
          region_name: entry.regionName,
          mode: entry.mode,
          score: entry.score,
          streak_years: entry.streakYears,
        }),
      });
      if (res.ok) {
        return { ok: true, syncedCloud: true, entry };
      }
      return { ok: true, syncedCloud: false, cloudError: `HTTP ${res.status}`, entry };
    } catch (err) {
      return { ok: true, syncedCloud: false, cloudError: err?.message || 'Network error', entry };
    }
  }

  return { ok: true, syncedCloud: false, entry };
}
