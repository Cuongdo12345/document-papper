# Audit rulebook 2026-12-09 (DEV-141 / FE-59)

**Lý do:** dòng đầu CLAUDE.md bắt audit khi task mới nhất lệch quá ~15 task so với mốc DEV-120 / FE-45; thực tế đã lệch 21 DEV / 14 FE. User yêu cầu audit ("Rulebook lệch bạn rà soát và audit lại").

## Đối chiếu với source — KHỚP (không phải sửa)
- §1: remote `origin` = `https://github.com/Cuongdo12345/document-papper.git`.
- §9: `docs/development/tasks/` DEV-001→141 liền số (không thiếu 118→141); `docs/frontend/tasks/` FE-44→59 liền số; chỉ 2 hậu tố chữ `DEV-001A`, `DEV-009A`; `docs/tasks/` legacy vẫn chỉ TASK-001/002.
- §36: 15 thư mục / 37 model (đếm trực tiếp `backend/src/models/`), khớp 15 key `moduleDescriptions.ts`; từng model trong danh sách khớp tên file.
- §41: A1→C3 đã xong, NHÓM D chưa làm — đúng.
- Đường dẫn: mọi file/thư mục nêu trong CLAUDE.md, SKILL.md, `docs/rules/*` đều tồn tại (ngoại lệ có chủ đích: `06_FRONTEND_ANALYSIS.md` — đã ghi rõ không tồn tại; `FE-XX` là mẫu).
- Lệnh §28: backend `build`/`test`/`test:e2e`, frontend `build`/`typecheck`/`lint`/`test`/`test:visual`/`test:roles` đều có trong `package.json`.
- CLAUDE.md 553 dòng (trần 600, §42).

## LỆCH — đã sửa
| Chỗ | Lệch | Sửa |
|---|---|---|
| CLAUDE.md dòng đầu, SKILL.md dòng đầu | mốc rà soát DEV-120/FE-45 | → DEV-141/FE-59 (2026-12-09) + tóm tắt kết quả |
| CLAUDE.md §4 bảng (dòng "§36"), `MODULE_EXTENSION_RULE.md` | còn ghi "14 domain / 34 model" dù thực tế 15/37 (DEV-133 thêm `supplierStatements`, chỉ sửa ở dòng đầu CLAUDE.md và 1 dòng trong danh sách) | → 15 domain / 37 model |
| CLAUDE.md §30 | "~1500 dòng" cho SESSION_HANDOFF | → ~1600 (thực tế 1590+) |
| `KNOWLEDGE_BASE_MAP.md` | thiếu `dang-lam.md`, `ghi-chu/`, CI; `ui-redesign/` thiếu mẫu bảng; không nói `DEV-133-hidden-ids.json` trong thư mục task không phải task | đã thêm |
| `32_PROJECT_FEATURE_GUIDE.md` ("SỐNG", §36 bước 8 bắt cập nhật) | đứng yên từ FE-45: không có module Bảng kê công nợ; Documents thiếu giấy tờ theo mẫu; ghi 34 model / 14 thư mục / 16 feature | thêm mục Bảng kê công nợ + đoạn giấy tờ; 37 model / 15 thư mục / 17 feature |
| `00_PROJECT_MEMORY.md` | dừng ở DEV-133 | thêm DEV-134→141 |
| `FRONTEND_MEMORY.md` | thiếu FE-54, 55, 58, 59 | đã thêm |

## KHÔNG sửa (để user quyết)
- Tên thư mục làm việc `document-manager` khác tên dự án/remote `document-papper` — chỉ là tên thư mục cục bộ, không ảnh hưởng.
- `.scratch/analysis-casefile.html` đang được git theo dõi, không thuộc rulebook — xem có cần giữ không.
- Không đổi bất kỳ QUY TẮC hành vi nào trong CLAUDE.md/SKILL.md (chỉ sửa mốc, con số và danh sách).

## Cơ chế để lần sau không lệch lại
Lệch xảy ra vì mỗi task chỉ cập nhật `dang-lam.md` + `SESSION_HANDOFF.md` + file task, còn `32_PROJECT_FEATURE_GUIDE.md`, PROJECT_MEMORY/FRONTEND_MEMORY và các con số "N domain" chỉ cập nhật rải rác. Khi thêm module/đổi số model: sửa NGAY `MODULE_EXTENSION_RULE.md` (con số + danh sách), `32_PROJECT_FEATURE_GUIDE.md` và dòng đầu CLAUDE.md trong cùng task (đã là §36 bước 8–10, nhưng bị bỏ sót ở DEV-130/133).
