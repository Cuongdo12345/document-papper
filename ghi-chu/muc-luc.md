# Mục lục ghi chú

Mỗi ghi chú một file trong thư mục này, mỗi file một dòng ở đây: `[trạng thái] tên-file.md` — mô tả ngắn.
Quy ước: `[còn hiệu lực]` hoặc `[CŨ]`. Khi một ghi chú hết đúng, đổi dòng `**Trạng thái:**` đầu file thành `CŨ (lý do, ngày)` và đánh `[CŨ]` ở đây; không xoá nếu user chưa đồng ý.

- [còn hiệu lực] `quyet-dinh-tran-claude-md.md` — CLAUDE.md không vượt 600 dòng; chi tiết để ở docs/rules/, CLAUDE.md chỉ giữ một dòng chỉ đường.
- [còn hiệu lực] `bo-cuc-docs-rules.md` — bố cục CLAUDE.md / docs/rules/ / SKILL.md; mục SKILL.md cố ý giữ nguyên.
- [còn hiệu lực] `tach-module-tai-san-da-xong.md` — GĐ 0→8 đã xong và đã push; chưa triển khai production (đến khi xong thì ghi chú này thành CŨ).
- [còn hiệu lực] `ci-toi-thieu.md` — CI chạy khi push main + PR (typecheck/unit/build, lint/vitest/build), KHÔNG có job e2e (user chốt); 2 lỗi đã sửa khi bật CI.
- [còn hiệu lực] `playwright-theo-role.md` — Playwright theo role (IT, Vật tư-TTB, USER), `npm run test:roles`; backend Playwright tắt bộ giới hạn đăng nhập theo lựa chọn của user.
- [còn hiệu lực] `so-do-luong-du-lieu.md` — `docs/DATA_FLOW_DIAGRAMS.md` là nguồn duy nhất, app đọc thẳng; test đỏ thì sửa tài liệu; bằng chứng ghi `file#hàm`.
- [còn hiệu lực] `mau-giay-to-document.md` — 2 khuôn giấy (đề xuất / biên bản) theo 7 mẫu thật; tên BV "YHCT&PHCNKH", tên viết tắt khoa, CNTT in đầu KHTH, ký tay; sửa trên web (quyền sửa mọi khoa, điền hàng loạt); lập biên bản trên web (1 biên bản/đề xuất, chỉ lưu nháp); người kiểm tra mặc định "Ông Đỗ Mạnh Cường - nhân viên phòng KHTH - VTTBYT" + địa điểm tự lấy theo khoa của giấy đề xuất (DEV-134); 2 loại biên bản theo khoa — của khoa/phòng có người đại diện + người sử dụng, của KHTH thì không; "gồm:" (hư hỏng) vs "bao gồm:" (xác nhận) (DEV-135). Biên bản in "bao gồm:" và đầu trang "PHÒNG KHTH - VTTBYT" theo mẫu khoa VLTL-PHCN.
- [còn hiệu lực] `bang-ke-cong-no.md` — DEV-129: Excel bảng kê do user làm, bảng đối chiếu tên phòng → khoa user đã xác nhận, kết quả đối chiếu tổng/DB.
- [còn hiệu lực] `cap-nhat-handoff-khong-doc-ca-file.md` — SESSION_HANDOFF ~1500 dòng: cập nhật bằng Grep + Read có giới hạn, không đọc cả file; `/clear` khi đổi task (CLAUDE.md §30).
- [còn hiệu lực] `appmodal-nut-trong-vung-cuon.md` — modal có nút nằm trong vùng cuộn (khuất khi màn hình thấp/phóng to) + thanh cuộn trắng ở chế độ tối; đã sửa 4 modal nhà cung cấp/hợp đồng + `color-scheme: dark`, còn 20 modal chưa sửa (danh sách trong ghi chú).
- [còn hiệu lực] `vitest-chu-hoa-o-dia.md` — vitest FE lỗi mọi file (`reading 'config'`) khi chạy từ `d:\` chữ thường; chạy từ `D:\` thì xanh.
- [còn hiệu lực] `dong-bo-tai-lieu-lich-su.md` — tài liệu lịch sử 01→31: banner + ghi chú tại chỗ, không viết lại; tài liệu đang sống sửa trực tiếp; module-reviews chỉ sửa khi task đụng tới.
- [còn hiệu lực] `bang-danh-sach-mau-a-xem-nhanh.md` — FE-58 GĐ7: user chọn bảng mẫu A + khung xem nhanh cho mọi danh sách; đợt 1 đã làm; user chốt (2026-12-08): bỏ cột Hoạt động, khung xem nhanh chỉ ở trang Tài liệu. GĐ8 (2026-12-08): cột Hành động ghim + nút luôn hiện (thay quyết định "chỉ hiện khi rê chuột"), cột chữ dài xuống dòng, bỏ cột Hoạt động lặp ở 5 trang. Đợt 2: cột phụ ẩn theo độ rộng (mốc 2xl), ô 2 dòng, menu ⋯ cho Người dùng. Đợt 3: dưới 768px bảng thành thẻ.
