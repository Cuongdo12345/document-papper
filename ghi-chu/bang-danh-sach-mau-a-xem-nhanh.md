# Kiểu bảng danh sách mới: mẫu A + khung xem nhanh (2026-12-08)

User chọn mẫu A "Bảng thoáng" kết hợp khung xem nhanh (ý tưởng mẫu C) cho giao diện bảng danh sách toàn bộ module, và yêu cầu lưu lại để phiên sau làm tiếp.

- Bản mẫu: `docs/frontend/ui-redesign/mau-bang-danh-sach.html`. Kế hoạch: `docs/frontend/tasks/FE-58.md` mục "Giai đoạn 7"; `docs/frontend/ui-redesign/KE_HOACH.md`.
- Đợt 1 đã làm (2026-12-08): A cho mọi trang qua component dùng chung, khung xem nhanh ở trang Tài liệu. Claude tự chọn mặc định (bỏ cột Hoạt động, xem nhanh chỉ Tài liệu) khi user nói "tiếp tục" mà chưa trả lời.
- **USER XÁC NHẬN (2026-12-08):** "bỏ cột hoạt động và khung xem nhanh chỉ ở trang Tài liệu" — cả 2 mặc định đã được chốt. Các module khác KHÔNG làm khung xem nhanh trừ khi user yêu cầu lại; trang Tài liệu chỉ hiện nhãn "Đã ẩn" cạnh mã khi tài liệu bị ẩn.
- Chưa làm: mobile bảng→thẻ, module khác. Chưa chắc: nhãn lọc có số lượng (cần backend); GĐ3–6 vẫn chưa commit.
- **GĐ8 (2026-12-08):** user thấy bảng dài cuộn ngang che nút thao tác → chọn làm A (ghim cột Hành động + nút luôn hiện), B (cột chữ dài xuống dòng), E (bỏ cột Hoạt động lặp ở Tài sản/Danh mục tài sản/Khoa-Phòng/Bản quyền/Nhóm vật tư). Đã làm. Quyết định GĐ7 "nút thao tác chỉ hiện khi rê chuột" bị THAY bằng "luôn hiện" vì làm nút vô hình khi cột nằm ngoài màn hình. C/D/F/G chờ user chọn.
- **GĐ8 đợt 2 (2026-12-08):** user bảo làm C (ẩn cột phụ theo độ rộng), D (ô 2 dòng), F (menu ⋯ cho Người dùng) — đã làm. Quy ước: cột phụ ẩn dùng mốc `2xl` (không phải `xl`) vì vùng nội dung hẹp hơn cửa sổ ~256px do thanh bên; thông tin cột ẩn LUÔN chuyển xuống dòng phụ. Menu ⋯ chỉ cho trang có >3 thao tác (hiện: Người dùng); trang 2–3 nút vẫn icon trực tiếp.
- **GĐ8 đợt 3 (2026-12-08):** user bảo "làm tiếp bước G" — đã làm: dưới 768px `DataTable` hiện thẻ (cột đầu là tiêu đề, nhãn/giá trị, nút thao tác cuối thẻ, ô sắp xếp thay hàng tiêu đề). Quy ước: cột ĐẦU của mọi bảng sẽ thành tiêu đề thẻ nên nên đặt cột định danh (tên/mã+tên) đầu tiên; thông tin cột `hideBelow` phải có ở dòng phụ vì thẻ bỏ các cột đó. Chưa làm: dải 640–1024px (vẫn bảng).
