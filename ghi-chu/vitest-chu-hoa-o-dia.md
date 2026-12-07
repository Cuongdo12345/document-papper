# Vitest frontend lỗi hàng loạt khi chạy từ `d:\` chữ thường

**Trạng thái:** còn hiệu lực (2026-12-04)

- **Triệu chứng:** `npx vitest run` trong `frontend/` báo MỌI file test lỗi ngay ở `describe(...)` với `TypeError: Cannot read properties of undefined (reading 'config')`, "Tests: no tests" — kể cả file không ai sửa.
- **Nguyên nhân:** shell đứng ở `d:\Project-Software-Git\...` (ổ đĩa chữ thường) trong khi vitest tự in `D:/...`. Trên Windows, lệch hoa/thường ổ đĩa làm Vite nạp 2 bản module vitest, `describe` lấy nhầm bản không có runner. Không phải lỗi code.
- **Cách chạy đúng:** chạy từ đường dẫn `D:` chữ hoa, ví dụ PowerShell `Set-Location "D:\Project-Software-Git\document-manager\frontend"; npx vitest run`. Đã kiểm 2026-12-04: 14 file / 92 test xanh.
- `npm run build` (tsc + vite build), `oxlint` và Playwright KHÔNG bị ảnh hưởng (đã chạy xanh từ `d:\`).
- Báo kết quả test: nếu thấy "no tests" + lỗi `reading 'config'` ở mọi file, chạy lại từ `D:` trước khi kết luận test đỏ.
