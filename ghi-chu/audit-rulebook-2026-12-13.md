# Audit rulebook 2026-12-13 (DEV-146 / FE-73)

**Lý do:** user yêu cầu audit ("bạn audit rulebook nhé"). Task mới nhất lệch 5 DEV / 14 FE so với mốc audit trước (DEV-141 / FE-59, 2026-12-09), FE sát ngưỡng ~15 ở dòng đầu CLAUDE.md.

## Đối chiếu với source — KHỚP (không phải sửa)
- §1: remote `origin` = `https://github.com/Cuongdo12345/document-papper.git`.
- §9: `docs/development/tasks/` DEV-001→146 liền số (không thiếu số nào); `docs/frontend/tasks/` FE-44→73 liền số; chỉ 2 hậu tố chữ `DEV-001A`, `DEV-009A`; `docs/tasks/` legacy vẫn chỉ TASK-001/002.
- §36: `moduleDescriptions.ts` có 16 key, khớp 1-1 với 16 thư mục `backend/src/models/`; `MODULE_EXTENSION_RULE.md` đã ghi 16/38 (do task chữ ký tự cập nhật).
- §41: A1→C3 đã xong, NHÓM D chưa làm — không đổi.
- Đường dẫn: mọi file/thư mục nêu trong CLAUDE.md, SKILL.md, `docs/rules/*` đều tồn tại (ngoại lệ có chủ đích: `06_FRONTEND_ANALYSIS.md` — đã ghi rõ không tồn tại; `DEV-XXX`/`FE-XX`/`TASK-XXX` là mẫu).
- Lệnh §28: backend `build`/`test`/`test:e2e`, frontend `build`/`typecheck`/`lint`/`test`/`test:visual`/`test:roles` đều có trong `package.json`.
- Hook `Stop`/`SessionEnd` → `.claude/hooks/clean-test-temp.mjs` có trong `.claude/settings.local.json`, file hook tồn tại.
- Thư mục docs cấp cao (`development`, `frontend`, `module-reviews`, `review-index`, `rules`, `tasks`) đều có con trỏ ở `KNOWLEDGE_BASE_MAP.md`; không có thư mục doc mới.
- `SESSION_HANDOFF.md` 1610 dòng (khớp "~1600" ở §30); CLAUDE.md 555 dòng (trần 600, §42).
- OpenAPI, `API_REFERENCE.md`, `AUTH_RBAC_MAP.md`, `DATA_FLOW_DIAGRAMS.md` đã có nội dung chữ ký (task chữ ký tự cập nhật).

## LỆCH — đã sửa
| Chỗ | Lệch | Sửa |
|---|---|---|
| CLAUDE.md dòng đầu, SKILL.md dòng đầu | mốc DEV-141/FE-59 | → DEV-146/FE-73 (2026-12-13) + tóm tắt kết quả |
| CLAUDE.md §4 bảng (dòng "§36") | "15 domain (37 model)"; thực tế 16/38 (thêm `signatures`, DEV-145) — `MODULE_EXTENSION_RULE.md` đã đúng, CLAUDE.md thì không | → 16 domain (38 model) |
| `32_PROJECT_FEATURE_GUIDE.md` ("SỐNG", §36 bước 8) | không có module Chữ ký; ghi 16 route / 17 feature / 37 model / 15 thư mục | thêm mục "Chữ ký khoa/phòng"; 17 / 18 / 38 / 16 |
| `04_DATABASE_ANALYSIS.md` | thiếu model `Signature`; dòng 28 và 79 còn ghi 34 model (lệch từ DEV-133, chưa ai sửa) | thêm mục 4.38 + ghi chú "nay 38" ở 3 chỗ |
| `00_PROJECT_MEMORY.md` | dừng ở DEV-143/142 (có DEV-144 chỉ ở 1 dòng mô tả), thiếu DEV-145/146 | thêm DEV-144 bổ sung, DEV-145+146 |
| `FRONTEND_MEMORY.md` | dừng ở FE-69 | thêm FE-70, 71, 72+73 |

## KHÔNG sửa (để user quyết)
- `.scratch/analysis-casefile.html` vẫn đang được git theo dõi, không thuộc rulebook (đã nêu từ audit 2026-12-09, chưa có quyết định).
- Tên thư mục làm việc `document-manager` khác tên dự án/remote `document-papper` — chỉ là tên thư mục cục bộ.
- Dòng ghi `dang-lam.md` mục DEV-145 nói "5 route `/api/signatures`" nhưng source (`routes/signatures/signature.routes.ts`) có **6 route** (thêm `GET /selectable`). Tài liệu mới ghi 6; dòng cũ trong `dang-lam.md` và `DEV-145.md` giữ nguyên — nên sửa nếu muốn nhất quán.
- Không đổi bất kỳ QUY TẮC hành vi nào trong CLAUDE.md/SKILL.md (chỉ sửa mốc, con số và danh sách).
- Toàn bộ thay đổi của audit này CHƯA commit (user chưa yêu cầu), nằm chung lô chưa commit với DEV-142→146 / FE-59→73.

## Ghi nhận khi audit
- `backend/scripts/` bị `backend/.gitignore` (`scripts/*`), chỉ 4 file được theo dõi → `seed-signature-permissions.ts`, `backfill-document-signatures.ts` KHÔNG nằm trong git (đúng như các script DEV-133). Không có cách khôi phục từ git nếu mất.
- Lần sau: nhắc lại cơ chế đã ghi ở `audit-rulebook-2026-12-09.md` — khi thêm module/đổi số model, sửa NGAY CLAUDE.md §4 (dòng §36), `MODULE_EXTENSION_RULE.md`, `32_PROJECT_FEATURE_GUIDE.md`, `04_DATABASE_ANALYSIS.md` trong cùng task. Lần này task chữ ký làm đúng 1/4 (chỉ `MODULE_EXTENSION_RULE.md`).
