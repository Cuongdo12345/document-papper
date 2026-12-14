# Dashboard, thông báo, upload, hiệu năng: các quy tắc mới sau DEV-154 (sửa Đợt 7)

**Trạng thái:** còn hiệu lực (2026-12-14). Chi tiết: `docs/development/tasks/DEV-154.md`, `docs/frontend/tasks/FE-80.md`. Các quyết định do user chốt trừ mục ghi "Claude tự quyết".

- **Xem dashboard khoa khác / danh sách "trễ hạn duyệt" mọi khoa chỉ có ADMIN, BAN_GIAM_DOC, PHONG_VAT_TU_TTB** (quyền `DASHBOARD_VIEW_ALL_DEPARTMENTS`, user chốt). Người khác có `DASHBOARD_READ` chỉ thấy khoa mình (khoa khác → 403). **IT không còn ô chọn khoa ở Dashboard.** Production phải chạy `scripts/seed-dashboard-scope-permission.ts --apply` (tạo quyền + gán 3 role); thiếu thì chỉ thấy khoa mình.
- **File đang dùng (`Upload.isUsed`) không xoá được** (409) từ trang Tệp tin; xoá file đã xoá → 404. File vật lý vẫn không bị xoá khi xoá mềm.
- **Tên file tải lên được đọc lại UTF-8** (`shared/utils/uploadFileName.util.ts`): mọi nơi lưu `file.originalname` phải dùng `decodeUploadFileName`, nếu không tên tiếng Việt bị méo (multer đọc latin1).
- **"Giấy chưa có quy trình" không còn là lỗi:** `GET /workflows/document/:id` trả 200 `data: null` (user chốt đổi hợp đồng API). Quyền xem tài liệu vẫn kiểm trước.
- **Biên bản bị giấy đề xuất chặn không tính là trễ hạn duyệt** (danh sách + cron nhắc/leo thang); cron SLA xử lý từng quy trình độc lập (lỗi 1 cái không dừng cả lượt).
- **Báo cáo tuần email tính "từ đầu năm"** (user chốt); dashboard vẫn toàn bộ thời gian.
- **Nhật ký `UserAudit` giữ vĩnh viễn, không TTL** (Claude tự quyết: `ADMIN_BYPASS` nay chỉ ghi khi bypass thật nên không còn tăng nhanh; xoá tự động nhật ký bảo mật là nguy hiểm). **Giữ 2 quyền** `AUDIT_VIEW_DETAIL`, `SYSTEM_SETTING` dù không route nào kiểm (user chốt).
- Số ngày cảnh báo (`daysAhead`/`daysThreshold`) tối đa 3650, vượt → 400; `performances/dashboard` `from`/`to` sai → 400.

## Để sau (chờ user)
- Nhập lại 9 bảng kê từ file xlsx gốc (user nói còn file) — ở DB dev mọi bản ghi `Upload` cũ đã mất file trên đĩa (L7-03).
- Sửa 1 bản ghi `Upload` tên hỏng (`Lá»ch trá»±c…`) — ghi DB.
- Xoá file vật lý khi xoá mềm (RV09-10); các điểm INFO L7-12.
