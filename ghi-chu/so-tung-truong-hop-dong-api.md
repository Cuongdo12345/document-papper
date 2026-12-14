# So từng trường DTO ↔ openAPI ↔ kiểu frontend (DEV-147 Đợt 8(c), 2026-12-14)

- **Quyết định:** user yêu cầu làm nốt phần "so từng trường" còn thiếu ở Đợt 8. Làm bằng máy, chỉ đọc; phát hiện L8-08→13 ghi ở `docs/development/tasks/DEV-147.md`.
- **Cách làm (dùng lại được):** nạp `app.ts`, bọc `express.Router` + `validateBody/Query/Params` để lấy route + DTO thật; zod 4 → `z.toJSONSchema` (nhưng `required` phải đo bằng `safeParse(undefined)` vì `preprocess` làm JSON Schema báo sai); TypeScript checker (`getTypeAtLocation`) trên `frontend/src/api/*.ts` lấy kiểu payload/response; sao chép DB dev vào `mongodb-memory-server` rồi gọi GET bằng token ADMIN để có response thật. Script nằm ở scratchpad phiên (ngoài repo, sẽ mất); nếu muốn chạy định kỳ thì chuyển thành test hồi quy trong repo.
- **Bẫy đã gặp:** (1) jest sandbox thiếu `import()` động → kết nối Mongo phải truyền `runtimeAdapters: { os }` (như `setup.ts`); (2) `DELETE` của axios gửi body qua `{ data }`, không phải `params`; (3) trường union `string | object` (populate hay không) và union phân biệt (`PaperBlock`) làm máy báo "thiếu trường bắt buộc" giả — phải đọc mã dùng trước khi kết luận; (4) khoá openAPI có tiền tố `/api`, khoá route từ router thì không.
- **Bài học đã xác nhận:** bộ kiểm tra "frontend gửi tham số mà DTO bỏ đi" tìm đúng 1 lỗi thật (Khoa/Phòng) mà 8 đợt đọc code không thấy — `validateQuery` âm thầm xoá tham số lạ.

## Sau khi sửa (DEV-156)
- Công cụ đo **không đọc `oneOf`**: trường đã khai bằng `oneOf` (VD `Role.permissions`, `Contract.assets`, `Signature.department`) vẫn bị đếm là "openAPI không mô tả". Khi đọc lại danh sách "628 trường" phải lọc phần này, cùng `__v` và gốc mảng `data[]`, trước khi coi là thiếu thật.
- Kiểu frontend chặt hơn (union thay `string`) là cách rẻ nhất để bắt chỗ gọi sai: vừa đổi `GetDepartmentsParams.sortBy` thì `DepartmentsListPage` báo lỗi build ngay.
- Muốn dùng lại: script nằm ngoài repo (scratchpad) nên mất khi dọn máy; nếu cần chạy định kỳ thì chuyển thành test hồi quy trong repo.

## Sau DEV-157 (hoàn tất L8-11)
- Công cụ đo còn một nguồn nhiễu nữa: **khoá bản đồ** (`data.documents.<ObjectId>`) bị đếm là từng trường. "232 trường reconciliation" và "20 trường statement" đều thuộc loại này; schema thật đã đúng từ DEV-133.
- Cách kiểm đáng tin hơn đếm trường: **validate từng response thật với schema 200** (kiểu, enum, nullable, required, oneOf/allOf). Lần chạy cuối 86/86 route khớp. Nên thử đảo ngược (cố ý làm sai schema) để chắc validator bắt được lỗi.
- Validator nằm ngoài repo (scratchpad). Nếu muốn giữ lâu dài thì chuyển thành test hồi quy dùng response từ e2e (DB tạm), không dùng DB dev.
