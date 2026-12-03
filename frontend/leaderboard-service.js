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

export function recordSeasonOutcome({ stationId, score, mode, rotationStreak = 1, campaignStageId = null, campaignPassed = false, badgeNames = [] }) {
  const p = loadPlayerProfile();
  p.totalSeasonsPlayed = (p.totalSeasonsPlayed || 0) + 1;
  p.bestScoreByStation[stationId] = Math.max(p.bestScoreByStation[stationId] || 0, score);
  if (mode === 'dynasty') {
    p.maxRotationStreak = Math.max(p.maxRotationStreak || 0, rotationStreak);
  }
  if (campaignStageId && campaignPassed && !p.completedCampaignStages.includes(campaignStageId)) {
    p.completedCampaignStages.push(campaignStageId);
  }
  const badgeSet = new Set(p.badgesEarned || []);
  badgeNames.forEach((b) => badgeSet.add(b));
  p.badgesEarned = [...badgeSet];
  return savePlayerProfile(p);
}

export function exportProfileSyncCode() {
  const payload = {
    v: 2,
    profile: loadPlayerProfile(),
    localBoard: getLocalLeaderboardRaw(),
  };
  const json = JSON.stringify(payload);
  return btoa(unescape(encodeURIComponent(json)));
}

export function importProfileSyncCode(code) {
  const json = decodeURIComponent(escape(atob(code.trim())));
  const payload = JSON.parse(json);
  if (!payload || payload.v !== 2 || !payload.profile) {
    throw new Error('Invalid sync code');
  }
  savePlayerProfile(payload.profile);
  if (Array.isArray(payload.localBoard)) {
    try { localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(payload.localBoard.slice(0, 50))); } catch (_) {}
  }
  return payload.profile;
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
      await fetch(`${cfg.url}/rest/v1/leaderboard`, {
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
      return { ok: true, syncedCloud: true, entry };
    } catch (_) {}
  }

  return { ok: true, syncedCloud: false, entry };
}
