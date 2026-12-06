/**
 * Interactive 5-Step NASA Farming Tutorial Engine (Bản 2 — Team SIRIUS)
 * Upgraded from Nam Anh's TutorialEngine:
 *  - Full bilingual VI / EN support
 *  - Unified THI calculation aligned with sim-core.js (Thom 1959 / NRC formula)
 *  - Interactive wrong-action feedback explaining the NASA science behind each trap
 */

import { computeTHI } from './sim-core.js';

export class TutorialEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.currentStep = 1;
    this.totalSteps = 5;
    this.completed = false;
    this.resources = {
      coins: 420,
      waterBudgetM3: 450,
      livestockCount: 2,
      satelliteScanned: false,
      resolutionMode: 'MODIS_250m',
      groundTruthed: false,
      animalsSheltered: false,
    };

    const step4Thi = computeTHI(31.2, 68); // ~81.7 (>= 78 threshold!)

    this.steps = [
      {
        step: 1,
        title: {
          vi: 'Bước 1/5: Thưởng Thám tử Vệ tinh (+10 Xu) & Soi HLS 30 m',
          en: 'Step 1/5: Satellite Detective (+10 Coins) & Switch to HLS 30 m',
        },
        nasaPanel: {
          vi: [
            '🛰️ Ảnh hiện tại: MODIS 250 m (gộp mờ cả 9 thửa thành 1 màu xanh đều)',
            '⚠️ Trạng thái: Chưa soi lớp dữ liệu vệ tinh nào tuần này',
          ],
          en: [
            '🛰️ Current feed: MODIS 250 m (blurs all 9 plots into one uniform green pixel)',
            '⚠️ Status: No satellite layer inspected this week yet',
          ],
        },
        prompt: {
          vi: 'MODIS 250 m quá thô để thấy sâu bệnh ở từng thửa nhỏ 0.2 ha. Hãy chuyển ống kính sang "HLS 30 m" để soi rõ 9 thửa và nhận +10 Xu Thám tử Vệ tinh!',
          en: 'MODIS 250 m is too coarse to spot stress on individual 0.2 ha plots. Switch the lens to "HLS 30 m" to inspect all 9 plots and earn +10 Satellite Detective Coins!',
        },
        choices: [
          { id: 'KEEP_MODIS', label: { vi: 'Giữ MODIS 250 m & Qua tuần', en: 'Keep MODIS 250 m & Skip' } },
          { id: 'SOI_HLS_30M', label: { vi: '🛰️ Bật ống kính HLS 30 m', en: '🛰️ Switch to HLS 30 m' } },
        ],
        expected: 'SOI_HLS_30M',
        wrongHint: {
          vi: 'Giữ MODIS 250 m sẽ bỏ sót ổ sâu bệnh cục bộ ẩn bên dưới pixel thô! Hãy chọn "Bật ống kính HLS 30 m".',
          en: 'Keeping MODIS 250 m hides localized plot stress inside one blurry pixel! Click "Switch to HLS 30 m".',
        },
        successMsg: {
          vi: 'Chính xác! Bạn đã bật HLS 30 m, phát hiện thửa #3 ngả vàng và nhận +10 Xu Thám tử Vệ tinh.',
          en: 'Spot on! HLS 30 m revealed Plot #3 turning yellow and awarded +10 Satellite Detective Coins.',
        },
      },
      {
        step: 2,
        title: {
          vi: 'Bước 2/5: Thăm đồng thực địa (±3%) & Giới hạn SMAP 5 cm',
          en: 'Step 2/5: Ground-Truthing (±3%) & SMAP 5 cm Depth Limit',
        },
        nasaPanel: {
          vi: [
            '🛰️ HLS 30 m: Phát hiện thửa #3 có dấu hiệu vàng lá/sâu bệnh cục bộ',
            '💧 SMAP L3 (5 cm): Báo lớp mặt 18% (khô do nắng gió, chưa rõ tầng rễ)',
          ],
          en: [
            '🛰️ HLS 30 m: Plot #3 shows localized yellowing / pest stress',
            '💧 SMAP L3 (5 cm): Topsoil reads 18% (wind-dried surface, root zone uncertain)',
          ],
        },
        prompt: {
          vi: 'Vệ tinh chỉ nhìn từ quỹ đạo và SMAP chỉ đo 5 cm lớp mặt. Nếu bỏ qua ổ bệnh ở thửa #3, năng suất sẽ giảm -12%/tuần. Bạn nên làm gì?',
          en: 'Satellites observe from orbit and SMAP only senses 5 cm topsoil. Ignoring Plot #3 costs -12% yield/week. What should you do?',
        },
        choices: [
          { id: 'SPRAY_BLIND', label: { vi: 'Rải Urea đại trà cả 9 thửa', en: 'Broadcast Urea across all 9 plots' } },
          { id: 'THAM_DONG', label: { vi: '🥾 Bấm Thăm đồng (±3%)', en: '🥾 Run Ground-Truthing (±3%)' } },
        ],
        expected: 'THAM_DONG',
        wrongHint: {
          vi: 'Rải Urea đại trà không chữa được sâu bệnh mà còn tốn tiền và dễ rửa trôi gây ô nhiễm! Hãy bấm "Thăm đồng (±3%)".',
          en: 'Broadcasting Urea wastes money, causes runoff, and will not cure pests! Choose "Run Ground-Truthing (±3%)".',
        },
        successMsg: {
          vi: 'Tuyệt vời! Thăm đồng (±3%) vừa xác nhận độ ẩm tầng rễ thực tế, vừa khoanh vùng xử lý dứt điểm sâu bệnh ở thửa #3.',
          en: 'Great job! Ground-Truthing (±3%) calibrated true root-zone moisture and stopped the pest outbreak on Plot #3.',
        },
      },
      {
        step: 3,
        title: {
          vi: 'Bước 3/5: Cân bằng Nước (ETc* vs Dự báo mưa 7 ngày)',
          en: 'Step 3/5: Water Balance (Crop ETc* vs 7-Day Rain Forecast)',
        },
        nasaPanel: {
          vi: [
            '🌿 Nhu cầu nước của cây (ETc*): 22 mm/tuần',
            '🌧️ Dự báo mưa GPM 7 ngày*: 25 mm (±15%) · Quỹ nước còn: 450 m³ (hữu hạn)',
          ],
          en: [
            '🌿 Crop water demand (ETc*): 22 mm/week',
            '🌧️ 7-day GPM rain forecast*: 25 mm (±15%) · Water budget: 450 m³ (finite)',
          ],
        },
        prompt: {
          vi: 'Mưa dự báo (25 mm) đã đủ đáp ứng nhu cầu cây (22 mm). Bạn chọn mức tưới nào cho cả 9 thửa để tiết kiệm Quỹ nước và tránh úng rễ?',
          en: 'Forecast rainfall (25 mm) already covers crop ETc* (22 mm). Which irrigation level protects your finite water budget and avoids root waterlogging?',
        },
        choices: [
          { id: 'TUOI_0MM', label: { vi: '💧 Tưới 0 mm (Tận dụng mưa)', en: '💧 Irrigate 0 mm (Use Rain)' } },
          { id: 'TUOI_20MM', label: { vi: 'Tưới 20 mm', en: 'Irrigate 20 mm' } },
          { id: 'TUOI_40MM', label: { vi: 'Tưới 40 mm', en: 'Irrigate 40 mm' } },
        ],
        expected: 'TUOI_0MM',
        wrongHint: {
          vi: 'Mưa dự báo 25 mm đã vượt ETc* (22 mm)! Tưới thêm sẽ trừ lãng phí Quỹ nước 450 m³ và làm úng rễ (-8% năng suất). Hãy chọn "Tưới 0 mm".',
          en: 'Forecast rain (25 mm) already exceeds ETc* (22 mm)! Extra irrigation wastes your finite 450 m³ budget and waterlogs roots. Choose "Irrigate 0 mm".',
        },
        successMsg: {
          vi: 'Chuẩn xác! Bạn giữ trọn vẹn 450 m³ Quỹ nước cho những tuần khô hạn thực sự phía trước.',
          en: 'Excellent! You preserved all 450 m³ of your water budget for real dry spells ahead.',
        },
      },
      {
        step: 4,
        title: {
          vi: 'Bước 4/5: Chăn nuôi Tuần hoàn (THI ≥ 78) & Phân Hữu cơ 0 Xu',
          en: 'Step 4/5: Circular Livestock (THI ≥ 78) & 0-Coin Organic Manure',
        },
        nasaPanel: {
          vi: [
            `🌡️ Chỉ số Nhiệt-Ẩm (THI): ${step4Thi} (Vượt ngưỡng nguy hiểm ≥ 78!)`,
            '🐄 Đàn vật nuôi: 2/6 đàn đang ở ngoài Bãi cỏ · Phân Hữu cơ: 0 Xu khi có đàn',
          ],
          en: [
            `🌡️ Temperature-Humidity Index (THI): ${step4Thi} (Exceeds danger threshold ≥ 78!)`,
            '🐄 Livestock: 2/6 herds grazing outside · Organic Manure: 0 Coins with livestock',
          ],
        },
        prompt: {
          vi: 'Nuôi gia súc giúp bạn bón Phân Hữu cơ miễn phí 0 Xu nuôi mùn đất SOM. Nhưng tuần này THI vượt 78 — bạn nên cho đàn ở đâu?',
          en: 'Livestock unlocks free 0-Coin Organic Manure to build Soil Organic Matter (SOM). With THI above 78 this week, where should the herd stay?',
        },
        choices: [
          { id: 'BAI_CO', label: { vi: 'Tiếp tục thả ngoài Bãi cỏ', en: 'Keep grazing on Meadow' } },
          { id: 'VE_CHUONG', label: { vi: '🏠 Đưa đàn Về chuồng có mái', en: '🏠 Shelter Herd in Roofed Barn' } },
        ],
        expected: 'VE_CHUONG',
        wrongHint: {
          vi: `Cảnh báo THI = ${step4Thi} (≥ 78)! Để đàn ngoài nắng nóng sẽ gây sốc nhiệt, giảm sức khỏe và thu nhập. Hãy bấm "Đưa đàn Về chuồng có mái".`,
          en: `Heat stress alert (THI = ${step4Thi} ≥ 78)! Leaving livestock outside causes heat stress and income loss. Click "Shelter Herd in Roofed Barn".`,
        },
        successMsg: {
          vi: 'Tuyệt vời! Đàn vật nuôi trú mát an toàn trong chuồng và tiếp tục cung cấp Phân Hữu cơ 0 Xu cho ruộng.',
          en: 'Well done! The herd is safe inside the roofed barn and keeps supplying free 0-Coin Organic Manure.',
        },
      },
      {
        step: 5,
        title: {
          vi: 'Bước 5/5: 4 Trụ cột, Chiến dịch 5 Châu lục & Luân canh Đa niên',
          en: 'Step 5/5: 4 Pillars, 5-Continent Campaign & Multi-Season Rotation',
        },
        nasaPanel: {
          vi: [
            '📊 4 Trụ cột: 35% Năng suất + 20% Tiết kiệm nước + 20% Môi trường + 25% Ứng dụng NASA',
            '🌍 4 Chế độ: Chơi thử · Chiến dịch 5 Châu lục · Tự do Toàn cầu · Luân canh 2016–2025 (giữ mùn đất SOM)',
          ],
          en: [
            '📊 4 Pillars: 35% Yield + 20% Water + 20% Clean Env + 25% NASA Skill',
            '🌍 4 Modes: Quick Demo · 5-Continent Campaign · Free World · Multi-Season 2016–2025 Rotation (persistent SOM)',
          ],
        },
        prompt: {
          vi: 'Cuối mỗi vụ, chiến thuật của bạn sẽ được đối chứng với Nông dân truyền thống và Stress-Test qua 10 năm NASA độc lập (2006–2015). Sẵn sàng xuất phát chưa?',
          en: 'Each season benchmarks your strategy against blind farming and runs an independent 10-year NASA Stress-Test (2006–2015). Ready to launch?',
        },
        choices: [
          { id: 'HOAN_THANH', label: { vi: '🚀 Hoàn thành & Bắt đầu Canh tác!', en: '🚀 Complete & Start Farming!' } },
        ],
        expected: 'HOAN_THANH',
        wrongHint: {
          vi: 'Bấm "Hoàn thành & Bắt đầu Canh tác!" để nhận Huy hiệu Tập sự.',
          en: 'Click "Complete & Start Farming!" to earn your Cadet badge.',
        },
        successMsg: {
          vi: 'Chúc mừng! Bạn đã tốt nghiệp Khóa Huấn luyện Nông dân Vũ trụ.',
          en: 'Congratulations! You graduated from Space Farmer Training.',
        },
      },
    ];
  }

  getCurrentState() {
    if (this.completed) {
      return {
        completed: true,
        currentStep: this.totalSteps,
        totalSteps: this.totalSteps,
        resources: { ...this.resources },
      };
    }
    return {
      completed: false,
      currentStep: this.currentStep,
      totalSteps: this.totalSteps,
      resources: { ...this.resources },
      data: this.steps[this.currentStep - 1],
    };
  }

  submitAction(actionId) {
    if (this.completed) {
      return { ok: true, completed: true, state: this.getCurrentState() };
    }
    const stepObj = this.steps[this.currentStep - 1];
    if (actionId !== stepObj.expected) {
      return {
        ok: false,
        completed: false,
        feedback: stepObj.wrongHint,
        state: this.getCurrentState(),
      };
    }

    if (this.currentStep === 1) {
      this.resources.resolutionMode = 'HLS_30m';
      this.resources.satelliteScanned = true;
      this.resources.coins += 10;
    } else if (this.currentStep === 2) {
      this.resources.groundTruthed = true;
    } else if (this.currentStep === 4) {
      this.resources.animalsSheltered = true;
    }

    const feedback = stepObj.successMsg;
    if (this.currentStep < this.totalSteps) {
      this.currentStep += 1;
      return { ok: true, completed: false, feedback, state: this.getCurrentState() };
    }

    this.completed = true;
    return { ok: true, completed: true, feedback, state: this.getCurrentState() };
  }
}
