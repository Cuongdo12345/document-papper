# Hiệu ứng hover toàn giao diện (FE-59, 2026-12-09)

User yêu cầu: "thêm các hiệu ứng hover đẹp mắt và mượt hơn cho UI, bạn rà soát và tự làm theo cách của bạn".

- **Thay thế quy tắc cũ:** `docs/frontend/UI_DESIGN_SYSTEM.md` §5 từng cấm thêm hover ở card/row (quyết định 2026-09, FE-16). User yêu cầu trực tiếp điều ngược lại → đã ghi chú "đã thay thế" tại chỗ ở §5, giữ nguyên đoạn gốc làm lịch sử.
- **Cách làm (Claude tự chọn):** sửa ở gốc `frontend/src/index.css` (chuyển động mặc định 220ms + ease-out-cubic [lần 1 là 200ms expo], lớp nền chuyển màu cho nút/link/mục menu, 3 tiện ích `link-hover`/`hover-lift`/`hover-raise`) rồi chỉnh component dùng chung (Button, Tabs, DataTable, Sidebar, Header, nút đóng modal/drawer, thẻ Dashboard). Không rải sửa từng trang.
- **Giới hạn giữ:** tiết chế (không gradient/glow); dịch chuyển chỉ khi `motion-safe` + thiết bị có chuột; không đổi token màu/font.
- **Quy ước cho thẻ/ô bấm được MỚI:** dùng `hover-lift` (thẻ lớn) / `hover-raise` (ô nhỏ), link chữ dùng `link-hover` — đừng chép chuỗi `hover:-translate-y-* hover:shadow-*`.
- **Lần 2 (cùng ngày):** user bảo làm NHẸ hơn (bỏ nhấc ở nút, thẻ KPI nhấc 1px, đường cong ease-out-cubic) và làm hover viền cho ô nhập "không che viền". Ô lỗi dùng `aria-invalid="true"` → viền đỏ luôn thắng hover/focus teal (quy tắc teal có `:not([aria-invalid])`). **Đính chính:** trước lần 2 tôi nói form dùng `border-destructive` cho ô lỗi — sai, chưa kiểm; thực tế ô lỗi chưa có viền đỏ nào, giờ mới có.
