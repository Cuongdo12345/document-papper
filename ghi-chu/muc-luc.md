# Mục lục ghi chú

Mỗi ghi chú một file trong thư mục này, mỗi file một dòng ở đây: `[trạng thái] tên-file.md` — mô tả ngắn.
Quy ước: `[còn hiệu lực]` hoặc `[CŨ]`. Khi một ghi chú hết đúng, đổi dòng `**Trạng thái:**` đầu file thành `CŨ (lý do, ngày)` và đánh `[CŨ]` ở đây; không xoá nếu user chưa đồng ý.

- [còn hiệu lực] `quyet-dinh-tran-claude-md.md` — CLAUDE.md không vượt 600 dòng; chi tiết để ở docs/rules/, CLAUDE.md chỉ giữ một dòng chỉ đường.
- [còn hiệu lực] `bo-cuc-docs-rules.md` — bố cục CLAUDE.md / docs/rules/ / SKILL.md; mục SKILL.md cố ý giữ nguyên.
- [còn hiệu lực] `tach-module-tai-san-da-xong.md` — GĐ 0→8 đã xong và đã push; chưa triển khai production (đến khi xong thì ghi chú này thành CŨ).
- [còn hiệu lực] `ci-toi-thieu.md` — CI chạy khi push main + PR (typecheck/unit/build, lint/vitest/build), KHÔNG có job e2e (user chốt); 2 lỗi đã sửa khi bật CI.
- [còn hiệu lực] `playwright-theo-role.md` — Playwright theo role (IT, Vật tư-TTB, USER), `npm run test:roles`; backend Playwright tắt bộ giới hạn đăng nhập theo lựa chọn của user.
- [còn hiệu lực] `so-do-luong-du-lieu.md` — `docs/DATA_FLOW_DIAGRAMS.md` là nguồn duy nhất, app đọc thẳng; test đỏ thì sửa tài liệu; bằng chứng ghi `file#hàm`.
- [còn hiệu lực] `mau-giay-to-document.md` — 2 khuôn giấy (đề xuất / biên bản) theo 7 mẫu thật; tên BV "YHCT&PHCNKH", tên viết tắt khoa, CNTT in đầu KHTH, ký tay; sửa trên web (quyền sửa mọi khoa, điền hàng loạt); lập biên bản trên web (1 biên bản/đề xuất, chỉ lưu nháp).
- [còn hiệu lực] `bang-ke-cong-no.md` — DEV-129: Excel bảng kê do user làm, bảng đối chiếu tên phòng → khoa user đã xác nhận, kết quả đối chiếu tổng/DB.
- [còn hiệu lực] `cap-nhat-handoff-khong-doc-ca-file.md` — SESSION_HANDOFF ~1500 dòng: cập nhật bằng Grep + Read có giới hạn, không đọc cả file; `/clear` khi đổi task (CLAUDE.md §30).
- [còn hiệu lực] `dong-bo-tai-lieu-lich-su.md` — tài liệu lịch sử 01→31: banner + ghi chú tại chỗ, không viết lại; tài liệu đang sống sửa trực tiếp; module-reviews chỉ sửa khi task đụng tới.
