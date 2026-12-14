# DEV-155 — sửa phát hiện Đợt 8 (2026-12-14)

- **Quyết định:** user nói "làm các phát hiện luôn" → Claude làm cả 4 việc, gồm 3 việc ghi DB dev. 2 tài sản kẹt bảo trì chọn `IN_USE` (user uỷ quyền, không chỉ định).
- **Sửa lỗi của Claude:** báo cáo Đợt 8 từng nói ảnh `bo-y-te-…png` "không ai dùng" — sai. File upload có thể được trỏ bằng **`fileUrl`** (`calibrationrecords.certificateFileUrl`) hoặc bằng **`_id`** (`certificateFileId`, `supplierstatements.sourceFile`). Muốn biết file mồ côi phải quét cả hai cách, toàn văn mọi collection, **trước khi** ghi.
- **Bài học quy trình:** khi ghi vào câu "đã kiểm tra X" vào tài liệu, kiểm thật (vd `grep` xem test nào đọc `openAPI.yaml` — có 3 spec e2e đọc) chứ không viết theo trí nhớ.
- Chi tiết + backup: `docs/development/tasks/DEV-155.md`.
