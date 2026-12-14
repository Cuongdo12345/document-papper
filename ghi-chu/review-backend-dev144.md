# Review backend DEV-144 — quyết định của user (2026-12-10)

- **Không thêm lớp repository.** Giữ route → controller → service → model (Mongoose đã là lớp truy cập dữ liệu; thêm repository làm khó truyền `session` cho transaction và khó test e2e trên DB in-memory). Ngoại lệ chấp nhận được: file truy vấn riêng theo domain như `documents.query.ts`.
- **B1:** người KHÔNG thuộc khoa nào (và không phải admin / không có `DOCUMENT_UPDATE_ALL_DEPARTMENTS`) bị 403 khi sửa tài liệu — giống lúc tạo. Admin không bị ảnh hưởng.
- **B7:** nhập Excel tài liệu chỉ CẬP NHẬT bản nháp. Giấy đã ẩn / đã duyệt / hoàn tất / đang trong quy trình duyệt → bỏ qua dòng, báo ở danh sách lỗi ("Bỏ qua dòng: …"), không ghi đè, không tạo bản trùng.
- **Bài học:** `Document.meta` là kiểu Mixed — gán `doc.meta.x = …` rồi `save()` KHÔNG lưu nếu thiếu `doc.markModified("meta")`. Nhánh "cập nhật" của nhập Excel từng báo thành công mà không lưu gì vì lỗi này. Khi sửa `meta` bằng cách gán trực tiếp phải `markModified("meta")` (hoặc dùng `updateOne`).
- `WorkflowInstance` bật `optimisticConcurrency` (chặn duyệt đồng thời, trả 409). Mọi `save()` mới trên model này cũng bị kiểm phiên bản.
- Chi tiết: `docs/development/tasks/DEV-144.md`.
