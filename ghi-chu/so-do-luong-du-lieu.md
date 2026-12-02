# Tài liệu sơ đồ luồng dữ liệu (DEV-124 / FE-47)

**Trạng thái:** còn hiệu lực.

- **Ngày:** 2026-11-29. **Người quyết:** user.
- **Quyết định:** làm cả Markdown + Mermaid (`docs/DATA_FLOW_DIAGRAMS.md`) và hiển thị trong app (System Design → tab "Luồng dữ liệu"), "để dễ đồng bộ khi dữ liệu thay đổi và có tài liệu đọc về sau". Giữ `luong-du-lieu-DMS.html` làm lịch sử, có banner. Đủ 8 luồng.
- **Cách áp dụng:**
  - File `.md` là nguồn duy nhất; app đọc thẳng file, không chép nội dung sang FE/DB.
  - Bằng chứng trong tài liệu ghi `đường-dẫn#tênHàm`, không ghi số dòng.
  - Khi `dataFlowDoc.test.ts` đỏ (đổi tên/xoá hàm, thêm route prefix `/api/...`, thêm cron) thì **sửa tài liệu**, không sửa test để né.
  - Thêm luồng nghiệp vụ mới thì thêm mục vào tài liệu, kiểm sơ đồ vẽ được bằng spec `frontend/e2e/system-design-data-flows.spec.ts`.
