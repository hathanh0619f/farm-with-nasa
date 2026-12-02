/**
 * 5-Continent NASA Data Trap Campaign Configuration (Bản 2 — Team SIRIUS)
 *  - Unified climate-signature icons (no broken regional flag letters on Windows)
 *  - Strict sequential unlocking (Stage N unlocks after passing Stage N-1)
 *  - Distinct starting conditions, soil/water constraints & visual climate atmosphere per stage
 */

export const CAMPAIGN_STAGES = [
  {
    id: 'stage_1_asia',
    stageNum: 1,
    stationId: 'asia_mekong',
    startYear: '2018',
    scaleMode: 'smallholder',
    badgeIcon: '🌧️',
    climateTag: { vi: 'Mưa gió mùa', en: 'Monsoon Wet' },
    atmosphere: {
      accent: '#0ea5e9',
      bgTint: 'rgba(14, 165, 233, 0.14)',
      stageFilter: 'saturate(1.08) hue-rotate(-6deg)',
    },
    startOverrides: {
      initialMoisture: 78,
      initialSom: 82,
      waterBudgetM3: 450,
      coins: 420,
    },
    title: {
      vi: 'Màn 1 · ĐBSCL (Mưa gió mùa & Rửa trôi Đạm)',
      en: 'Stage 1 · Mekong Delta (Monsoon Flood & N-Leaching)',
    },
    brief: {
      vi: 'Khởi đầu ẩm 78%, mưa bão giữa vụ: Tránh bón Urea trước tuần mưa lớn GPM, xây Bờ bao và giữ Môi trường ≥ 75, Điểm ≥ 70.',
      en: 'Starts at 78% moisture with mid-season downpours: avoid Urea before heavy rain, build a Levee, keep Env ≥ 75 & Score ≥ 70.',
    },
    target: { minScore: 70, minEnv: 75 },
    checkWin(report) {
      return report.totalScore >= 70 && report.envScore >= 75;
    },
  },
  {
    id: 'stage_2_europe',
    stageNum: 2,
    stationId: 'europe_andalusia',
    startYear: '2019',
    scaleMode: 'smallholder',
    badgeIcon: '🍇',
    climateTag: { vi: 'Địa Trung Hải', en: 'Mediterranean' },
    atmosphere: {
      accent: '#8b5cf6',
      bgTint: 'rgba(139, 92, 246, 0.14)',
      stageFilter: 'brightness(1.04) saturate(1.05)',
    },
    startOverrides: {
      initialMoisture: 48,
      initialSom: 78,
      waterBudgetM3: 400,
      coins: 420,
    },
    title: {
      vi: 'Màn 2 · Bordeaux (Bẫy Đất mặt SMAP 5 cm)',
      en: 'Stage 2 · Bordeaux (SMAP 5 cm Surface Trap)',
    },
    brief: {
      vi: 'Quỹ nước 400 m³, gió làm lớp mặt SMAP 5 cm khô nhanh hơn tầng rễ: Dùng Thăm đồng (±3%) tránh tưới thừa, giữ Nước ≥ 75, Điểm ≥ 72.',
      en: '400 m³ water budget; wind dries 5 cm SMAP topsoil faster than roots. Ground-Truth (±3%) to avoid over-watering; Water ≥ 75 & Score ≥ 72.',
    },
    target: { minScore: 72, minWater: 75 },
    checkWin(report) {
      return report.totalScore >= 72 && report.waterScore >= 75;
    },
  },
  {
    id: 'stage_3_africa',
    stageNum: 3,
    stationId: 'africa_kumasi',
    startYear: '2020',
    scaleMode: 'smallholder',
    badgeIcon: '☀️',
    climateTag: { vi: 'Nắng nóng Xavan', en: 'Sahel Heatwave' },
    atmosphere: {
      accent: '#f59e0b',
      bgTint: 'rgba(245, 158, 11, 0.16)',
      stageFilter: 'sepia(0.18) saturate(1.22) brightness(1.03)',
    },
    startOverrides: {
      initialMoisture: 44,
      initialSom: 58, // Degraded Sahel soil — player must restore SOM >= 75!
      waterBudgetM3: 420,
      coins: 440,
      starterLivestockId: 'goat',
      animalsOutside: true,
    },
    title: {
      vi: 'Màn 3 · Sahel (Sóng nhiệt THI & Phục hồi đất SOM)',
      en: 'Stage 3 · Sahel (Livestock THI & Soil Carbon Recovery)',
    },
    brief: {
      vi: 'Đất bạc màu (SOM 58%) + sẵn 1 đàn dê ngoài bãi: Đưa đàn về chuồng khi THI ≥ 78 và bón Hữu cơ 0 Xu kéo SOM ≥ 75%, Điểm ≥ 72.',
      en: 'Degraded soil (58% SOM) + 1 Goat herd outside: shelter herd when THI ≥ 78 and apply 0-Coin Organic Manure to raise SOM ≥ 75% & Score ≥ 72.',
    },
    target: { minScore: 72, minSom: 75, minLivestock: 1 },
    checkWin(report) {
      return report.totalScore >= 72 && report.avgSom >= 75 && report.livestockCount >= 1;
    },
  },
  {
    id: 'stage_4_americas',
    stageNum: 4,
    stationId: 'americas_iowa',
    startYear: '2021',
    scaleMode: 'commercial',
    badgeIcon: '⛈️',
    climateTag: { vi: 'Đại điền Dông bão', en: 'Midwest Storm' },
    atmosphere: {
      accent: '#6366f1',
      bgTint: 'rgba(99, 102, 241, 0.16)',
      stageFilter: 'contrast(1.06) saturate(0.94)',
    },
    startOverrides: {
      initialMoisture: 60,
      initialSom: 72,
      waterBudgetM3: 850,
      coins: 500,
      pestPlotIdx: 2, // Hidden pest on Plot #3 under coarse MODIS 250m!
    },
    title: {
      vi: 'Màn 4 · Iowa (Đại điền 57 ha & Bẫy HLS 30 m)',
      en: 'Stage 4 · Iowa (57 ha Commercial & HLS 30 m Trap)',
    },
    brief: {
      vi: 'Đại điền 57 ha (phạt rửa trôi 1.6×) có ổ sâu ẩn ở thửa #3: Bật HLS 30 m + Thăm đồng cứu kịp thời, giữ Môi trường ≥ 75, Điểm ≥ 75.',
      en: '57 ha farm (1.6× runoff penalty) with hidden pest on Plot #3: switch to HLS 30 m + Ground-Truth early, keeping Env ≥ 75 & Score ≥ 75.',
    },
    target: { minScore: 75, minEnv: 75 },
    checkWin(report) {
      return report.totalScore >= 75 && report.envScore >= 75;
    },
  },
  {
    id: 'stage_5_oceania',
    stageNum: 5,
    stationId: 'oceania_mildura',
    startYear: '2022',
    scaleMode: 'commercial',
    badgeIcon: '🏜️',
    climateTag: { vi: 'Khô hạn & Gió WS2M', en: 'Arid Dryland' },
    atmosphere: {
      accent: '#ea580c',
      bgTint: 'rgba(234, 88, 12, 0.16)',
      stageFilter: 'sepia(0.28) saturate(1.28) contrast(1.04)',
    },
    startOverrides: {
      initialMoisture: 36,
      initialSom: 70,
      waterBudgetM3: 650, // Restricted drought water budget!
      coins: 520,
    },
    title: {
      vi: 'Màn 5 · Mildura (Siêu hạn hán & Gió khô WS2M)',
      en: 'Stage 5 · Mildura (Severe Drought & Dry Winds)',
    },
    brief: {
      vi: 'Quỹ nước hạn hẹp 650 m³, ẩm đầu vụ 36% + gió khô WS2M mạnh: Xây Phủ rơm sớm giảm bốc hơi, giữ Điểm Nước ≥ 70 & Tổng điểm ≥ 78.',
      en: 'Tight 650 m³ water budget, 36% soil moisture & strong WS2M winds: build Mulch early to curb evaporation; Water ≥ 70 & Score ≥ 78.',
    },
    target: { minScore: 78, minWater: 70 },
    checkWin(report) {
      return report.totalScore >= 78 && report.waterScore >= 70;
    },
  },
];

export function getCampaignStageById(stageId) {
  return CAMPAIGN_STAGES.find((s) => s.id === stageId) || null;
}

export function isCampaignStageUnlocked(stageNum, completedIds = []) {
  if (stageNum <= 1) return true;
  const prev = CAMPAIGN_STAGES.find((s) => s.stageNum === stageNum - 1);
  return Boolean(prev && Array.isArray(completedIds) && completedIds.includes(prev.id));
}
