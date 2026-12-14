# Trang chi tiết tài liệu đề xuất — UX (FE-61 + FE-62, 2026-12-09)

- User nhờ rà soát UI/UX trang chi tiết đề xuất và làm những gì đẹp/tăng trải nghiệm.
- Phát hiện chính: nút Duyệt/Từ chối ở cuối trang sau bản giấy dài; nhãn hiện mã kỹ thuật; Xoá đỏ đặc sát Sửa.
- Quy ước mới: nút hành động workflow chỉ ở khung "Cần bạn xử lý" trên đầu (không để 2 nơi); (FE-62) trang chi tiết chia 2 cột, nội dung phụ là tab ở cột phải, không còn `DetailSection`/thanh chuyển nhanh; nhãn dùng `documentLabels.ts`.
- Test: tài liệu có bản giấy thì mặc định tab "Bản giấy"; muốn kiểm khối dữ liệu phải bấm tab "Nội dung" rồi chọn `#doc-content`. "Biên bản" là tab, không còn heading "Biên bản liên quan". Spec trong nhóm `roles` phải tạo khoa riêng, không dùng khoa của roles.setup (teardown xoá khoa đó và bị chặn nếu còn tài liệu).
- FE-62: user chê vẫn phải cuộn → đề xuất 4 mẫu, user chọn Mẫu D (2 cột + tab bên phải). Cột phải dính khi cuộn, `max-h: calc(100dvh - 8rem)` là ước lượng.
- FE-63: user thấy biên bản chưa có bước duyệt → nút Submit vào workflow hiện cho cả biên bản (đảo quyết định cũ "biên bản chỉ lưu nháp", DEV-127/FE-50). Lưu ý: duyệt CHECK_DAMAGE đổi trạng thái tài sản của giấy sửa chữa. User chốt thêm: giấy đề xuất đã có quy trình thì biên bản đi theo luôn, không bắt chọn lại (1 cú bấm Submit, không tự gửi tự động).
- Chi tiết: docs/frontend/tasks/FE-61.md, FE-62.md, FE-63.md
