# CI tối thiểu (DEV-121)

**Trạng thái:** còn hiệu lực.

- **Ngày:** 2026-11-02. **Người quyết:** user. Lần chạy thật đầu tiên XANH (run 41385074167).
- **Quyết định:** CI chạy khi push lên `main` và với mọi PR. Chỉ gồm: backend typecheck + unit + build; frontend lint + vitest + build. **KHÔNG thêm job e2e vào CI** (user chốt 2026-11-02, sau khi e2e đã sạch exit 0) — e2e vẫn chạy tay trên máy: `cd backend && npx jest --config jest.e2e.config.js`. Playwright không đưa vào CI vì ảnh baseline là `*-win32.png`.
- **Lỗi đã sửa khi làm:** (1) `backend/scripts/copy-static-assets.js` bị `.gitignore` ở cả gốc lẫn `backend/` → clone repo không build được backend; nay chỉ file này được theo dõi (`**/scripts/*` ở gốc, `!scripts/copy-static-assets.js` ở `backend/`). (2) e2e exit 1 dù mọi test PASS do bộ hẹn giờ `performanceLogBuffer` chạy sau khi file test xong; sửa trong test, exit 0.
- **[2026-12-14, user duyệt]** Thêm job `rulebook` (chỉ Node, không `npm ci`, timeout 5 phút): `node .claude/tools/check-rulebook-links.mjs` kiểm đường dẫn / §N / marker / trần 600 dòng của CLAUDE.md, SKILL.md, docs/rules. Chi tiết `ghi-chu/kiem-tra-lien-ket-rulebook.md`. CI chỉ thấy file đã COMMIT: phải commit `.claude/tools/`, `docs/rules/REVIEW_TOKEN_CONTROL.md` và các ghi chú cùng lúc với `ci.yml`, nếu không job đỏ.
- **Cách áp dụng:** đừng tự thêm job e2e vào CI; nếu thấy cần thì đề xuất và hỏi user. Khi thêm file vào `backend/scripts/` mà `npm run build`/`npm start` cần tới, phải thêm dòng `!scripts/<file>` vào `backend/.gitignore`.
