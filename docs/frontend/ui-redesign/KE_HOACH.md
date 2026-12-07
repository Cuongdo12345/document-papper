# Kế hoạch làm mới giao diện (UI redesign) — ĐỀ XUẤT, chờ user chọn hướng

**Trạng thái:** user đã CHỌN (2026-12-07): phương án D, font Be Vietnam Pro, làm dark mode đồng bộ, làm ô tìm nhanh. **Giai đoạn 1–2 ĐÃ LÀM (FE-58, chưa commit)**; còn giai đoạn 3–6. Mẫu xem tại `mau-giao-dien.html` (mở bằng trình duyệt, bấm A/B/C).
**Căn cứ:** user yêu cầu trực tiếp "làm lại giao diện, chưa đẹp mắt" → đây là yêu cầu đổi token màu rõ ràng mà `FRONTEND_UI_RULES.md` §20 đòi hỏi (trước đó token là quyết định có chủ đích FE-01/FE-09, không tự đổi).

## Hiện trạng (đối chiếu ảnh chụp visual baseline + `index.css`)
- Nền tảng tốt: Tailwind v4 + token OKLCH, Radix, shadcn-style, Inter, dark mode, sidebar thu gọn, a11y đã quét (axe), 5 màu module đã validate.
- Cái làm giao diện "chưa đẹp": nền gần như trắng thuần nên thẻ/bảng không nổi; ít chiều sâu (không bóng, viền mảnh); thẻ KPI chỉ có số, không có xu hướng; trang trống nhiều khoảng trắng chết; header trống; bộ lọc/bảng còn thô (select gốc trình duyệt); sidebar chữ nhóm VIẾT HOA nhỏ, ít phân cấp.

## 4 phong cách đề xuất (A–C cùng bố cục, khác token/hình khối; D thêm cấu trúc lấy ý tưởng từ template Vex)
| | A · Clinical Clean | B · Mint Aqua | C · Navy Pro |
|---|---|---|---|
| Ý tưởng | Giữ xanh dương–teal hiện có, nâng tay nghề | Mát nhất: teal/ngọc, mềm, bo lớn | Sidebar navy đậm, nội dung sáng |
| Bo góc / bóng | 12px / nhẹ | 18px / mềm, rộng | 8px / rất nhẹ |
| Đổi thương hiệu | Không | Có (primary → teal) | Có (sidebar tối) |
| Rủi ro / công | Thấp nhất | Trung bình | Trung bình |
| Hợp với | Muốn ít thay đổi | Muốn "đẹp mát" rõ rệt | Muốn nhìn "phần mềm doanh nghiệp" |

**D · Teal Dashboard** (thêm 2026-12-07, từ khảo sát demo template Vex — chỉ lấy ý tưởng/bố cục, không chép code/hình/icon của template trả phí): C + ô tìm nhanh Ctrl K, số đếm trên menu, thẻ người dùng ở đáy sidebar, dải tiêu đề + breadcrumb, thẻ "Việc cần làm hôm nay", KPI có đường xu hướng, thanh công cụ trong thẻ bảng, nút thao tác nhanh trên hàng. Màu nhấn teal (không dùng tím của Vex). Cần kiểm tra trước: sparkline cần dữ liệu theo tháng (backend có endpoint xu hướng, chưa xác minh đủ cho từng KPI); ô Ctrl K là chức năng MỚI (chỉ làm nếu user muốn).

Khuyến nghị: **B** nếu ưu tiên "mát mắt"; **A** nếu muốn an toàn. Có thể trộn (vd sidebar C + màu B) — nói lại để dựng mẫu.

## Các giai đoạn (mỗi giai đoạn = 1 task FE-XX, build/lint/test đầy đủ, KHÔNG tự commit)
0. **Chốt hướng:** phong cách A/B/C, font (giữ Inter hay đổi sang Be Vietnam Pro — thiết kế riêng cho dấu tiếng Việt), có làm dark mode đồng bộ không.
1. **Token & nền tảng:** `index.css` (màu, radius, shadow), `ui/button.tsx`, `ui/tabs.tsx`. Validate lại contrast axe + bảng màu chart/module (`dataviz`) với palette mới. Cập nhật 8 ảnh visual baseline CÓ CHỦ ĐÍCH.
2. **App shell:** `Sidebar`, `Header`, `AppLayout` (phân cấp nhóm menu, mục đang chọn, header gọn; ô tìm kiếm trên header CHỈ là phần giao diện nếu bạn muốn — chưa có chức năng tìm toàn cục).
3. **Shared components:** `PageHeader`, `DataTable`, `FilterBar`, `StatusBadge`, `Pagination`, `EmptyState`/`ErrorState`/`LoadingState`, `AppModal`/`AppDrawer`, ô chọn (thay select gốc).
4. **Dashboard:** `KpiCard` có xu hướng, biểu đồ, widget; hết khoảng trống chết.
5. **Từng module** (mỗi module một lượt): Tài liệu → Tài sản/Thiết bị → Nhà cung cấp/Hợp đồng → Quản trị (người dùng, phân quyền, khoa/phòng, audit) → Thông báo/Hồ sơ.
6. **Đăng nhập, responsive (mobile/tablet), dark mode, chuyển động nhẹ (tôn trọng reduced-motion), rà soát cuối.**
- Mỗi giai đoạn: `npm run build`, `oxlint`, `vitest`, Playwright (visual + a11y + roles), ảnh chụp trước/sau, cập nhật docs (`UI_DESIGN_SYSTEM.md`, `SHARED_COMPONENTS_LIBRARY.md`, `FRONTEND_MEMORY.md`, `dang-lam.md`).

## Ranh giới (không làm trong đợt này)
- **KHÔNG đổi bố cục giấy in** (xem trước tờ đề xuất/biên bản, PDF) — đó là mẫu văn bản theo mẫu bệnh viện, không phải giao diện app.
- Không đổi logic nghiệp vụ, API, quyền, route.
- Không thêm thư viện UI lớn; dùng lại Radix + shadcn + Tailwind sẵn có (§11/§12).

## Câu hỏi chờ user
1. Chọn A / B / C / D (hoặc trộn)?
2. Font: giữ Inter hay đổi Be Vietnam Pro?
3. Có làm dark mode đồng bộ ngay không (khuyến nghị: có, vì token đã có sẵn)?
4. Thứ tự ưu tiên module sau Dashboard (đề xuất: Tài liệu trước vì dùng nhiều nhất)?
