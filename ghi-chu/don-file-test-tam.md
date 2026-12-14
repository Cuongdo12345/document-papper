# Dọn file test tạm tự động (2026-12-10)

**Trạng thái:** còn hiệu lực.

User báo ổ cứng đầy do file test khi làm việc với Claude Code. Đo được: `%TEMP%` ~27 GB, trong đó 70 thư mục `mongo-mem-*` ≈ 21 GB (mỗi cái ~300 MB vì WiredTiger tạo sẵn 3 file journal 100 MB). Hai thư mục lớn khác trong Temp là của trình cài Visual Studio/SSMS — không phải của dự án, không động tới.

**Vì sao bị bỏ lại:** `mongodb-memory-server.stop()` chỉ chạy khi test thoát êm. Backend của Playwright (`startPlaywrightServer.ts`) không có bước tự tắt; Playwright kill tiến trình nên thư mục (đôi khi cả `mongod`) bị bỏ lại. Jest cũng bỏ lại khi timeout/bị dừng.

**Quyết định của user:** tự xoá tay số tồn đọng và tự làm bước 2 (script gắn vào lần chạy test); nhờ Claude làm phần "tự dọn sau khi làm xong".

**Đã làm:**
- `.claude/hooks/clean-test-temp.mjs`: dọn `mongo-mem-*` (bỏ qua DB của test đang chạy: `mongod` có tiến trình cha còn sống; `mongod` mồ côi thì dừng rồi xoá; thư mục còn lại phải qua phép thử đổi tên và đã ≥ 2 phút tuổi), cộng `frontend/test-results`, `frontend/playwright-report`, `coverage` khi không có test đang chạy. Không đụng `frontend/e2e/.auth`, `backend/uploads`. `--dry-run` để xem trước; biến `CLEAN_TEST_TMP` chỉ để tự kiểm thử.
- Hook `Stop` + `SessionEnd` trong `.claude/settings.local.json` (file này bị git bỏ qua theo cấu hình git toàn máy → chỉ có hiệu lực trên máy này).
- Một đoạn ngắn ở CLAUDE.md §28.
- Đã kiểm thử: dry-run trên Temp thật (nhận đúng 70 thư mục); thư mục giả trong `D:	mp`: thư mục không ai dùng bị xoá, thư mục có file đang mở / mới tạo / không phải `mongo-mem-*` được giữ.

**Chưa làm (cố ý):** giảm dung lượng mỗi DB tạm (cấu hình journal WiredTiger) và đặt thư mục DB tạm sang ổ D — chưa đo thử. Chưa thêm tự tắt DB khi nhận SIGTERM cho backend Playwright (trên Windows Playwright kill thẳng nên không có tác dụng).
