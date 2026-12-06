# FARM WITH NASA — NHÓM SIRIUS

**TÀI LIỆU THIẾT KẾ & ĐẶC TẢ HỆ THỐNG WEB GAME GIÁO DỤC 3D (PHIÊN BẢN CHÍNH THỨC)**

*Nhóm thực hiện:* Nhóm SIRIUS · Thử thách NASA Space Apps Challenge: **NASA Farm Navigators** · Trường Đại học Công nghệ - ĐHQGHN (VNU-UET) & Viện Công nghệ Hàng không Vũ trụ (SAE)

---

**Tóm tắt nhanh cho Ban Giám khảo & Người đọc (Đọc 30 giây là hiểu toàn bộ game)**

**SIRIUS — Farm with NASA** là web game mô phỏng nông nghiệp bền vững 3D chạy trực tiếp trên trình duyệt (không cần cài đặt, không cần đăng nhập), sử dụng 20 năm dữ liệu vệ tinh thật của **NASA POWER (2006–2025)** và lớp bản đồ **NASA GIBS WMTS**. Người chơi chọn bất kỳ vùng đất liền nào trên bản đồ vệ tinh thực tế (lọc chuẩn theo đa giác lục địa, gọi trực tiếp NASA POWER Daily cho tọa độ tự do), chọn năm (2016–2024) và chọn **Quy mô Canh tác** (**Nông hộ nhỏ 1.8 ha** vs. **Trang trại lớn 57 ha** với 2 bối cảnh 3D riêng biệt), gieo 1 giống cây cho 9 thửa, quản lý vật nuôi (chỉ xuất hiện ngoài bãi khi đã mua và cho thả, ấn Về chuồng sẽ trú kín trong chuồng có mái), đọc Trạm Vệ tinh NASA cố định bên phải mỗi tuần (nhu cầu nước ETc* mô hình vs dự báo mưa 7d* ±15%, ẩm đất SMAP 5 cm, tự khám phá MODIS 250 m vs HLS 30 m không lộ đáp án, nhiệt THI), nhận chấm điểm 4 trụ cột (0–100), **Đối chứng trực tiếp với Canh tác mù cùng mùa vụ**, trả lời **Câu hỏi Phản tư NASA**, xuất **PDF minh chứng** và kiểm chứng chính chiến thuật của mình qua **10 năm dữ liệu NASA độc lập (2006–2015)** dùng bức xạ mặt trời thật (`ALLSKY_SFC_SW_DWN`).

---

## 1. Tổng quan Dự án, Thương hiệu SIRIUS & Cấu trúc Web

Dự án được xây dựng hướng tới học sinh, sinh viên, người phổ thông và nông hộ nhỏ với giao diện hoạt hình 3D tươi sáng, thân thiện, hỗ trợ đa ngôn ngữ (Tiếng Việt / Tiếng Anh và danh sách ngôn ngữ quốc tế), chế độ Ngày/Đêm đồng bộ kính mờ và hệ thống âm thanh Web Audio 2 chế độ.

- **Thông điệp cốt lõi:** “Vệ tinh không tự trồng lúa — chính người nông dân biết đọc đúng cả điểm mạnh lẫn giới hạn của dữ liệu vệ tinh NASA (độ phân giải 30 m vs 250 m, độ sâu SMAP 5 cm, sai số dự báo) và kết hợp Thăm đồng thực tế mới tạo nên mùa vụ bền vững.”
- **Không rào cản truy cập:** Đã bỏ hoàn toàn cổng đăng nhập tài khoản. Người chơi mở web là vào ngay; có thêm màn chờ tải mượt (`#boot-loader`) chống nháy khung trống và đóng gói cục bộ Three.js + Leaflet trong `frontend/vendor/` giúp chạy tức thì trên mọi trình duyệt.

| Trang Web | Đường dẫn | Vai trò & Tính năng chính |
| --- | --- | --- |
| Trang Mở đầu | `index.html` | Màn hình chào mừng SIRIUS, bầu trời Ngày/Đêm chuyển động, nút Vào Game và Chơi thử nhanh (`?demo=1`). |
| Trang Chủ | `home.html` | Quả cầu Trái Đất & Vệ tinh 3D tương tác, hướng dẫn 4 bước kèm ảnh chụp thực tế, giải thích cơ chế chấm điểm 4 trụ cột, đội ngũ 8 thành viên (VNU-UET & SAE) và tài liệu NASA. |
| Màn Chơi 3D | `game.html` | Bản đồ vệ tinh thực tế Esri World Imagery (5 vùng khí hậu), Nông trại 3D 9 thửa (57 ha), buồng lái 3 cột vừa khít 1 màn hình, Trợ lý Nông dân AI và Báo cáo + Stress-Test 10 năm. |
| Kho Dữ liệu NASA | `data.html` | Danh mục chi tiết toàn bộ bộ dữ liệu quan sát Trái Đất của NASA (POWER, GIBS, GPM, SMAP, MOD16 ET, NASADEM) và giới hạn mô hình minh bạch. |

## 2. Bản đồ Thế giới Vệ tinh Thực tế & 5 Nhóm Khí hậu Toàn cầu

Ở màn hình chọn vị trí (`#screen-setup`), người chơi khám phá bản đồ thế giới thực tế bằng ảnh vệ tinh độ phân giải cao **Esri World Imagery** kết hợp lớp nhãn địa danh **World Boundaries & Places** (kèm nút chuyển nhanh sang Bản đồ đường OpenStreetMap và lớp đa giác dự phòng khi ngoại tuyến).

- **Nhìn rõ 5 vùng khí hậu ngay từ toàn cầu (zoom 2–7):** Các vùng đất liền được tô màu bán trong suốt theo đúng 5 nhóm khí hậu kèm ký hiệu `[G1]`–`[G5]` và tooltip hỗ trợ người mù màu, tự động loại trừ biển/đại dương. Khi phóng to sâu (zoom 8–18), lớp màu tự ẩn để người chơi nhìn rõ mái nhà, đường sá và thửa ruộng ngoài đời thật.
- **Hộ chiếu Khí hậu, 4 Chế độ chơi & 10 Trạm toàn cầu:** Khi bấm vào bất kỳ tọa độ đất liền nào, dùng GPS của tôi hoặc chọn 1 trong **10 trạm mẫu** lọc theo 5 nhóm khí hậu (ĐBSCL Cà Mau, Tây Nguyên Đắk Lắk, ĐBSH Hà Nội, Tamale Sahel Ghana, Mildura Úc, Bordeaux Pháp, Iowa Hoa Kỳ, Cerrado Brazil, Châu thổ sông Nile Ai Cập, Hokkaido Nhật Bản), hệ thống hiển thị dải nhiệt độ, biểu đồ mưa 12 tháng (T1–T12), độ cao/độ dốc DEM, rủi ro thiên tai chính, Bản sao Khí hậu (Climate Twin), chọn **4 Chế độ chơi** (*Chơi thử · Chiến dịch 5 Châu lục · Tự do · Luân canh 2016–2025*), chọn **Quy mô Nông hộ nhỏ (1.8 ha · 420 Xu · 450 m³) vs Trang trại lớn (57 ha · 500 Xu · 900 m³)** và gợi ý giống cây phù hợp.

| Nhóm Khí hậu | Màu bản đồ | Điều kiện phân loại (NASA POWER) | Trạm mẫu đại diện & Rủi ro chính |
| --- | --- | --- | --- |
| Nhóm 1 · Nhiệt đới ẩm | Xanh lá (`#22c55e`) | `T_min >= 18°C` và `Mưa năm >= 1.500 mm` | ĐBSCL (Cà Mau), Việt Nam — Mưa lớn gió mùa, ngập úng, rửa trôi đạm |
| Nhóm 2 · Xavan & Nóng bán khô | Vàng hổ phách (`#f59e0b`) | `T_min >= 18°C` và `150 <= Mưa < 1.500 mm` | Tamale / Vành đai Sahel, Ghana — Nắng nóng, sốc nhiệt vật nuôi (THI) |
| Nhóm 3 · Khô hạn ôn hòa | Cam (`#fb923c`) | `T_min < 18°C` và `150 <= Mưa < 500 mm` | Mildura, Lưu vực Murray-Darling, Úc (~290 mm) — Hạn hán kéo dài |
| Nhóm 4 · Ôn đới & Địa Trung Hải | Xanh trời (`#38bdf8`) | `0°C <= T_min < 18°C` và `Mưa >= 500 mm` | Bordeaux / Aquitaine, Pháp — Hạn ngầm & biến động nhiệt độ |
| Nhóm 5 · Lục địa lạnh & Núi cao | Tím lam (`#818cf8`) | `T_min < 0°C (T_max >= 10°C)` và `Mưa >= 500 mm` | Iowa, Trung Tây Hoa Kỳ — Độc canh công nghiệp & dông lốc |

## 3. Vòng lặp Chơi game 3 Cột (Vừa khít 1 Màn hình Desktop)

Toàn bộ màn hình chơi chính (`#screen-farm`) được thiết kế gọn trong đúng 1 khung hình desktop (`height: calc(100vh - 82px)`, không phải cuộn trang, không bị che nút đáy) gồm Thanh trạng thái HUD trên cùng, Buồng lái 3 cột ở giữa và Thanh tiến trình thu hoạch + Lịch mùa vụ ở đáy.

### 3.1 Khởi đầu với 9 Thửa ruộng trống (57 ha) & Chọn 1 Giống cây đồng bộ

- **Khởi điểm minh bạch:** Người chơi vào nông trại với 500 Xu, Quỹ nước cố định 900 m³ cả mùa và 9 thửa ruộng đang trống. Lúc chưa gieo giống, thanh tiến độ thu hoạch phía dưới được ẩn hoàn toàn.
- **Chọn 1 giống gieo cả 9 thửa:** Bấm nút “Chọn giống cây gieo cả 9 thửa” ở cột trái (hoặc bấm trực tiếp vào bất kỳ thửa ruộng trống nào) để chọn 1 trong 16 loài cây toàn cầu (lúa OM5451 8 tuần, đậu tương 7 tuần, ngô 8 tuần, cà phê, ca cao, nho, ô-liu, thanh long...). Giống cây được gieo đồng loạt lên cả 9 thửa và ấn định số tuần cố định của mùa vụ; thanh tiến trình thu hoạch lập tức hiện ra.
- **Cảnh báo bỏ ruộng trống:** Nếu chưa gieo giống mà bấm “Kết thúc tuần”, game hiện cảnh báo đỏ ngay phía trên nút. Nếu người chơi vẫn cố bỏ trống qua đủ 7 tuần, hệ thống tự kết thúc vụ và chấm 0 / 100 điểm, 0,0 t/ha và 0/10 năm có lãi.

### 3.2 Cột Trái: 4 Mục Hành động Đồng bộ cả 9 Thửa

1. **Tưới cả 9 thửa (0 / 20 / 40 mm):** Trừ trực tiếp từ Quỹ nước cố định 900 m³ (không có bình bơm nước vô hạn). Hiển thị trực tiếp nhu cầu nước của cây (MOD16 ETc mm/tuần) bên cạnh dự báo mưa GPM để người chơi tính cân bằng nước.
2. **Bón phân cả 9 thửa (Giữ / Hữu cơ / Urea):** Phân Hữu cơ nuôi đất (tăng SOM, 0 rửa trôi đạm; miễn phí 0 Xu nếu đã nuôi vật nuôi, 15 Xu nếu chưa). Urea (35 Xu) giúp tăng sinh trưởng nhanh nhưng bị rửa trôi gây ô nhiễm nếu bón trước tuần mưa lớn.
3. **Gia súc & Chuồng (tối đa 6 đàn) + Chỉ số THI:** Mua vật nuôi (vịt chạy đồng, bò sữa, dê, cừu, trâu...), chuyển trạng thái Bãi cỏ (+25% thu nhập lúc trời mát) hoặc Về chuồng (bảo vệ đàn khi THI >= 78 hoặc mưa bão), và nâng cấp Làm mát chuồng (120 Xu).
4. **Công trình toàn nông trại & Thăm đồng (±3%):** Xây Phủ rơm (80 Xu, giảm 22% bốc hơi) và Bờ bao (140 Xu, chống ngập úng khi mưa >= 65 mm) áp dụng đồng bộ cả 9 thửa, cùng nút 1 chạm Thăm đồng & Cứu ô sâu/khô (±3%).

### 3.3 Cột Giữa: Nông trại 3D Stylized, Công trình Hiện thật & Trồng hoa Bãi cỏ

- **Đồ họa 3D tươi sáng thân thiện trẻ em:** Thiết kế theo phong cách hoạt hình ấm áp (thảm cỏ xanh nắng, nhà mái cam, chuồng đỏ cửa trắng chữ X mái xanh dương, hàng rào gỗ, hoa cúc, đá cuội, cây tán tròn 3 khối, dãy núi đồi bo tròn mềm mại biến đổi theo 5 địa hình: Đồng bằng ven biển, Rừng, Thảo nguyên, Sa mạc, Núi cao).
- **Mô hình 3D Công trình xuất hiện trực tiếp:** Xây Phủ rơm -> hiện các dải rơm vàng trên cả 9 thửa; xây Bờ bao -> hiện tường đê đá viền cỏ bao quanh khu ruộng; mua Làm mát -> hiện quạt thông gió bạc xoay trên nóc chuồng đỏ.
- **Trồng hoa trang trí ngoài bãi cỏ:** Bấm vào vùng cỏ trống ngoài khu ruộng sẽ mở bảng nhỏ chọn trồng cụm hoa 3D (Cúc vạn thọ, Hướng dương, Hoa bản địa) mọc ngay tại vị trí bấm. Bấm vào nhà nông trại chỉ hiện tên nhà, không mở bảng trồng hoa.
- **Tối ưu chống lag & Trợ lý AI:** Tự động tạm dừng WebGL khi ẩn màn chơi hoặc sang tab khác, giới hạn `pixelRatio <= 1.5` và giải phóng sạch VRAM GPU (`_disposeGroup`) mỗi lần vẽ lại. Góc phải có Trợ lý Nông dân AI tích hợp Từ điển cây/vật nuôi & Chatbot hỏi-đáp theo thời tiết thật.

### 3.4 Cột Phải: Trạm Vệ tinh NASA Cố định, Thám tử Vệ tinh & Đánh giá Tuần trước

- **Huy hiệu Thám tử Vệ tinh (+10 Xu):** Khi người chơi chủ động bấm soi ít nhất 1 lớp ảnh vệ tinh (NDVI, SMAP 5 cm, GPM Mưa, Nhiệt THI hoặc HLS 30 m) trước khi kết thúc tuần, huy hiệu bật xanh và thưởng +10 Xu nghiên cứu + điểm Ứng dụng NASA.
- **Thẻ Đánh giá Tuần vừa qua:** Xuất hiện ngay đầu cột phải sau mỗi tuần, liệt kê cụ thể việc làm tốt (✅) và sai sót/cảnh báo thật (⚠️) từ quyết định tuần trước.
- **So sánh Độ phân giải không gian (HLS 30 m vs MODIS 250 m):** MODIS 250 m làm nhòe cả 9 thửa thành một màu xanh trung bình; chuyển sang HLS 30 m + NDVI lập tức làm lộ rõ từng thửa bị sâu/khô vàng lá để bấm Thăm đồng cứu kịp thời.

## 4. Dữ liệu NASA Thật (2006–2025) & Mô hình Khoa học

| Nguồn Dữ liệu / Mô hình | Phân loại | Vai trò & Hậu quả Gameplay thực tế |
| --- | --- | --- |
| NASA POWER (2006–2025) | Dữ liệu thật (7.305 ngày × 10 trạm, tách shard on-demand `data/stations/*.json`) | `T2M`, `T2M_MAX`, `T2M_MIN`, `PRECTOTCORR`, `RH2M`, `GWETTOP`, `GWETROOT`, `WS2M`, `ALLSKY_SFC_SW_DWN`. Tách biệt hoàn toàn 2016–2025 (chơi) và 2006–2015 (Stress-Test độc lập). |
| GPM IMERG & MOD16 ETc | Quan trắc mưa & Cân bằng nước | Dự báo mưa 7 ngày (±15% nhiễu) so với nhu cầu cây ETc. Tưới thừa khi mưa > ETc gây ngộp rễ (-8% năng suất); bỏ mặc tuần khô (< 22 mm) gây héo (-14%); mưa >= 65 mm chưa có Bờ bao gây úng (-8%). |
| HLS 30 m vs MODIS 250 m | Độ phân giải không gian | Phát hiện ô sâu/khô cục bộ bị MODIS 250 m làm nhòe. Bỏ qua cảnh báo HLS 30 m khiến sâu bệnh lây lan sang ô bên cạnh (-12% năng suất/tuần). |
| SMAP L3 (5 cm) & Thăm đồng | Giới hạn độ sâu cảm biến | SMAP chỉ đo 5 cm lớp mặt nên có thể lệch ẩm tầng rễ. Bấm Thăm đồng hiệu chỉnh sai số về ±3% và mở thông số độ dốc NASADEM. |
| NOAA / Thom THI (72–89) | Công thức chuẩn sinh khí hậu | `THI = (1.8×T + 32) - (0.55 - 0.0055×RH)×(1.8×T - 26)`. Khi THI >= 78 cần đưa đàn về chuồng hoặc bật Làm mát để bảo toàn sức khỏe và thu nhập. |
| FAO EcoCrop & GDD | Mô phỏng nông học | Tính tích ôn GDD hàng ngày, độ phù hợp khí hậu (%) cho 16 loài cây và cân bằng Chất hữu cơ đất (SOM). Không bón phân nhiều tuần làm đất bạc màu (-4 SOM, -7% năng suất). |

## 5. Chấm điểm Công bằng 4 Trụ cột, 5 Huy hiệu & Kiểm chứng 10 Năm

**Công thức Điểm Bền vững 4 Trụ cột (0 – 100 điểm) — Chống “ngồi im ăn điểm”:**

`Điểm Bền vững = 35% Năng suất thực tế + 20% Tiết kiệm nước + 20% Môi trường sạch (đạm) + 25% Ứng dụng dữ liệu NASA`

- **Bỏ ruộng trống suốt 7 tuần:** 0 / 100 điểm & 0/10 năm có lãi.
- **Có gieo cây nhưng chỉ bấm qua tuần không chăm sóc (0 hành động NASA):** bị giới hạn tối đa `<= 24 / 100` điểm (Danh hiệu: *Bỏ mặc ruộng — Chưa dùng dữ liệu NASA*), không có lời khen ảo và thua lỗ 0/10 năm.
- **Đọc đúng vệ tinh NASA, cân bằng nước, bón hữu cơ, xây công trình & thăm đồng:** đạt 80–100 / 100 điểm (*Bậc thầy Nông sinh thái NASA*) và sống sót 8–10/10 năm lãi xanh!
- **Biểu đồ NDVI đối chiếu thực tế:** Vẽ đường xanh NDVI trung bình của cả 9 thửa bạn trồng qua từng tuần đối chiếu với đường tham chiếu vệ tinh vùng của trạm khí hậu.
- **5 Huy hiệu Mùa vụ & 6 Thành tựu Hồ sơ:** 5 Huy hiệu báo cáo (*Thám tử Vệ tinh · Chuyên gia HLS 30 m · Vua Cân bằng Nước · Nông sinh thái Xanh · Kiến trúc sư Khí hậu*) cùng 6 Thành tựu tương tác & Bảng xếp hạng (kèm Mã đồng bộ Sync Code).
- **Kiểm chứng thực nghiệm 10 trạm:** Kết quả chạy tự động 4 chiến lược trên cả 10 trạm toàn cầu (`python farm-nav/scripts/validate_scoring.py`) được công bố minh bạch trong [docs/VALIDATION.md](VALIDATION.md).
- **Bản sao Khí hậu NASA (Climate Twin):** Tự động tính độ tương đồng cosine đường cong nhiệt–ẩm để tìm vùng khí hậu gần giống nhất ở châu lục khác và rủi ro chung.
- **Kiểm chứng Chiến thuật Thật trên 10 Năm độc lập (2006–2015):** Hệ thống lấy ĐÚNG giống cây bạn chọn, công trình đã xây và lịch tưới/bón phân/thăm đồng từng tuần của bạn để chạy thử qua 10 năm thời tiết NASA POWER độc lập (sau trừ chi phí vận hành thực tế 57 ha).

## 6. Hệ thống Âm thanh Web Audio 2 Chế độ & Kiểm thử Chất lượng (QA)

- **Âm thanh đồng bộ toàn trang (`ui-shell.js`):** Nút điều khiển âm thanh đặt ngay bên phải nút Ngày/Đêm trên tất cả các trang. Nhạc nền không gian êm dịu (ambient) phát mặc định ở Trang mở đầu, Trang chủ, Dữ liệu, Chọn vị trí và Báo cáo; ngay khi vào Nông trại 3D (`#screen-farm`), nhạc tự chuyển sang giai điệu nông trại cozy vui tươi kèm hiệu ứng SFX khi soi radar vệ tinh, tưới nước, trồng cây/hoa và thu hoạch.
- **Kiểm thử tự động Python ↔ JavaScript (`qa/verify_repo.py`):** Đạt 8/8 bài kiểm thử đơn vị và đối chiếu chính xác tuyệt đối giữa engine Python (`farm-nav/farmnav/engine.py`) và lõi trình duyệt (`frontend/sim-core.js`) với kết quả khớp chuẩn (`crop_kg=6546.7`, `reward=$4372.96`, `group=1`, `grid=57ha`).
- **Triển khai công khai trên GitHub:**
  - Mã nguồn sản phẩm: [https://github.com/hathanh0619f/farm-with-nasa](https://github.com/hathanh0619f/farm-with-nasa)
  - Kho chuẩn bị: [https://github.com/hathanh0619f/farm-with-nasa-preparation](https://github.com/hathanh0619f/farm-with-nasa-preparation)
  - Web Game (GitHub Pages): [https://hathanh0619f.github.io/farm-with-nasa/](https://hathanh0619f.github.io/farm-with-nasa/)

## 7. Kịch bản Thuyết trình & Demo Trực tiếp 3 Phút cho Ban Giám khảo

| Mốc thời gian | Thao tác trên Web Game | Điểm nhấn thuyết phục Ban Giám khảo |
| --- | --- | --- |
| 0:00 – 0:45 | Mở `home.html` xoay Quả cầu Trái Đất 3D -> bấm Chơi Web Game -> chọn ĐBSCL hoặc phóng to vào ruộng thật trên bản đồ Esri. | Giao diện thân thiện trẻ em, không cần đăng nhập, ảnh vệ tinh thật zoom 18 thấy rõ mái nhà/ruộng và phân rõ 5 vùng khí hậu. |
| 0:45 – 1:45 | Vào nông trại 3D 9 thửa trống -> chọn gieo Lúa OM5451 -> bấm NDVI + HLS 30 m (nhận +10 Xu Thám tử Vệ tinh) -> bấm Thăm đồng cứu ô sâu -> xây Phủ rơm & Bờ bao hiện 3D ngay trên ruộng -> bấm cỏ trồng Hướng dương. | Thể hiện trực quan vai trò dữ liệu NASA (MOD16 ETc vs GPM, HLS 30 m vs MODIS 250 m, SMAP 5 cm) và công trình phòng thủ 3D sống động. |
| 1:45 – 3:00 | Hoàn tất mùa vụ (hoặc bấm Chơi thử nhanh `?demo=1` ở Tuần 7/8) -> Thu hoạch -> Mở Báo cáo 4 trụ cột, 5 Huy hiệu, Climate Twin và Kiểm chứng 10 năm 2006–2015. | Chứng minh chấm điểm công bằng (bỏ trống = 0 điểm, làm nông cùng NASA = 80–100 điểm & lãi xanh 8–10/10 năm độc lập). |
