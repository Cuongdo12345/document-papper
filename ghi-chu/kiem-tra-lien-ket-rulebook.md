# Kiểm tra liên kết rulebook (2026-12-14)

**Quyết định:** user chọn phương án A → C → D để giảm token của skill mà vẫn giữ mạch liên kết → sau đó user duyệt B (rút gọn dòng 3 CLAUDE.md) và gắn script vào hook (cùng ngày).

## Đã làm
- **A:** `.claude/skills/project-analysis/SKILL.md` viết lại thành V4 (560 → ~126 dòng). Các mục chỉ là con trỏ "bản chính ở CLAUDE.md" gom thành MỘT bảng "chủ đề → bản chính" ở §3. Giữ nguyên số §1, §2 (nguồn sự thật), §3 (bản đồ) để các tài liệu khác ghi "SKILL.md §3" vẫn đúng. Thêm: bước đầu phiên (đọc `dang-lam.md` + `ghi-chu/muc-luc.md`), bảng lệnh test thật, quy tắc user đã chốt (ghi DB cần duyệt + `--apply` + backup, seed quyền mới, backfill field default, làm theo đợt), `description` nói rõ khi nào dùng. Marker rà soát nâng lên DEV-158 / FE-82.
- **C:** khối "Code Review Token Control" (Rule 01→10) chuyển nguyên văn sang `docs/rules/REVIEW_TOKEN_CONTROL.md`; có con trỏ ở `KNOWLEDGE_BASE_MAP.md` (CLAUDE.md §4) và ở bản đồ SKILL §3.
- **D:** `.claude/tools/check-rulebook-links.mjs` (chỉ đọc). Chạy: `node .claude/tools/check-rulebook-links.mjs` từ gốc repo; thoát 1 nếu có lỗi.

- **B:** dòng 3 của `CLAUDE.md` từ 2,6 KB xuống 1,1 KB; nguyên văn bản cũ + ghi lần rà 2026-12-14 chuyển sang `ghi-chu/lich-su-ra-soat-rulebook.md`. Giữ nguyên quy tắc [2026-09-19] "lệch quá ~15 task thì DỪNG, báo user". Marker nâng lên DEV-158 / FE-82 sau khi đối chiếu §1/§9/§36/§41/lệnh/hook với source (16 thư mục model, 38 file `*.model.ts`, 16/16 thư mục có trong `moduleDescriptions.ts`, DEV 001→158 và FE 44→82 liền số).
- **Hook** (`.claude/settings.local.json`, thêm 2 khoá, `permissions` không đổi): `SessionStart` (im lặng nếu ổn; in cảnh báo khi có lỗi hoặc marker lệch ≥ 10 task) và `PostToolUse` matcher `Edit|Write` (chỉ chạy khi file vừa sửa là CLAUDE.md / SKILL.md / docs/rules/*.md; lỗi → stderr + exit 2 để Claude sửa ngay). Lệnh: `node "$CLAUDE_PROJECT_DIR/.claude/tools/check-rulebook-links.mjs" --hook`.
- **Lưu ý:** `.claude/settings.local.json` bị gitignore toàn cục (`**/.claude/settings.local.json`) nên hook KHÔNG đi theo git; máy khác phải tự thêm 2 khoá trên (cùng kiểu với hook dọn file test). Script và SKILL thì được git theo dõi.

## Script kiểm gì
1. Mọi đường dẫn trong backtick ở CLAUDE.md / SKILL.md / `docs/rules/*.md` phải tồn tại (bỏ mẫu `XXX`, `docs/tasks/` legacy, `docs/06_FRONTEND_ANALYSIS.md` đã ghi rõ là không có).
2. "CLAUDE.md §N" phải có mục `# N.` trong CLAUDE.md.
3. "X.md (§a/b–c)" phải có các mục đó trong X.md.
4. "SKILL.md §N" ở CLAUDE.md/docs/rules phải có `## N.` trong SKILL.md (bỏ ghi chú "gộp từ").
5. Mỗi file `docs/rules/*.md` phải được `KNOWLEDGE_BASE_MAP.md` nhắc tới (CLAUDE.md §4); cảnh báo nếu SKILL.md bản đồ chưa nhắc.
6. Marker "đến: DEV-xxx / FE-xx" lệch quá 15 task → lỗi (cảnh báo nếu lệch ít hơn).
7. CLAUDE.md ≤ 600 dòng (§42).

## Phát hiện lúc làm
- `docs/rules/EVIDENCE_AND_QUALITY.md` dòng 3 còn nói "SKILL.md §22/§23/§27 chỉ còn dòng tóm tắt" — sai sau V4; đã sửa thành trỏ qua §3.
- Tài liệu lịch sử (`docs/14_ANALYSIS_AUDIT.md`, `docs/16_REFACTORING_PLAN.md`, `docs/tasks/TASK-001.md`, `DEV-117.md`, `DEV-120.md`) còn nhắc "SKILL.md §6/§8/§9/§14/§24/§3" theo số mục CŨ — để nguyên vì là ảnh chụp lúc viết; script không quét các file này.
- **CI (2026-12-14, user duyệt):** job `rulebook` trong `.github/workflows/ci.yml`. Giả lập clone sạch (chỉ file git theo dõi) bắt được 1 lỗi: `.claude/settings.local.json` bị gitignore nên CI không có → script nay bỏ qua file này (`LOCAL_ONLY`). Script cũng kiểm tồn tại PHÂN BIỆT HOA/THƯỜNG từng đoạn đường dẫn (Windows không phân biệt, runner Linux có) — đã thử đổi `KNOWLEDGE_BASE_MAP` → `Knowledge_Base_Map` thì báo lỗi. Chưa chạy thật trên runner GitHub.

## Số đo thật
SKILL.md: 560 → 126 dòng (−77%) nhưng byte chỉ 15,7 KB → ~11,6 KB (−26%) vì thêm bảng lệnh, mục đầu phiên, quy tắc đã chốt. Mức giảm token thật nằm giữa hai con số này; chưa đo bằng tokenizer.
