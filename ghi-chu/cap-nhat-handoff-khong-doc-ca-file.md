# Cập nhật SESSION_HANDOFF không đọc cả file

**Trạng thái:** còn hiệu lực.

- **Ngày:** 2026-12-04. **Người quyết:** user.
- **Bối cảnh:** `/usage` cảnh báo 2 mục: phiên chạy nhiều giờ (97%) và nên `/clear` khi đổi task (96%). Đo thấy `docs/SESSION_HANDOFF.md` ~172 KB / 1541 dòng, `00_PROJECT_MEMORY.md` ~180 KB, `FRONTEND_MEMORY.md` ~100 KB; `CLAUDE.md` + `dang-lam.md` + `muc-luc.md` chỉ ~23 KB. Hai phiên transcript của dự án lớn tới ~91 MB và ~26 MB.
- **Quyết định:** chọn cách "thêm 1 dòng vào CLAUDE.md §30" (không tách/lưu trữ SESSION_HANDOFF). Việc tách file lịch sử sang `docs/archive/` để sau, chỉ làm nếu file vẫn gây phiền.
- **Cách áp dụng:**
  - Cập nhật bàn giao: Grep tìm mục "Task hiện tại / Next Task" (các khối "CẬP NHẬT" ở đầu Mục 5), Read có `offset`/`limit`, Edit đúng đoạn; không Read cả file.
  - Khi đổi task thì `/clear`; `dang-lam.md` + `ghi-chu/muc-luc.md` đủ để khởi động lại phiên.
  - Con số token trong cuộc trao đổi là ước tính từ số byte, chưa đo thực tế.
