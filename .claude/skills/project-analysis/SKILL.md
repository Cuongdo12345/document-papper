---
name: project-analysis
description: Quy tắc và workflow làm việc với dự án Document Papper (backend Express/Mongoose/zod + frontend React) sau khi đã hoàn thành phân tích Phase 01–13. Dùng cho mọi task code, sửa lỗi, review, test, đồng bộ tài liệu và bàn giao phiên. Đọc đúng tài liệu cần thiết, xác minh source, không phân tích lại 13 phase.
---

# SKILL V4 — PROJECT KNOWLEDGE & DEVELOPMENT

> **Rulebook đã rà soát khớp thực tế project đến: `DEV-158` / `FE-82` (2026-12-14; lần trước: `DEV-146` / `FE-73`, 2026-12-13; `DEV-141` / `FE-59`, 2026-12-09; `DEV-120` / `FE-45`, 2026-10-10; `DEV-099` / `FE-40`, 2026-09-30; `DEV-056` / `FE-16`, 2026-09-16).** Nếu task mới nhất lệch quá ~15 task so với mốc này, DỪNG, báo user và audit lại bản đồ ở §3 + `docs/rules/KNOWLEDGE_BASE_MAP.md` + `CLAUDE.md` §30 trước khi tin tuyệt đối. Marker này và marker ở `CLAUDE.md` dòng 3 phải luôn khớp nhau (script ở §9 kiểm).

Phân vai: `CLAUDE.md` = luật · `SKILL.md` (file này) = quy trình làm việc · `docs/00_PROJECT_MEMORY.md` = kiến thức · `docs/SESSION_HANDOFF.md` = trạng thái hiện tại. Không sao chép nội dung giữa bốn nơi; chỉ trỏ tới nhau.

## 1. MỤC ĐÍCH

Dự án đã hoàn thành Phase 01 → 13; Claude KHÔNG tự phân tích lại. Mục tiêu: dùng lại knowledge đã có, chỉ đọc tài liệu liên quan, xác minh source khi cần, làm theo quy trình, giữ source/API/DB/security/tài liệu nhất quán, tiết kiệm token.

## 2. THỨ TỰ NGUỒN SỰ THẬT

Bản chính: `CLAUDE.md` §3. Cốt lõi: source hiện tại > cấu hình > test > định nghĩa API/DB > tài liệu hiện hành > phân tích lịch sử > comment > giả định. Tài liệu cũ mâu thuẫn source → kiểm tra source, đánh dấu OUTDATED, cập nhật tài liệu; không âm thầm coi phase cũ là hiện trạng.

## 3. BẢN ĐỒ LIÊN KẾT — chủ đề → bản chính

Skill này KHÔNG nhắc lại nội dung các mục dưới đây; cần chủ đề nào thì mở đúng chỗ.

| Chủ đề | Bản chính |
|---|---|
| Cây tài liệu, PROJECT_MEMORY, 13 phase lịch sử, Phase 14–19, technology stack | `docs/rules/KNOWLEDGE_BASE_MAP.md` (§4/5/6/31/37) |
| Impact analysis, Document domain, backend, DB, API, OpenAPI, business logic, upload/export, security, error, dependency | `docs/rules/ENGINEERING_CHECKLISTS.md` (§10/13–17/19/22–25) |
| Frontend/UI, contract frontend ↔ backend | `docs/rules/FRONTEND_UI_RULES.md` (§20/21) |
| Danh sách domain + checklist thêm module mới | `docs/rules/MODULE_EXTENSION_RULE.md` (§36) |
| Chuẩn bằng chứng, độ tin cậy `HIGH/MEDIUM/LOW`, vai trò, quy tắc cuối | `docs/rules/EVIDENCE_AND_QUALITY.md` (§33–35/38–40) |
| Mẫu `SESSION_HANDOFF.md` | `docs/rules/SESSION_HANDOFF_TEMPLATE.md`, `CLAUDE.md` §30 |
| Authentication/RBAC + route mới phải có permission | `CLAUDE.md` §18 (tóm tắt ở §7 dưới) |
| Test | `CLAUDE.md` §28 (lệnh thật ở §6 dưới) |
| Git | `CLAUDE.md` §27 |
| Không refactor mù | `CLAUDE.md` §26 |
| Definition of Done (= quality gate) | `CLAUDE.md` §32 |
| Đồng bộ tài liệu | `CLAUDE.md` §29 (bảng ánh xạ ở §9 dưới) |
| Ghi chú + việc đang làm | `CLAUDE.md` §43: `dang-lam.md`, `ghi-chu/muc-luc.md` |
| Roadmap tính năng (A1→C3 xong, còn NHÓM D) | đầu `docs/development/FEATURE_DEVELOPMENT_ROADMAP.md` |
| Review module / review toàn cục (kiểm soát token) | `docs/rules/REVIEW_TOKEN_CONTROL.md` |

Điểm vào: `docs/00_PROJECT_MEMORY.md` (index, KHÔNG phải bản sao các analysis doc), `docs/frontend/FRONTEND_MEMORY.md` (frontend), `docs/SESSION_HANDOFF.md` (trạng thái). `docs/06_FRONTEND_ANALYSIS.md` KHÔNG tồn tại (đã thay bằng `docs/frontend/`). Task thật: `docs/development/tasks/DEV-XXX.md`, `docs/frontend/tasks/FE-XX.md` (`docs/tasks/` là LEGACY). Tạo thư mục/file doc cấp cao mới → thêm con trỏ vào `KNOWLEDGE_BASE_MAP.md` (không thêm ở đây).

## 4. ĐẦU PHIÊN MỚI

1. Đọc `CLAUDE.md` (tự nạp), `dang-lam.md`, `ghi-chu/muc-luc.md` (chỉ mở ghi chú liên quan).
2. Đọc `docs/00_PROJECT_MEMORY.md` (+ `FRONTEND_MEMORY.md` nếu đụng frontend).
3. Đọc phần "Task hiện tại / Next Task" của `docs/SESSION_HANDOFF.md` — file rất dài: Grep rồi Read có `offset`/`limit`, KHÔNG đọc cả file.
4. Xác định task, đọc 1–3 doc liên quan, rồi mới đọc source cần thiết.

Không dựng lại knowledge từ lịch sử hội thoại nếu docs đã có. Không chạy lại Phase 01 → 13 trừ khi user yêu cầu rõ.

## 5. TIẾT KIỆM TOKEN

Không: đọc cả repo; đọc lại 13 phase mỗi task; mở file "để tham khảo"; dump file lớn; phân tích frontend khi task chỉ backend (và ngược lại); đọc cả Swagger khi chỉ sửa một endpoint; audit ngoài scope.

Thứ tự đọc: `PROJECT_MEMORY` → task → 1–3 analysis doc → source trực tiếp → dependency cần thiết. Source: Route → Controller → Service → Model → Dependency; file lớn thì tìm symbol trước, đọc vùng liên quan. OpenAPI: `backend/src/docs/openAPI.yaml` (LF, đọc bằng `yamljs`, 3 e2e spec đọc nó) — chỉ tìm endpoint cần. SKILL.md là rulebook, không đọc lại sau mỗi bước.

## 6. WORKFLOW VÀ LỆNH THẬT

- **Task nhỏ:** hiểu → làm → test → review.
- **Task vừa/lớn:** hiểu → xác minh → kế hoạch → làm → test → review → tài liệu.
- **Rủi ro cao:** như trên nhưng CHỜ USER DUYỆT sau kế hoạch.
- Task quan trọng ghi ở `DEV-XXX.md` / `FE-XX.md` (`TODO → ANALYZING → PLANNED → IN_PROGRESS → TESTING → REVIEW → DONE` hoặc `BLOCKED`); phần phân tích nêu: requirement, module, file, dependency, API/DB/RBAC/frontend impact, test, rủi ro, kế hoạch. Không sửa code khi đang lập kế hoạch nếu user chưa yêu cầu. Không tự chuyển sang task khác.

Lệnh test/build (lấy từ `package.json`, không bịa):

| Việc | Lệnh (chạy trong thư mục tương ứng) |
|---|---|
| Backend type check | `cd backend && npx tsc --noEmit` |
| Backend build | `cd backend && npm run build` |
| Backend unit | `cd backend && npx jest` |
| Backend e2e (supertest + MongoDB in-memory) | `cd backend && npx jest --config jest.e2e.config.js [file]` |
| Frontend build (**bắt buộc nếu đổi bất kỳ gì trong `frontend/`**) | `cd frontend && npm run build` |
| Frontend unit | `cd frontend && npx vitest run` |
| Frontend lint | `cd frontend && npm run lint` (oxlint) |
| Frontend Playwright | `npm run test:visual`, `npm run test:roles` |

Không nói "đã test" nếu chưa chạy; không skip/disable test đang fail. Xoá spec/ảnh/file tạm do mình tạo (hook `Stop`/`SessionEnd` chỉ dọn DB tạm `mongo-mem-*`).

## 7. QUY TẮC TRIỂN KHAI

Chỉ sửa phạm vi cần thiết; giữ behavior ngoài scope; dùng kiến trúc/utility/component hiện có; không thêm dependency thừa; không đổi API contract hay business rule khi chưa được yêu cầu; không bỏ validation; không làm yếu authn/authz. Nhỏ → dễ review → test được → hoàn tác được.

**An toàn cốt lõi (tóm tắt, bản chính ở `CLAUDE.md`):**
- Authenticated ≠ Authorized. Route/tính năng MỚI có ý nghĩa bảo mật PHẢI: (1) có middleware permission riêng, không kế thừa ngầm; (2) nêu permission nào, file:dòng nào; (3) verify bằng user KHÔNG có quyền → 401/403 (e2e thật). Thiếu 3 việc này thì "Security impact đã xét" không tính là đủ.
- Không commit/push/reset/force push/xoá untracked khi user chưa cho phép.
- Sửa `frontend/` thì phải `npm run build`.

**Quy tắc làm việc user đã chốt qua các task (cũ chưa nằm trong CLAUDE.md; nếu user bỏ thì xoá ở đây):**
- **Ghi DB (kể cả DB dev) cần user duyệt rõ**, không chỉ thao tác destructive: viết script mặc định chế độ xem trước, chỉ ghi khi `--apply`, backup trước; báo cáo nêu rõ đã ghi gì. `backend/scripts/` bị git bỏ qua (chỉ vài file được theo dõi) nên script ở đó không có lịch sử git — không dùng pipeline văn bản PowerShell để sửa chúng.
- **Quyền (permission) mới:** thêm vào constant + `rolePermission.map.ts` là chưa đủ — phải seed catalog `Permission` và gán role trên DB dev (sau khi user duyệt), và nhắc production chạy lệnh seed `--apply` tương ứng.
- **Field mới có `default` trong schema:** Mongoose không áp default cho document cũ; cần migration backfill (sau khi user duyệt) và kiểm trên dữ liệu thật có sẵn.
- **Làm theo đợt:** các chuỗi việc nhiều đợt (như DEV-147) — xong mỗi đợt thì dừng, báo cáo, chờ user cho đợt tiếp; cập nhật `SESSION_HANDOFF.md` từng đợt.
- Câu hỏi thiết kế user chưa trả lời: chọn mặc định bảo thủ, ghi rõ trong file task để user đổi được.

## 8. CODE REVIEW TRƯỚC KHI XONG

Xem `git diff` và tìm: thay đổi không liên quan, debug code, `console.log` thừa, secret cứng, dead code, đổi API/behavior ngoài ý muốn. Rà: correctness, scope, kiến trúc, security, performance, error handling, validation, tương thích API, ảnh hưởng DB, test, tài liệu.

## 9. ĐỒNG BỘ TÀI LIỆU

Chỉ cập nhật khi implementation làm đổi kiến thức project, không dựa assumption.

| Thay đổi | Tài liệu |
|---|---|
| Kiến trúc | `02_ARCHITECTURE.md` |
| Backend | `03_BACKEND_ANALYSIS.md` |
| Database | `04_DATABASE_ANALYSIS.md` |
| API | `05_API_ANALYSIS.md` + `backend/src/docs/openAPI.yaml` |
| Auth/RBAC | `07_AUTH_RBAC_ANALYSIS.md` |
| Business rule | `08_BUSINESS_LOGIC.md` |
| Security | `09_SECURITY_ANALYSIS.md` |
| Performance | `10_PERFORMANCE_ANALYSIS.md` |
| Trạng thái lớn | `00_PROJECT_MEMORY.md` (+ `docs/frontend/FRONTEND_MEMORY.md` nếu là frontend) |
| Mỗi task | file `DEV-XXX.md`/`FE-XX.md` + dòng con trỏ ở `SESSION_HANDOFF.md` + `dang-lam.md` |

Cập nhật `SESSION_HANDOFF.md` sau MỌI task (kể cả task xong gọn trong một phiên); `Exact Next Action` phải là hành động cụ thể. Áp dụng cả cho `CLAUDE.md`/`SKILL.md`: thấy rule mô tả sai thực tế → nêu ngay, không tự sửa khi chưa được user xác nhận.

**Kiểm liên kết rulebook:** sau khi sửa `CLAUDE.md`, `SKILL.md` hoặc `docs/rules/*.md` chạy `node .claude/tools/check-rulebook-links.mjs` (kiểm đường dẫn, các §, marker, trần 600 dòng). Hook trong `.claude/settings.local.json` tự chạy khi sửa các file đó (lỗi → báo ngay cho Claude) và ở đầu phiên (chỉ lên tiếng khi có lỗi hoặc marker lệch ≥ 10 task). Chi tiết: `ghi-chu/kiem-tra-lien-ket-rulebook.md`.

## 10. ĐỊNH DẠNG TRẢ LỜI

Trả lời bằng tiếng Việt. Phân tích: Hiểu yêu cầu → Evidence → Findings → Risks → Recommendation. Triển khai: Plan → Changes → Tests → Review → Documentation → Remaining Issues. Báo cáo xong: task, file đã đổi, test thật đã chạy (kèm số), điều cần lưu ý, việc còn lại. Finding quan trọng = FILE + FUNCTION + HÀNH VI QUAN SÁT ĐƯỢC + Confidence; phân biệt FACT / INFERENCE / UNKNOWN.

## 11. QUY TẮC CUỐI

Sau Phase 13: KHÔNG re-analyze 01 → 13. Mỗi task: `MEMORY → DOC LIÊN QUAN → SOURCE ĐÍCH → KẾ HOẠCH → CODE → TEST → REVIEW → ĐỒNG BỘ DOC`. Không đọc nhiều hơn cần thiết, không sửa ngoài scope, không claim điều chưa verify. Mục tiêu: hiểu project nhanh, dùng lại knowledge cũ, tốn ít token, phát triển an toàn.
