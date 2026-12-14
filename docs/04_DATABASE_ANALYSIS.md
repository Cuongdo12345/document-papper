# 04 — DATABASE ANALYSIS

> Phase: 04 — Database Analysis
Phạm vi: CHỈ database + data access layer (schema/field chi tiết, quan hệ, index, CRUD, query pattern, transaction, data integrity). Không phân tích lại Backend chung (đã ở Phase 03), không phân tích API inventory đầy đủ (Phase 05).
Nguồn: source code thực tế tại commit `f4ce8e9` (branch `main`), re-clone xác nhận khớp commit với `00_PROJECT_MEMORY.md`.
Quy ước: **CONFIRMED** = có evidence trực tiếp trong source. **INFERRED** = suy luận hợp lý từ evidence nhưng chưa xác nhận trực tiếp. **UNKNOWN** = chưa đủ evidence. **OBSERVED** = hành vi đọc được từ code. **POTENTIAL RISK** = rủi ro suy ra từ cấu trúc, chưa benchmark.
**[CẬP NHẬT DEV-071, 2026-09-21]** Phase 04 gốc (dưới đây) dừng ở 21 model, đã lỗi thời từ `DEV-057`→`070`
(Vendors/Contracts, Vật tư tiêu hao, Xuất PDF, Lịch sử phiên bản tài liệu, Lịch bảo trì chủ động, 2FA).
Đã bổ sung 10 model còn thiếu ở mục 4.22→4.31 (KHÔNG đổi số thứ tự phần gốc, KHÔNG viết lại file mới) +
cập nhật số liệu tổng (model count, index summary, relationships) ở các mục liên quan — xem
`docs/development/tasks/DEV-071.md` để biết đầy đủ những gì đã sửa.
> 

> **[CẬP NHẬT 2026-10-23, đồng bộ với DEV-111→120 / commit `a7bed0d`]** Sau khi tách module Tài sản thành
Thiết bị CNTT / Thiết bị y tế: (1) số model thật là **34** (31 + `ItDeviceProfile` + `SoftwareLicense` + `OperatorCertificate`;
`OperatorCertificate` — DEV-077 — trước đây CHƯA có mục riêng, nay bổ sung ở 4.34); (2) `Asset` vẫn là MỘT collection duy nhất,
phân loại bằng `Asset.assetType` (`IT` | `MEDICAL`, mục 4.13) — KHÔNG tách collection vật lý; (3) quyền `ASSET_*` / `ASSET_CATEGORY_*`
đã bị gỡ (DEV-120), thay bằng `IT_ASSET_*` / `MEDICAL_ASSET_*`; route `/api/assets*` cũ đã gỡ (trừ `lookup-options`). Các số liệu “31 model”
ở những mục dưới được giữ nguyên làm lịch sử và có chú thích ngay tại chỗ.
> 

---

## 1. Database Overview

- Engine: **MongoDB**, 1 database duy nhất, không sharding, không read replica riêng trong code (CONFIRMED, khớp Phase 02).
- ODM: **Mongoose** (`mongoose: ^9.1.5`).
- **[CẬP NHẬT 2026-12-13] Nay 38 model** (16 thư mục domain; thêm `SupplierStatement*` ×3 ở DEV-133 và `Signature` ở DEV-145 — xem mục 4.35→4.38). **34 model** (**[CẬP NHẬT 2026-10-23]** trước đó ghi 31; thêm `ItDeviceProfile`, `SoftwareLicense`, `OperatorCertificate`) — dòng cũ: **31 model** (CẬP NHẬT DEV-071, 2026-09-21 — trước đó tài liệu ghi “21 model”, đã lỗi thời kể từ
`DEV-057`→`070`, xem cảnh báo đầu Mục 4), tổ chức theo domain trong `backend/src/models/`.
- `autoIndex: true` được set tường minh trong `mongoOptions` (`database.ts`) — Mongoose tự đồng bộ toàn bộ index khai báo trong schema lên MongoDB mỗi khi app khởi động (không tắt ở production trong code hiện tại, dù comment ghi nhận “prod có thể tắt”) — **CONFIRMED**: ở production hiện tại, index vẫn được tự động tạo/đồng bộ lúc `connectDB()` chạy.

---

## 2. Database Technology

| Thành phần | Giá trị | Nguồn |
| --- | --- | --- |
| Engine | MongoDB (version không xác định trong code — không có pin version driver cụ thể ngoài `mongoose: ^9.1.5`) | `backend/package.json` |
| ODM | Mongoose 9.x | `package.json` |
| Driver | MongoDB Node driver (bundled qua Mongoose, không cấu hình driver riêng) | — |
| Kết nối | `mongoose.connect(MONGO_URI, mongoOptions)` | `backend/src/config/database/database.ts` |
| File kết nối chính | `backend/src/config/database/database.ts` — hàm `connectDB()` | CONFIRMED |
| File phụ trợ kết nối | `database.events.ts` (log connected/error/disconnected/reconnected), `database.shutdown.ts` (đóng kết nối khi `SIGINT`/`SIGTERM`, flush performance buffer trước khi đóng), `mongo.logger.ts` (**DEAD CODE** — `registerMongoLogger()` không được gọi ở đâu, đã ghi nhận Phase 03) | CONFIRMED |

### 2.1 Connection lifecycle (CONFIRMED, đọc trực tiếp `database.ts`)

1. Đọc `MONGO_URI` từ env — nếu thiếu, `throw new Error(...)` ngay khi module được import (trước cả khi `connectDB()` được gọi) — fail-fast ở mức module-load.
2. `mongoose.set("strictQuery", false)`.
3. `mongoose.connect(MONGO_URI, mongoOptions)`:
    - `autoIndex: true`
    - `maxPoolSize`: env `MONGO_MAX_POOL_SIZE`, default `20`
    - `minPoolSize`: env `MONGO_MIN_POOL_SIZE`, default `2`
    - `serverSelectionTimeoutMS: 5000`
    - `socketTimeoutMS: 45000`
4. Nếu `connect()` lỗi → `console.error` + `setTimeout(connectDB, 5000)` — **tự retry vô hạn, không giới hạn số lần**, không có backoff tăng dần (luôn đúng 5s).
5. Có 1 khối ~40 dòng code phiên bản cũ bị comment nguyên khối ở đầu file (đã ghi nhận Phase 03, không lặp lại).

### 2.2 Options KHÔNG được cấu hình (OBSERVED, không suy diễn thêm)

- Không có `readPreference` tuỳ chỉnh (dùng mặc định driver: `primary`).
- Không có `writeConcern`/`readConcern` tường minh (dùng mặc định MongoDB, thường `w:1` cho standalone/không chỉ định).
- Không có `retryWrites`/`retryReads` tường minh trong `mongoOptions` (driver mới mặc định `retryWrites: true`, nhưng không được set tường minh trong code — phụ thuộc default của driver version đang dùng).

---

## 3. Connection Architecture

```
server.ts
  → dotenv.config()
  → validate PORT, MONGO_URI (throw nếu thiếu)
  → connectDB()                         (database.ts — mongoose.connect, retry 5s nếu lỗi)
  → registerMongoEvents()               (database.events.ts — log connected/error/disconnected/reconnected)
  → registerMongoShutdown()             (database.shutdown.ts — đóng khi SIGINT/SIGTERM, flush performance buffer)
  → registerCronJobs()                  (chạy SAU khi DB kết nối — cron cần query DB ngay)
  → http.createServer(app).listen(PORT)
```

- 1 connection pool dùng chung cho toàn bộ 34 model **[CẬP NHẬT 2026-10-23, trước ghi 31; nay 38 — 2026-12-13]**, toàn bộ request (khớp kiến trúc monolith đã ghi nhận Phase 02).
- Không có multi-tenant / multi-database routing trong code.

---

## 4. Models — Chi tiết đầy đủ (38 model — [CẬP NHẬT 2026-12-13] thêm 4.38 domain `signatures` (DEV-145); 37 model — [CẬP NHẬT 2026-12-05] thêm 4.35→4.37 domain `supplierStatements` (DEV-133); [2026-10-23] trước ghi 31; 4.32→4.34 là phần bổ sung sau tách module Tài sản)

> Ký hiệu: 🔑 = unique, 📇 = có index field-level, 🔗 = reference (ObjectId), ⏱ = TTL index.
> 

> **[CẬP NHẬT DEV-071, 2026-09-21]** Bản Phase 04 gốc chỉ liệt kê 21 model (4.1→4.21 bên dưới, giữ nguyên
KHÔNG đổi số thứ tự — mọi tham chiếu “mục 4.X” ở các phần khác của tài liệu này vẫn đúng). Từ
`DEV-057`→`070` (Vendors/Contracts, Vật tư tiêu hao, Xuất PDF, Lịch sử phiên bản tài liệu, Lịch bảo trì
chủ động, 2FA) đã thêm **10 model MỚI**, được bổ sung ở 4.22→4.31 bên dưới theo ĐÚNG format/evidence
style (CONFIRMED/INFERRED/UNKNOWN) của phần gốc:
`AssetMaintenancePlan`, `Vendor`, `Contract`, `ConsumableCategory`, `ConsumableItem`,
`ConsumableRequest`, `ConsumableTransaction`, `TwoFactorOtp`, `DocumentPdfExport`, `DocumentVersion`.
Tổng 21+10 = **31 model**, khớp đúng số file thật trong `backend/src/models/` (đếm trực tiếp, loại trừ
`notifications/notification.types.ts` — file type definition thuần, KHÔNG export Mongoose model).
> 

### 4.1 `User` (`models/users/user.model.ts`)

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `username` | String | ✅ | — | 🔑 unique, trim |
| `password` | String | ✅ | — | `select: false` — không bao giờ trả về mặc định, phải `.select("+password")` tường minh |
| `fullName` | String | ✅ | — |  |
| `email` | String | ❌ | — | 🔑 unique + `sparse: true` (cho phép nhiều user thiếu email cùng lúc, chỉ chặn trùng khi 2 user CÙNG có email); `lowercase`, `trim`. Comment xác nhận đây là field MỚI thêm (migration), user cũ có thể chưa có email → không dùng được quên mật khẩu tới khi cập nhật |
| `role` | ObjectId 🔗 `Role` | ✅ | — |  |
| `extraPermissions` | ObjectId[] 🔗 `Permission` | ❌ | `[]` | override cộng thêm quyền |
| `denyPermissions` | ObjectId[] 🔗 `Permission` | ❌ | `[]` | override chặn quyền |
| `department` | ObjectId 🔗 `Department` | ❌ | — |  |
| `isActive` | Boolean | ❌ | `true` |  |
| `createdAt`/`updatedAt` | Date | — | `Date.now` + `timestamps:true` | khai 2 lần (thủ công + `timestamps`) nhưng không mâu thuẫn |

**Index**: `{department:1}`, `{role:1}`, `{isActive:1}`, `{isActive:1, role:1, department:1, createdAt:-1}` (compound filter+pagination), `{username:"text"}`. Không có middleware/hook (pre/post save) trong file này.

### 4.2 `UserAudit` (`models/users/userAudit.model.ts`)

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `user` | ObjectId 🔗 `User` | ❌ |  |
| `action` | String enum | ✅ | `CREATE, UPDATE, DISABLE, RESTORE, LOGIN, LOGOUT, RESET_PASSWORD, CHANGE_PASSWORD, FORGOT_PASSWORD, AUDIT_DASHBOARD_VIEW, ADMIN_BYPASS, VIEW_DETAIL, DELETE, REGISTER, ASSIGN_ROLE` |
| `performedBy` | ObjectId 🔗 `User` | ❌ |  |
| `note` | String | ❌ |  |

`timestamps: {createdAt:true, updatedAt:false}` — append-only log, không cần `updatedAt`.
**Index**: `{user:1, createdAt:-1}`, `{performedBy:1, createdAt:-1}`, `{action:1, createdAt:-1}`, `{createdAt:-1}` — thiết kế lại có chủ đích để khớp pattern query thực tế (lọc 1 field + sort `createdAt`, tránh in-memory sort), comment tự ghi nhận đây là bản sửa từ 1 compound-index 4-field cũ kém hiệu quả hơn.

### 4.3 `RefreshToken` (`models/auth/refreshToken.model.ts`)

| Field | Type | Required | Default |
| --- | --- | --- | --- |
| `user` | ObjectId 🔗 `User` | ✅ | — |
| `token` | String | ✅ | — |
| `expiresAt` | Date | ✅ | — |
| `revoked` | Boolean | ❌ | `false` |

**Index** [CẬP NHẬT 2026-09-30 — mô tả gốc “KHÔNG có index nào ngoài `_id`” đã lỗi thời từ DEV-069/070]: `{user:1, revoked:1, createdAt:-1}`, `{revoked:1, expiresAt:1, createdAt:-1}`, và ⏱ TTL `{expiresAt:1}` với `expireAfterSeconds:0` (BR-13/DEV-110 — tự xoá token đúng lúc hết hạn; trước đó 520/526 token hết hạn nằm mãi trong DB). **Vẫn KHÔNG có index trên `token`** dù `refresh()`/`logout()` query theo `token` — user chọn chỉ ghi nhận (TTL giữ collection nhỏ). Xem mục 9.

### 4.4 `PasswordResetToken` (`models/auth/passwordResetToken.model.ts`)

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `user` | ObjectId 🔗 `User` | ✅ | — | `index: true` (field-level) |
| `token` | String | ✅ | — | (đã lưu dạng hash, không lưu token thô — theo Phase 03) |
| `expiresAt` | Date | ✅ | — |  |
| `used` | Boolean | ❌ | `false` |  |

**Index**: `{expiresAt:1}` với `expireAfterSeconds:0` (⏱ TTL — tự xoá đúng thời điểm `expiresAt`), `{token:1}` unique, `{user:1, createdAt:-1}` (dùng cho rate-limit count + xoá token cũ). Comment trong code tự giải thích rõ lý do từng index (khớp evidence với query thực tế ở `auths.service.ts`).

### 4.5 `Role` (`models/rbac/role.model.ts`)

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `name` | String | ✅ | 🔑 unique |
| `permissions` | ObjectId[] 🔗 `Permission` | ❌ |  |

**Index: KHÔNG có index bổ sung** ngoài unique tự động trên `name`. Không có index hỗ trợ `Role.exists({permissions: id})` (dùng trong guard xoá Permission) hay `Role.find({name: {$in:[...]}})` (dùng khi tạo WorkflowTemplate) ngoài `_id`/`name` — truy vấn theo `permissions` (mảng) sẽ collection-scan nếu bảng Role lớn (POTENTIAL RISK — thực tế số lượng Role trong 1 hệ thống nội bộ thường nhỏ, rủi ro thấp).

### 4.6 `Permission` (`models/rbac/permission.model.ts`)

| Field | Type | Required |
| --- | --- | --- |
| `name` | String | ✅ (🔑 unique) |
| `resource` | String | ✅ |
| `action` | String | ✅ |
| `description` | String | ❌ |

**Index: KHÔNG có index bổ sung** ngoài unique trên `name`. Không index trên `resource`/`action` dù các field này có ngữ nghĩa lookup rõ ràng (UNKNOWN liệu có query theo 2 field này ở đâu — cần grep thêm nếu cần).

### 4.7 `Policy` (`models/rbac/policy.model.ts`) — ABAC

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `name` | String | ✅ | không unique |
| `resource` | String | ✅ |  |
| `action` | String | ✅ |  |
| `condition` | String | ✅ | biểu thức điều kiện, được đánh giá qua `Policycondition.evaluator.ts` (không dùng `eval` trực tiếp — theo Phase 02) |

**Index: KHÔNG có index nào** ngoài `_id`. Đây là điểm đáng chú ý: `authorizePermission.middleware.ts` query `Policy.find({resource, action})` ở **mỗi lần fallback ABAC** (tức là mỗi request rơi vào nhánh RBAC fail nhưng có bật `enablePolicies`) — không có index nào hỗ trợ filter này → **POTENTIAL RISK**, mức độ phụ thuộc vào số lượng Policy thực tế trong hệ thống (nếu ít Policy, rủi ro thấp; MongoDB vẫn scan toàn collection nhỏ rất nhanh).

### 4.8 `Department` (`models/departments/department.model.ts`)

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `code` | String | ✅ | 🔑 unique, `uppercase` |
| `name` | String | ✅ | `trim` |
| `shortName` | String | ❌ | `trim`. [DEV-125, 2026-12-02] Tên viết tắt in trên giấy tờ ("Phòng TCKT"); thiếu thì giấy in `name`. Không cần migration. |
| `aliases` | [String] | ❌ | `default: []`. [DEV-130 đợt 2, 2026-12-04] Tên gọi khác trên bảng kê công nợ nhà cung cấp ("BNCT", "Thu Phí"). Không trùng (không phân biệt hoa/thường, khoảng trắng thừa) giữa các khoa ĐANG HOẠT ĐỘNG — kiểm ở service, KHÔNG unique index (so khớp không phân biệt hoa/thường + mảng rỗng của nhiều khoa sẽ đụng unique multikey). Khoa có sẵn được backfill `[]` bằng `scripts/seed-supplier-statement.ts --apply` (DB dev: 29 khoa backfill, 17 khoa có tên gọi khác, 67 tên). |

Không có index bổ sung ngoài unique `code`. Bảng nhỏ theo bản chất nghiệp vụ (số khoa/phòng cố định) — rủi ro thiếu index thấp (INFERRED từ ngữ cảnh nghiệp vụ, không phải benchmark).

### 4.9 `Document` (`models/documents/document.model.ts`) — model trung tâm

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `documentCode` | String | ❌ (schema) | — | 🔑 unique index riêng; **thực tế luôn được set** qua `generateDocumentCode()` trước khi tạo (xem mục 6.4) — required ở tầng application, không phải schema |
| `category` | String enum | ✅ | — | `PROPOSAL, REPORT, REFERENCE`. [CẬP NHẬT 2026-12-05, DEV-133 đợt 5] Đã bỏ `STATEMENT` (bảng kê công nợ, thêm ở DEV-130 2026-12-04) — bảng kê ở mục 4.35–4.37; 9 bản ghi cũ đã xoá khỏi DB dev (`scripts/cleanup-statement-documents.ts`). Danh sách/dashboard/xuất Excel/xoá theo tháng mặc định vẫn chỉ lấy `OPERATIONAL_DOCUMENT_CATEGORIES`. |
| `subType` | String enum | ✅ | — | `PROPOSE_REPAIR, PROPOSE_INK, PROPOSE_PROCUREMENT, CHECK_DAMAGE, CONFIRM_STATUS, MANUAL` ([DEV-133 đợt 5] bỏ `SUPPLIER_STATEMENT`) |
| `title` | String | ✅ | — |  |
| `isActive` | Boolean | ❌ | `true` | dùng cho soft-delete |
| `department` | ObjectId 🔗 `Department` | ✅ | — |  |
| `createdBy`/`updatedBy`/`deletedBy` | ObjectId 🔗 `User` | ❌ | — |  |
| `deletedAt` | Date | ❌ | `undefined` | soft-delete timestamp |
| `serviceDate` | Date | ❌ | — | `index: true` field-level |
| `actualCost` | Number | ❌ | — |  |
| `workflowInstanceId` | ObjectId 🔗 `WorkflowInstance` | ❌ | — |  |
| `workflowStatus` | String enum | ❌ | `"pending"` | `pending, approved, rejected, cancelled, completed` |
| `relatedAsset` | ObjectId 🔗 `Asset` | ❌ | — | Giai đoạn 3, dùng cho `PROPOSE_REPAIR` và `MANUAL` |
| `referenceTo` | ObjectId[] 🔗 `Document` | ❌ | `[]` | **tự tham chiếu**; validate ở tầng service chỉ cho phép 1 phần tử dù schema là mảng (Phase 03) |
| `meta` | Mixed (`Schema.Types.Mixed`) | ✅ | — | không có schema con cố định — validate shape phụ thuộc hoàn toàn tầng service/DTO, không có ràng buộc DB. [DEV-125] Dạng dùng theo 2 khuôn giấy: giấy đề xuất `{reportingUnit?, items[{deviceName,quantity,note,unitPrice,totalPrice}], totalAmount}`; biên bản `{location?, participants?, inspectedDevices?, inspectionResult, remedy?, repairResult?, items[{description,...}], totalAmount}`. Dạng cũ `{issue}`, `{printerModel}` vẫn đọc được. Chi tiết: `frontend/src/features/documents/utils/documentMeta.ts` |
| `signedBy` | Array `{role, user, signedAt}` | ❌ | — | subdocument nhúng (embedded), không phải collection riêng |
| `createdAt`/`updatedAt` | Date | — | `Date.now()` (⚠️ gọi hàm ngay lúc định nghĩa schema, không phải factory — xem mục 8.3) + `timestamps:true` |  |

**Index** (nhiều nhất trong toàn hệ thống — 8 index):

- `{documentCode:1}` unique
- `{title:"text", documentCode:"text"}`
- `{subType:1, department:1}`
- `{referenceTo:1}`
- `{department:1, subType:1, createdAt:-1}` (list+filter chính)
- `{createdBy:1}`
- `{createdAt:-1}`
- [CẬP NHẬT 2026-09-30, BR-19/DEV-109] index đơn `{referenceTo:1}` đã bỏ vì là tiền tố của index kép này.
- `{referenceTo:1, category:1, isActive:1, createdAt:1}` — comment xác nhận index này **từng bị comment out** và mới được bật lại (P3.1) để tránh collection-scan ở `findReportsByProposal`.
- ~~[DEV-130 đợt 4] `statement_vendor_month_unique` (partial, bảng kê trong `documents`)~~ — **ĐÃ BỎ [DEV-133 đợt 5, 2026-12-05]**: gỡ khỏi model và khỏi DB dev (`scripts/cleanup-statement-documents.ts`); thay bằng `supplier_statement_vendor_month_unique` ở `SupplierStatement` (mục 4.35). Production phải chạy script này khi triển khai.

**`meta.source` của giấy/biên bản tạo từ bảng kê (DEV-133 đợt 4, 2026-12-05):** `{type: "SUPPLIER_STATEMENT", task: "DEV-133", key, origin? (LINE|WRAPPER), lines[{statement, statementCode, line, section, rowNumber, rawDepartment, splitCount, amount}]}` — đánh dấu nguồn để lọc / gỡ đúng nhóm (`scripts/generate-documents-from-statements.ts`).

~~**`meta` của bảng kê công nợ (category `STATEMENT`, DEV-130)**~~ — đã chuyển sang `SupplierStatement`/`SupplierStatementLine` (DEV-133, mục 4.35–4.36); khuôn vẫn kiểm bằng `statementMeta.validator.ts#parseStatementMeta`.

**Không có index trên `isActive` hay `deletedAt` riêng lẻ** — trong khi nhiều query lọc `{isActive:true, deletedAt:null}` (vd dashboard aggregate, xem mục 9.2) — **POTENTIAL RISK**.

### 4.10 `WorkflowTemplate` (`models/documents/workflowTemplate.model.ts`)

| Field | Type | Required | Default |
| --- | --- | --- | --- |
| `name` | String | ✅ | — |
| `steps` | subdocument[] `{stepOrder, name, role}` | — | — |
| `isActive` | Boolean | ❌ | `true` |

`steps[].role` là **String tự do**, không phải ObjectId ref (đã ghi nhận Phase 02 — rủi ro Role đổi tên/xoá làm workflow kẹt).
> **[CẬP NHẬT 2026-12-13, DEV-149]** `steps[]` có thêm `slaDays` (Number, từ B1) và `sameDepartment` (Boolean, mặc định `false`): `true` = chỉ người cùng khoa/phòng với tài liệu mới duyệt/từ chối bước đó (ADMIN duyệt thay). Mẫu có sẵn được gắn cờ cho role `TRUONG_KHOA` bằng `backend/scripts/backfill-workflow-same-department.ts --apply` (DB dev đã chạy: 1 mẫu).
**Index: KHÔNG có index nào** ngoài `_id`.

### 4.11 `WorkflowInstance` (`models/documents/workflowInstance.model.ts`)

| Field | Type | Required | Default |
| --- | --- | --- | --- |
| `documentId` | ObjectId 🔗 `Document` | ❌ | — |
| `templateId` | ObjectId 🔗 `WorkflowTemplate` | ❌ | — |
| `currentStep` | Number | ❌ | `0` |
| `status` | String enum | ❌ | `"pending"` — `pending, approved, rejected, cancelled, completed` |
| `steps` | subdocument[] `{stepOrder, name, role, approvedBy→User, status, comment, approvedAt}` (+ `slaDays`, `slaReminderSentAt`, `slaEscalatedAt`, và từ DEV-149 `sameDepartment` — copy từ mẫu lúc gửi duyệt) | — | — |

**Index: KHÔNG có index nào** ngoài `_id` — **CONFIRMED, đáng chú ý nhất trong toàn bộ phân tích Phase 04**: đây là model bị query thường xuyên nhất theo nghiệp vụ (mỗi lần approve/reject/xem hộp thư chờ duyệt) nhưng không có bất kỳ index nào trên `documentId`, `status`, hay `steps.role`. Xem mục 9.3 (Query Analysis) để biết query cụ thể bị ảnh hưởng.

### 4.12 `Counter` (`models/documents/counter.model.ts`)

| Field | Type | Required | Default |
| --- | --- | --- | --- |
| `key` | String | ✅ | — 🔑 unique |
| `seq` | Number | ❌ | `0` |

`timestamps: false`. Dùng làm bộ sinh số thứ tự atomic cho `documentCode` (xem mục 6.4, 10). Không có field/logic nào khác — model đơn giản nhất trong hệ thống, đúng chủ đích (atomic counter pattern chuẩn của MongoDB).

### 4.13 `Asset` (`models/assets/asset.model.ts`)

> **[CẬP NHẬT 2026-10-23]** Lõi dùng chung của 2 module (Thiết bị CNTT `/api/it-assets`, Thiết bị y tế `/api/medical-assets`). Cùng 1 collection `assets`; ranh giới do `assetType` + service ép (`services/assets/assetType.helper.ts`): truy cập chéo loại trả 404.
> 

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `assetCode` | String | ❌ | — | 🔑 unique + `index:true` |
| `category` | ObjectId 🔗 `AssetCategory` | ✅ | — |  |
| `name` | String | ✅ | — | trim |
| `serialNumber`, `model`, `manufacturer` | String | ❌ | — | trim |
| `department` | ObjectId 🔗 `Department` | ✅ | — |  |
| `assignedTo` | ObjectId 🔗 `User` | ❌ | — |  |
| `location` | String | ❌ | — |  |
| `purchaseDate` | Date | ❌ | — |  |
| `purchasePrice` | Number | ❌ | — | `min:0` |
| `warrantyExpiredAt` | Date | ❌ | — | `index:true` field-level (phục vụ cron cảnh báo bảo hành) |
| `supplier` | String | ❌ | — |  |
| `maintenanceStartedAt`, `warrantyAlertSentAt` | Date | ❌ | — |  |
| `lastInventoryCheckAt`/`lastInventoryCheckBy` | Date / ObjectId 🔗 `User` | ❌ | — | kiểm kê QR |
| `status` | String enum | ❌ | `IN_STOCK` | `IN_STOCK, IN_USE, UNDER_MAINTENANCE, RESERVED, DISPOSED, LOST`; `index:true` field-level |
| `assetType` | String enum `AssetType` | ✅ | — | **[MỚI 2026-10-08, DEV-112]** `IT` / `MEDICAL`, phi chuẩn hoá từ loại của danh mục GỐC, gán ở service (client không gửi được). Dữ liệu cũ gán bằng `scripts/migrate-asset-type.ts` |
| `isActive` | Boolean | ❌ | `true` |  |
| `specs` | Mixed | ❌ | `{}` |  |
| `createdBy`/`updatedBy`/`deletedBy` | ObjectId 🔗 `User` | ❌ | — |  |
| `deletedAt` | Date | ❌ | `undefined` |  |

**Index**: `{department:1, status:1}`, `{category:1, status:1}`, `{assignedTo:1}`, `{name:"text", assetCode:"text", serialNumber:"text"}`, `{assetType:1, status:1, createdAt:-1}` (DEV-112) + field-level (`assetCode` unique, `warrantyExpiredAt`, `status`).

### 4.14 `AssetCategory` (`models/assets/assetCategory.model.ts`)

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `code` | String | ✅ | 🔑 unique (explicit `.index()`, không phải field-level), `uppercase`, `trim` |
| `name` | String | ✅ | trim |
| `parentCategory` | ObjectId 🔗 `AssetCategory` (tự tham chiếu, cây phân cấp) | ❌ |  |
| `defaultWarrantyMonths` | Number | ❌ | `min:0` |
| `assetType` | String enum `AssetType` | ❌ | **[MỚI DEV-112]** CHỈ trên danh mục gốc (nguồn sự thật cho loại tài sản), bắt buộc với gốc mới; con kế thừa. Đổi nhánh/đổi loại bị chặn khi nhánh còn tài sản |
| `isActive` | Boolean | ❌ | default `true` |
| `deletedBy`/`deletedAt` | ObjectId/Date | ❌ | soft-delete |

**Index**: `{code:1}` unique, `{name:"text"}`. Không có index trên `parentCategory` dù đây là quan hệ cây (self-reference) — truy vấn con theo cha (nếu có) sẽ collection-scan (UNKNOWN — chưa xác nhận có query nào thực sự dùng `parentCategory` làm filter).

### 4.15 `MedicalDeviceProfile` (`models/medicalDevices/medicalDeviceProfile.model.ts`, chuyển từ `models/assets/` ở DEV-113)

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `asset` | ObjectId 🔗 `Asset` | ✅ | — |
| `deviceClass` | String enum (`MedicalDeviceClass`) | ✅ | phân loại A/B/C/D theo README |
| `registrationNumber` | String | ❌ | trim |
| `licenseExpiredAt` | Date | ❌ |  |
| `requiresCalibration` | Boolean | ❌ | default `false` |
| `calibrationIntervalMonths` | Number | ❌ | `min:1` |
| `lastCalibrationDate`, `nextCalibrationDueDate`, `calibrationAlertSentAt` | Date | ❌ |  |
| `operatorCertificateRequired` | Boolean | ❌ | default `false` |
| `createdBy`/`updatedBy` | ObjectId 🔗 `User` | ❌ |  |

**Index**: `{asset:1}` unique (**1-1 với Asset ở tầng DB**, đúng thiết kế “mở rộng đồng hành” đã ghi trong comment — không tách collection riêng cho thiết bị y tế), `{requiresCalibration:1, nextCalibrationDueDate:1}` (phục vụ cron cảnh báo kiểm định — comment tự xác nhận mục đích).

### 4.16 `CalibrationRecord` (`models/medicalDevices/calibrationRecord.model.ts`, chuyển từ `models/assets/` ở DEV-113)

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `deviceProfile` | ObjectId 🔗 `MedicalDeviceProfile` | ✅ |  |
| `calibratedAt` | Date | ✅ |  |
| `calibratedBy` | String | ✅ | trim — **lưu tên chuỗi tự do, KHÔNG phải ref tới User/đơn vị kiểm định** |
| `result` | String enum (`CalibrationResult`) | ✅ |  |
| `certificateFileId` | ObjectId 🔗 `Upload` | ❌ | **[SỬA DEV-073, 2026-09-21]** bản gốc ghi sai cả tên field lẫn kiểu (`certificateFileUrl: String`) — phát hiện qua `GET /api/system-design` (đọc thẳng schema thật, không qua doc); field thật là ref `ObjectId` tới `Upload` (mục 4.19), không phải chuỗi URL |
| `nextDueDate` | Date | ✅ |  |
| `recordedBy` | ObjectId 🔗 `User` | ✅ | người ghi nhận trong hệ thống (khác `calibratedBy` — đơn vị/người thực hiện kiểm định thực tế) |

**Index**: `{deviceProfile:1, calibratedAt:-1}` — phục vụ lấy lịch sử theo thiết bị, mới nhất trước.

### 4.17 `AssetAssignmentHistory` (`models/assets/assetAssignmentHistory.model.ts`)

Nhật ký **bất biến (append-only)** — comment tự xác nhận chủ đích: không update/delete.

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `asset` | ObjectId 🔗 `Asset` | ✅ |  |
| `actionType` | String enum | ✅ | `ASSIGN, TRANSFER, RETURN` |
| `fromDepartment`/`toDepartment` | ObjectId 🔗 `Department` | ❌ |  |
| `fromUser`/`toUser` | ObjectId 🔗 `User` | ❌ |  |
| `handedOverBy` | ObjectId 🔗 `User` | ✅ |  |
| `reason` | String | ❌ | trim |
| `effectiveAt` | Date | ✅ | default `Date.now` |

`timestamps: {createdAt:true, updatedAt:false}`.
**Index**: `{asset:1, effectiveAt:-1}`, `{toUser:1}`, `{toDepartment:1}`.

### 4.18 `Notification` (`models/notifications/notification.model.ts` + `notification.types.ts`)

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `recipient` | ObjectId 🔗 `User` | ✅ | — | `~~index:true` field-level~~ — đã bỏ (BR-19/DEV-109), 2 index kép bên dưới đã phủ tiền tố `recipient` |
| `createdBy` | ObjectId 🔗 `User` | ❌ | — | optional vì có thể do cron tạo |
| `type` | String enum (`NotificationType`) | ✅ | — | 11 giá trị, mỗi giá trị khớp 1 trigger cụ thể (comment tự liệt kê, không dùng type “chung chung”) |
| `title`, `message` | String | ✅ | — |  |
| `resourceType` | String enum (`NotificationResourceType`) | ❌ | — | `Document, WorkflowInstance, ImportHistory, Asset` |
| `resourceId` | ObjectId | ❌ | — | **Polymorphic reference thủ công** — không dùng Mongoose `refPath`, không có `ref` tĩnh; populate phải xử lý thủ công ở service (`populateNotificationResource`) — không có ràng buộc DB nào đảm bảo `resourceId` khớp đúng collection của `resourceType` |
| `isRead` | Boolean | ❌ | `false` | `index:true` |
| `readAt` | Date | ❌ | — |  |
| `channelsSent` | String[] enum | ❌ | `[]` |  |
| `priority` | String enum | ❌ | `NORMAL` |  |

**Index**: `{recipient:1, createdAt:-1}`, `{recipient:1, isRead:1, createdAt:-1}` (query chính — 99% traffic theo comment), `{resourceType:1, resourceId:1}`, và ⏱ TTL `{createdAt:1}` 90 ngày (BR-13/DEV-110, 2026-09-30 — tự xoá thông báo cũ).

### 4.19 `Upload` (`models/uploadFiles/upload.model.ts`)

| Field | Type | Default |
| --- | --- | --- |
| `fileName`, `fileUrl`, `mimeType` | String | — |
| `fileSize` | Number | — |
| `storage` | String enum | `"local"` (`local`/`s3`) — **field khai báo hỗ trợ S3 nhưng theo Phase 03, thực tế code chỉ dùng `diskStorage` (local) — giá trị `"s3"` trong enum hiện là dead option, chưa có code nào set/dùng nhánh S3** |
| `uploadedBy` | ObjectId 🔗 `User` | — |
| `isUsed`, `isDeleted` | Boolean | `false` |

**Index: KHÔNG có index nào** ngoài `_id`.

### 4.20 `ApiPerformance` (`models/apiPerformance/apiPerformance.model.ts`)

| Field | Type |
| --- | --- |
| `method`, `endpoint` | String |
| `status` | Number |
| `totalTime` | Number |
| `user` | ObjectId 🔗 `User` |
| `isSlow` | Boolean |

**Index** [CẬP NHẬT 2026-09-30, BR-19/DEV-109: đã bỏ `{createdAt:-1}` thừa — TTL `{createdAt:1}` phục vụ cả lọc khoảng thời gian lẫn sort]: `{endpoint:1}` và ⏱ TTL `{createdAt:1}` với `expireAfterSeconds: 2592000` (30 ngày) — tự động xoá log hiệu năng cũ. Comment tự cảnh báo rủi ro vận hành quan trọng: nếu deploy TTL index này lên collection **đã có sẵn dữ liệu cũ hơn 30 ngày**, MongoDB sẽ xoá NGAY ở lần quét đầu tiên (không đợi đủ 30 ngày nữa) — cần export backup trước nếu cần giữ dữ liệu cũ.
Model có 1 khối code phiên bản trước bị comment nguyên (khai 3 field `dbTime/serviceTime/controllerTime` không bao giờ có dữ liệu thật — đã xoá khỏi bản hiện tại, đúng như Phase 03 không ghi nhận field này).

### 4.21 `ImportHistory` (`models/importAudit/importhistory.model.ts`)

| Field | Type | Required | Default |
| --- | --- | --- | --- |
| `importedBy` | ObjectId 🔗 `User` | ✅ | `index:true` field-level |
| `fileName` | String | ✅ | — |
| `mode` | String enum | ✅ | `dryRun, commit` |
| `status` | String enum | ✅ | `success, partial, failed` |
| `totalRows`, `created`, `updated`, `reportsCreated`, `errorCount` | Number | ❌ | `0` |
| `errors` | subdocument[] `{row, message}` | ❌ | — |

`timestamps: {createdAt:true, updatedAt:false}`, `suppressReservedKeysWarning: true` (vì `errors` là tên field nội bộ Mongoose reserved — comment tự giải thích quyết định giữ nguyên tên vì API đã trả field này ra ngoài, đổi tên sẽ breaking change).
**Index**: `{importedBy:1, createdAt:-1}`, `{createdAt:-1}`.

### 4.22 `AssetMaintenancePlan` (`models/assets/assetMaintenancePlan.model.ts`) — CONFIRMED, DEV-071

Roadmap B2 (Lịch bảo trì chủ động, 2026-09-15).

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `asset` | ObjectId 🔗 `Asset` | ✅ | — |  |
| `title` | String | ✅ | — | trim |
| `description` | String | ❌ | — | trim |
| `scheduledDate` | Date | ✅ | — |  |
| `status` | String enum (`MaintenancePlanStatus`) | ❌ | `PLANNED` |  |
| `completedAt`/`completedBy` | Date / ObjectId 🔗 `User` | ❌ | — |  |
| `cancelledAt`/`cancelledBy` | Date / ObjectId 🔗 `User` | ❌ | — |  |
| `resolutionNote` | String | ❌ | — | trim — dùng chung cho cả kết quả hoàn tất lẫn lý do huỷ (tương tự `Asset`/`Document` pattern gộp field) |
| `createdBy`/`updatedBy` | ObjectId 🔗 `User` | ❌ | — |  |

**Index**: `{asset:1, scheduledDate:-1}` (lịch sử theo 1 asset — `AssetDetailPage` “Lịch bảo trì”), `{scheduledDate:1, status:1}` (calendar/dashboard, quét theo khoảng ngày + lọc `status="planned"`, comment tự xác nhận mục đích ghép 2 field).
**Không có index trên `status` đơn lẻ** ngoài compound `{scheduledDate:1, status:1}` — đủ dùng cho 2 pattern query đã biết (theo asset, theo khoảng ngày), UNKNOWN nếu có query lọc CHỈ theo `status` (chưa đọc `assetMaintenance*.service.ts` chi tiết ở phase này).

### 4.23 `Vendor` (`models/vendors/vendor.model.ts`) — CONFIRMED, DEV-071

Roadmap B4 (Quản lý nhà cung cấp & hợp đồng bảo trì, 2026-09-16).

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `name` | String | ✅ | — | trim |
| `contactPerson`/`phone`/`email`/`address`/`taxCode`/`notes` | String | ❌ | — | trim, KHÔNG có validate format email/phone ở tầng schema (khác `User.email` không có `sparse`/`unique` ở đây — Vendor không cần unique email, nhiều NCC có thể chung email liên hệ) |
| `isActive` | Boolean | ❌ | `true` | soft-delete kiểu toggle (khác `deletedAt` timestamp của `Document`/`Asset`/`AssetCategory`) |
| `createdBy`/`updatedBy` | ObjectId 🔗 `User` | ❌ | — |  |

**Index**: `{name:1}`, `{isActive:1}`. Không có `unique` trên `name` — CONFIRMED (không có `.index({name:1},{unique:true})` hay field-level `unique:true`) — nhiều Vendor được phép trùng tên.

### 4.24 `Contract` (`models/vendors/contract.model.ts`) — CONFIRMED, DEV-071

Roadmap B4 — hợp đồng bảo trì/bảo hành, gắn 1 `Vendor` với N `Asset`.

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `vendor` | ObjectId 🔗 `Vendor` | ✅ | — |  |
| `assets` | ObjectId[] 🔗 `Asset` | ✅ (mỗi phần tử required) | — | Many-to-many qua mảng — 1 Contract áp dụng nhiều Asset, ngược lại 1 Asset có thể xuất hiện trong nhiều Contract (không ràng buộc 1-1) |
| `contractNumber` | String | ❌ | — | trim |
| `title` | String | ✅ | — | trim |
| `description` | String | ❌ | — | trim |
| `startDate`/`endDate` | Date | ✅ | — |  |
| `status` | String enum (`ContractStatus`) | ❌ | `ACTIVE` |  |
| `cancelledAt`/`cancelledBy`/`cancelReason` | Date/ObjectId 🔗 `User`/String | ❌ | — |  |
| `expiryAlertSentAt` | Date | ❌ | `null` | cờ chống gửi trùng cảnh báo — CONFIRMED có cron riêng, xem `shared/cron/contractAlerts.cron.ts` (grep xác nhận file tồn tại, chưa đọc nội dung chi tiết ở phase này) |
| `createdBy`/`updatedBy` | ObjectId 🔗 `User` | ❌ | — |  |

**Index**: `{vendor:1, createdAt:-1}` (danh sách hợp đồng theo NCC — trang chi tiết Vendor), `{assets:1}` (tra cứu “hợp đồng nào áp dụng cho asset X” — section trong `AssetDetailPage`), `{status:1, endDate:1, expiryAlertSentAt:1}` (compound đúng shape cho cron quét hợp đồng sắp hết hạn — comment tự xác nhận mục đích, cùng pattern thiết kế index-khớp-query đã thấy ở `Document`/`MedicalDeviceProfile`).

### 4.25 `ConsumableCategory` (`models/inventory/consumableCategory.model.ts`) — CONFIRMED, DEV-071

Roadmap B3 (Vật tư tiêu hao, 2026-09-15) — **mirror thiết kế đúng `AssetCategory`** (comment nguồn tự xác nhận).

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `code` | String | ✅ | 🔑 unique (explicit `.index()`), `uppercase`, `trim` |
| `name` | String | ✅ | trim |
| `parentCategory` | ObjectId 🔗 `ConsumableCategory` (tự tham chiếu, cây phân cấp) | ❌ |  |
| `isActive` | Boolean | ❌ | default `true` |
| `deletedBy`/`deletedAt` | ObjectId/Date | ❌ | soft-delete |

**Index**: `{code:1}` unique, `{parentCategory:1}` — **khác `AssetCategory` (mục 4.14)**: `AssetCategory` KHÔNG có index trên `parentCategory` (ghi nhận UNKNOWN ở 4.14), còn `ConsumableCategory` CÓ — 2 model cùng shape nhưng độ hoàn thiện index khác nhau dù `ConsumableCategory` được tạo SAU và tự nhận “mirror” `AssetCategory` trong comment nguồn.

### 4.26 `ConsumableItem` (`models/inventory/consumableItem.model.ts`) — CONFIRMED, DEV-071

Roadmap B3 — vật tư tiêu hao (kim tiêm, bông băng…), khác hẳn `Asset` (không quản lý theo từng đơn vị vật lý, chỉ theo dõi tồn kho dạng số lượng).

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `name` | String | ✅ | — | trim |
| `unit` | String | ✅ | — | trim — đơn vị tính (hộp, cái…) |
| `category` | ObjectId 🔗 `ConsumableCategory` | ❌ | — |  |
| `department` | ObjectId 🔗 `Department` | ✅ | — |  |
| `quantityOnHand` | Number | ✅ | `0` | `min:0` |
| `minStockThreshold` | Number | ✅ | `0` | `min:0` — ngưỡng cảnh báo sắp hết |
| `lowStockAlertSentAt` | Date | ❌ | `null` | cờ chống gửi trùng cảnh báo — CONFIRMED có cron riêng, `shared/cron/consumableAlerts.cron.ts` (grep xác nhận tồn tại) |
| `isActive` | Boolean | ❌ | `true` |  |
| `createdBy`/`updatedBy` | ObjectId 🔗 `User` | ❌ | — |  |

**Index**: `{department:1, name:1}` **unique** — CONFIRMED ràng buộc nghiệp vụ đáng chú ý: chặn trùng tên vật tư TRONG CÙNG 1 khoa/phòng, nhưng CHO PHÉP trùng tên giữa các khoa/phòng khác nhau (comment nguồn tự giải thích rõ — mỗi phòng ban tự quản lý danh mục riêng). Đây là **unique constraint compound theo tenant-like scoping** — pattern KHÔNG xuất hiện ở bất kỳ model nào khác trong hệ thống (các unique khác đều là single-field toàn cục: `User.username`, `Department.code`, `AssetCategory.code`…). `{department:1, isActive:1}` (list chính theo khoa/phòng), `{category:1}` (lọc theo nhóm vật tư).

### 4.27 `ConsumableRequest` (`models/inventory/consumableRequest.model.ts`) — CONFIRMED, DEV-071

Roadmap B8 (`DEV-067`, 2026-09-18) — đề xuất mua vật tư hàng tháng theo khoa/phòng. **KHÔNG có luồng duyệt** (khác `Document`/`WorkflowInstance` — xác nhận qua schema không có field liên quan workflow nào).

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `department` | ObjectId 🔗 `Department` | ✅ |  |
| `requestMonth` | String | ✅ | `match: /^\d{4}-(0[1-9]\|1[0-2])$/` — validate format `YYYY-MM` NGAY Ở TẦNG SCHEMA (regex) — **khác đa số field khác trong hệ thống, vốn để validate format cho tầng Zod DTO**, đây là 1 trong số ít ví dụ validate format cụ thể ở Mongoose |
| `items` | subdocument[] `{consumableItem→ConsumableItem, quantity, unitPrice, totalPrice}` (`_id:false`) | ✅, `validate` custom bắt buộc `length>0` | Embedded subdocument (không phải collection riêng) — **1 trong số ít nơi dùng Mongoose custom `validate` function** (đã ghi nhận Mục 11 gốc là “không thấy `validate:` nào” — PHÁT HIỆN MỚI, đính chính ở Mục 5 bên dưới) |
| `totalAmount` | Number | ✅ | `min:0` |
| `status` | String enum (`ConsumableRequestStatus`) | ❌ (default `PENDING`) | Trạng thái RIÊNG của domain này (PENDING/FULFILLED/CANCELLED theo `docs/development/tasks/DEV-067.md`), KHÔNG dùng chung enum với `WorkflowInstance.status` |
| `note` | String | ❌ | trim |
| `createdBy`/`updatedBy` | ObjectId 🔗 `User` | ❌ |  |

**Index**: `{department:1, requestMonth:1}` (màn hình chính — filter thường dùng nhất), `{status:1}` (lọc PENDING cần xử lý).

### 4.28 `ConsumableTransaction` (`models/inventory/consumableTransaction.model.ts`) — CONFIRMED, DEV-071

Roadmap B3 — nhật ký nhập/xuất kho, **bất biến (append-only)** — cùng pattern `AssetAssignmentHistory` (mục 4.17): `timestamps:{createdAt:true, updatedAt:false}`.

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `consumableItem` | ObjectId 🔗 `ConsumableItem` | ✅ |  |
| `type` | String enum (`ConsumableTransactionType`) | ✅ | Nhập/Xuất kho |
| `quantity` | Number | ✅ | `min:1` |
| `balanceAfter` | Number | ✅ | `min:0` — số dư tồn kho SAU giao dịch, lưu snapshot (không cần tính lại từ lịch sử mỗi lần đọc) |
| `reason` | String | ❌ | trim |
| `performedBy` | ObjectId 🔗 `User` | ❌ |  |

**Index**: `{consumableItem:1, createdAt:-1}` — lịch sử theo 1 vật tư, mới nhất trước (query chính của màn hình chi tiết vật tư).

### 4.29 `TwoFactorOtp` (`models/auth/twoFactorOtp.model.ts`) — CONFIRMED, DEV-071

Roadmap C1 (`DEV-068`, 2026-09-19) — xác thực 2 lớp qua email OTP. Comment nguồn tự xác nhận: **mirror index/TTL của `PasswordResetToken`** (mục 4.4).

| Field | Type | Required | Default | Ghi chú |
| --- | --- | --- | --- | --- |
| `user` | ObjectId 🔗 `User` | ✅ | — | `index:true` field-level |
| `codeHash` | String | ✅ | — | lưu dạng hash, không lưu mã OTP thô (cùng nguyên tắc `PasswordResetToken.token`) |
| `expiresAt` | Date | ✅ | — |  |
| `used` | Boolean | ❌ | `false` |  |
| `attempts` | Number | ❌ | `0` | đếm số lần thử sai — KHÔNG có field `maxAttempts`/giới hạn cứng ở tầng schema (validate giới hạn số lần thử là UNKNOWN ở tầng nào — chưa đọc `auths.service.ts`/`twoFactor*.service.ts` ở phase này) |

**Index**: `{expiresAt:1}` với `expireAfterSeconds:0` (⏱ TTL — tự xoá, giống hệt `PasswordResetToken`), `{user:1, createdAt:-1}` (luôn tìm OTP MỚI NHẤT chưa dùng của 1 user — comment nguồn tự xác nhận mục đích). **Khác `RefreshToken` (mục 4.3; lúc viết KHÔNG có TTL, đã thêm ở BR-13/DEV-110) — `TwoFactorOtp` đi đúng pattern tốt của `PasswordResetToken`, không lặp lại thiếu sót đã ghi nhận ở `RefreshToken`.**

### 4.30 `DocumentPdfExport` (`models/documents/documentPdfExport.model.ts`) — CONFIRMED, DEV-071

Roadmap B5 (`DEV-064`, Xuất PDF chính thức) — nhật ký các lần xuất PDF, **bất biến** (`timestamps:{createdAt:true, updatedAt:false}`, comment nguồn tự ghi “không có khái niệm sửa 1 bản ghi audit”).

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `document` | ObjectId 🔗 `Document` | ✅ |  |
| `exportedBy` | ObjectId 🔗 `User` | ❌ |  |
| `contentHash` | String | ✅ | băm nội dung tại thời điểm xuất — dùng để xác minh file PDF sau này khớp đúng nội dung đã ký (chống giả mạo/chỉnh sửa sau khi xuất) |
| `signature` | String | ✅ | **“ký” nội bộ hệ thống, KHÔNG PHẢI chữ ký số CA hợp lệ pháp lý** — đã xác nhận với user ở `DEV-064.md` (CLAUDE.md §41 lịch sử ghi rõ), tránh hiểu nhầm đây là chữ ký số thật |
| `algorithm` | String | ✅ | thuật toán tạo `signature`/`contentHash` (tên cụ thể UNKNOWN ở phase này — chưa đọc `documentPdfExport.service.ts`/`pdfSigning.util.ts` nếu có) |

**Index**: `{document:1, createdAt:-1}` — danh sách các lần đã xuất PDF của 1 document, mới nhất trước.

### 4.31 `DocumentVersion` (`models/documents/documentVersion.model.ts`) — CONFIRMED, DEV-071

Roadmap A4 — lịch sử nội dung tài liệu (`title`/`meta`) TRƯỚC mỗi lần bị sửa, **bất biến** (`timestamps:{createdAt:true, updatedAt:false}`, comment nguồn tự xác nhận “không có update nào cho 1 version record sau khi tạo”).

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `document` | ObjectId 🔗 `Document` | ✅ |  |
| `versionNumber` | Number | ✅ | KHÔNG có `unique` compound với `document` ở tầng schema (CONFIRMED — không có `.index({document:1,versionNumber:1},{unique:true})`) — tính đơn điệu tăng của `versionNumber` phụ thuộc HOÀN TOÀN tầng Service, không có ràng buộc DB chống trùng/nhảy số |
| `title` | String | ✅ | snapshot title TẠI thời điểm version bị thay thế |
| `meta` | Mixed (`Schema.Types.Mixed`) | ✅ | snapshot `meta` — **field Mixed thứ 3 trong hệ thống** (cùng `Document.meta`, `Asset.specs` — đính chính số lượng ở Mục 5) |
| `editedBy` | ObjectId 🔗 `User` | ❌ |  |
| `editedAt` | Date | ✅ | thời điểm bản ghi GỐC bị sửa (khác `createdAt` của chính version — là thời điểm snapshot được TẠO, về logic 2 giá trị này thường trùng nhau nhưng không có ràng buộc DB nào đảm bảo, UNKNOWN nếu có thể lệch trong thực tế) |

**Index**: `{document:1, versionNumber:-1}` — comment nguồn tự xác nhận “mirror `CalibrationRecordSchema.index`” (mục 4.16) — liệt kê lịch sử theo 1 document, version mới nhất trước.

### 4.32 `ItDeviceProfile` (`models/itDevices/itDeviceProfile.model.ts`) — DEV-116

Hồ sơ kỹ thuật thiết bị CNTT, quan hệ 1-1 với `Asset` loại `IT` (cùng mẫu `MedicalDeviceProfile`, mục 4.15). Tạo/sửa bằng `PUT /api/it-assets/:assetId/profile` (upsert).

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `asset` | ObjectId 🔗 `Asset` | ✅ | UNIQUE (1-1) |
| `cpu`, `ram`, `storage`, `gpu` | String | ❌ | chuỗi tự do (dữ liệu cũ dạng “64GB”, “4TB SSD RAID10”) |
| `ipAddress` | String | ❌ | IPv4/IPv6 hợp lệ (`net.isIP`); trùng thiết bị khác còn hoạt động chỉ CẢNH BÁO, không chặn (Q-A3) |
| `macAddress` | String | ❌ | chuẩn hoá `AA:BB:CC:DD:EE:FF` |
| `hostname` | String | ❌ |  |
| `vlan` | Number | ❌ | 1..4094 |
| `osName`, `osVersion`, `firmwareVersion` | String | ❌ |  |
| `createdBy`, `updatedBy` | ObjectId 🔗 `User` | ❌ |  |

**Index**: `{asset:1}` unique; `{ipAddress:1}`; `{osName:1, osVersion:1}`. Dữ liệu cũ `Asset.specs` được SAO CHÉP sang đây bằng `scripts/migrate-specs-to-it-profile.ts` (không xoá `specs`; xem DEV-116).

### 4.33 `SoftwareLicense` (`models/itDevices/softwareLicense.model.ts`) — DEV-116

Danh mục bản quyền phần mềm + các máy CNTT đang dùng. **KHÔNG có trường khoá bản quyền** (Q-A2).

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `softwareName` | String | ✅ |  |
| `edition`, `version` | String | ❌ |  |
| `licenseType` | enum `PERPETUAL`/`SUBSCRIPTION` | ✅ | thuê bao bắt buộc `expiresAt`, vĩnh viễn không có |
| `totalSeats` | Number (int ≥ 1) | ✅ |  |
| `assets` | [ObjectId 🔗 `Asset`] | ❌ | máy đang dùng; `assets.length ≤ totalSeats` ép bằng cập nhật có điều kiện (`$expr`) khi gán và khi hạ `totalSeats`; máy thanh lý/xoá tự bị gỡ |
| `purchaseDate`, `expiresAt` | Date | ❌ |  |
| `expiryAlertSentAt` | Date | ❌ | cờ cảnh báo 1 lần, reset khi đổi `expiresAt` |
| `vendor` | ObjectId 🔗 `Vendor` | ❌ |  |
| `contractOrOrderNumber` | String | ❌ |  |
| `proofFileId` | ObjectId 🔗 `Upload` | ❌ | chứng từ, tải qua `GET /api/software-licenses/:id/proof-file/download` |
| `isActive`, `deletedAt`, `deletedBy`, `createdBy`, `updatedBy` |  |  | xoá mềm như các module khác |

**Index**: `{isActive:1, softwareName:1}`; `{isActive:1, expiresAt:1, expiryAlertSentAt:1}` (cron); `{assets:1}` (tra “máy này dùng bản quyền nào”, gỡ khi thanh lý).

### 4.34 `OperatorCertificate` (`models/medicalDevices/operatorCertificate.model.ts`) — DEV-077/078, bổ sung 2026-10-23

Chứng chỉ vận hành thiết bị y tế của 1 User, áp dụng theo **danh mục thiết bị** (không theo từng tài sản). Thiết kế append-only: mỗi lần cấp/gia hạn là 1 bản ghi mới. Chỉ có tác dụng chặn gán/chuyển giao khi `MedicalDeviceProfile.operatorCertificateRequired = true` (mục 4.15).

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `user` | ObjectId 🔗 `User` | ✅ | người được cấp chứng chỉ |
| `deviceCategory` | ObjectId 🔗 `AssetCategory` | ✅ | phải thuộc nhánh y tế (ép ở service từ DEV-112) |
| `certificateNumber` | String | ❌ | trim; field DUY NHẤT sửa được sau khi tạo (DEV-078) |
| `issuedAt`, `expiresAt` | Date | ✅ | không đổi sau khi tạo — muốn đổi: thu hồi bản cũ + cấp bản mới |
| `alertSentAt` | Date | ❌ | cờ cảnh báo hết hạn (cron) |
| `recordedBy` | ObjectId 🔗 `User` | ❌ |  |
| `isActive` | Boolean | ❌ | default `true`; `false` khi thu hồi hoặc xoá mềm |
| `revokedAt`, `revokedBy`, `revokedReason` | Date / ObjectId 🔗 `User` / String | ❌ | thu hồi (bắt buộc lý do) — tách khỏi xoá để phục vụ thanh tra |
| `deletedAt`, `deletedBy` | Date / ObjectId 🔗 `User` | ❌ | xoá mềm (nhập nhầm) |

**Index**: `{user:1, deviceCategory:1, isActive:1, expiresAt:-1}` (guard gán thiết bị), `{deviceCategory:1, isActive:1, expiresAt:-1}` (danh sách người đủ điều kiện), `{alertSentAt:1, expiresAt:1}` (cron cảnh báo).

### 4.35–4.37 Domain `supplierStatements` — bảng kê công nợ nhà cung cấp (DEV-133 đợt 2, 2026-12-05)

Tách khỏi `Document` (category `STATEMENT`, dữ liệu trong `meta` — DEV-130) để đối chiếu giấy ↔ bảng kê cuối tháng. Khuôn giữ đúng `meta` cũ (`statementMeta.validator.ts`). Dữ liệu DB dev đã chuyển bằng `backend/scripts/migrate-statements-to-collections.ts --apply` (9 bảng kê / 854 dòng, giữ nguyên `_id`, mã, ngày tạo; đối chiếu khớp 100%). **Đến hết đợt 2, service/API vẫn đọc ghi bản cũ trong `documents`** — chuyển sang bảng mới ở đợt 3; [CẬP NHẬT 2026-12-05, đợt 5] 9 bản cũ trong `documents` đã xoá (user duyệt; sao lưu ngoài repo), enum `STATEMENT` bỏ khỏi `Document`.

**4.35 `SupplierStatement`** (`models/supplierStatements/supplierStatement.model.ts`) — đầu bảng kê, mỗi (nhà cung cấp, năm, tháng) 1 bản đang hoạt động.

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `documentCode` | String | ✅ | `BK-<khoa>-<năm>-<số>`, unique; sinh bằng `generateSupplierStatementCode` (đợt 5), dãy số dùng Counter `STATEMENT-<khoa>-<năm>` (giữ số cũ) |
| `vendor` / `vendorName` | ObjectId 🔗 `Vendor` / String | ✅ |  |
| `year`, `month` | Number | ✅ |  |
| `status` | `DRAFT` \| `CONFIRMED` | ✅ | default `DRAFT` |
| `confirmedBy`, `confirmedAt` | ObjectId 🔗 `User` / Date | ❌ |  |
| `sourceFileName`, `sourceFile` | String / ObjectId 🔗 `Upload` | ✅ / ❌ | file Excel gốc |
| `sections[]` | `{key, sheetName, lineCount, totalComputed, totalOriginal}` | ✅ | 2 phần VPP / LINH_KIEN |
| `totalAmount` | Number | ✅ |  |
| `ownerDepartment` | ObjectId 🔗 `Department` | ✅ | phòng KHTH-VTTBYT (trước là `Document.department`) |
| `reconciliation` | `{status OPEN/LOCKED, lockedBy, lockedAt}` | ❌ | chốt đối chiếu tháng (đợt 6) |
| `isActive`, `deletedAt`, `deletedBy`, `createdBy`, `updatedBy`, timestamps |  |  | xoá mềm |

**Index**: `{documentCode:1}` unique; `{vendor:1, year:1, month:1}` unique partial `{isActive:true}` (`supplier_statement_vendor_month_unique`); `{year:-1, month:-1}`.

**4.36 `SupplierStatementLine`** (`models/supplierStatements/supplierStatementLine.model.ts`) — mỗi dòng bảng kê 1 bản: `statement` 🔗, `vendor`/`year`/`month` (chép từ đầu bảng kê), `section`, `rowNumber`, `date`, `rawDepartment`, `allocations[] {department 🔗 Department, amount}` (rỗng = chưa gán), `description`, `unit`, `quantity`, `unitPrice`, `amount`, `note`, `group`, `warnings[]`. **Index**: `{statement, section, rowNumber}` unique (khoá dòng "VPP-18"); `{year, month, "allocations.department"}`; `{year, month, group}`.

**4.37 `SupplierStatementMatch`** (`models/supplierStatements/supplierStatementMatch.model.ts`) — kết quả đối chiếu: `statement` 🔗, `line` 🔗 `SupplierStatementLine`, `department` 🔗, `documents[]` 🔗 `Document`, `origin` AUTO/MANUAL/GENERATED, `createdBy`. **Index**: `{statement, line, department}` unique; `{documents:1}`. ~~Chưa có dữ liệu (dùng từ đợt 4/6).~~ **[CẬP NHẬT DEV-133 đợt 6, 2026-12-05]** DB dev có 864 bản GENERATED (đợt 4). Ý nghĩa: GENERATED = giấy tạo từ chính dòng; MANUAL = người ghép tay, `documents: []` = xác nhận "không có giấy"; AUTO = gợi ý được lưu khi chốt. Phần chưa có bản ghi được máy gợi ý mỗi lần xem (không ghi DB). Một giấy đã ghép ở bảng kê khác còn hoạt động thì không được ghép nữa. Nhập đè nháp xoá hết liên kết của bảng kê đó; sửa khoa của dòng xoá liên kết của khoa bị gỡ. Service: `supplierStatementReconciliation.service.ts`.

### 4.38 Domain `signatures` — thư viện chữ ký khoa/phòng (DEV-145, 2026-12-11)

**4.38 `Signature`** (`models/signatures/signature.model.ts`) — một chữ ký tay (kèm tên in dưới chữ ký) cắt từ bản scan giấy đề xuất, thuộc một khoa/phòng. Giấy đề xuất/biên bản tham chiếu qua `Document.meta.signatures` (không phải ref Mongoose; ô ký `khth`/`head`/`preparer`).

| Field | Type | Required | Ghi chú |
| --- | --- | --- | --- |
| `department` | ObjectId 🔗 `Department` | ✅ |  |
| `role` | String enum `SIGNATURE_ROLES` | ✅ | KHTH / HEAD / PREPARER (`shared/constants/signatureSlots.ts`) |
| `roleLabel` | String | ❌ | chức danh in trên giấy gốc, chỉ để tra cứu |
| `signerName` | String | ✅ | tên in dưới chữ ký |
| `image` | `{data: Buffer, contentType}` | ✅ | PNG ≤ 400 KB, **`select: false`** — chỉ phục vụ qua API có xác thực |
| `imageSha256`, `width`, `height`, `imageBytes` | String / Number | ✅ | chặn trùng ảnh y hệt |
| `sourceFile`, `sourcePage` | String / Number | ❌ | truy ngược bản scan |
| `isActive` | Boolean | ❌ | default `true`; `false` = không chọn được cho giấy MỚI, giấy cũ vẫn in đúng |
| `createdBy`, `updatedBy`, timestamps |  |  |  |

**Index**: `{department:1, role:1, isActive:1}` (danh sách chọn khi lập giấy); `{department:1, imageSha256:1}` unique (chặn trùng ảnh trong cùng khoa). Mỗi lần gán/gỡ chữ ký cho giấy ghi `UserAudit` action `SIGNATURE_ATTACH`.

---

## 5. Schemas — Tổng hợp đặc điểm chung

- **Không có model nào dùng Mongoose `virtual`** — CONFIRMED, `grep "\.virtual("` trong toàn bộ `models/` không có kết quả nào.
- **Không có model nào dùng schema-level middleware/hook** (`pre`/`post` save, remove, v.v.) — CONFIRMED, không có `\.pre(`/`\.post(` nào trong `models/`. Mọi logic phụ trợ (audit, notification, đồng bộ trạng thái) đều nằm ở tầng Service, không nằm trong Mongoose hook.
- **3 field dùng `Schema.Types.Mixed`** (SỬA DEV-071, trước ghi “2”): `Document.meta` (required), `Asset.specs` (default `{}`), `DocumentVersion.meta` (required, mục 4.31) — không có schema con, không validate shape ở tầng DB, phụ thuộc hoàn toàn Zod DTO + validator service.
- **3 quan hệ tự tham chiếu (self-reference)** (SỬA DEV-071 — bản gốc ghi “3” nhưng chỉ liệt kê 2, thiếu 1; nay liệt kê đủ 3, số đếm khớp thật): `Document.referenceTo → Document`, `AssetCategory.parentCategory → AssetCategory`, `ConsumableCategory.parentCategory → ConsumableCategory` (mục 4.25).
- **[MỚI DEV-071]** **1 field dùng Mongoose `Array.isArray(...) && length>0` custom `validate:` function**: `ConsumableRequest.items` (mục 4.27) — ĐÍNH CHÍNH claim cũ ở Mục 11 (“KHÔNG có custom validator function nào”) không còn đúng kể từ model này.
- **1 polymorphic reference thủ công** (không dùng `refPath`): `Notification.resourceId`.
- **2 field lưu vai trò dạng String tự do thay vì ObjectId ref**: `WorkflowTemplate.steps[].role`, `WorkflowInstance.steps[].role` — đã ghi nhận rủi ro ở Phase 02.
- Có **duplicate index tiềm ẩn KHÔNG xảy ra** nhờ thiết kế cẩn thận: comment ở `CalibrationRecord` tự xác nhận đã tránh khai `unique`/`index` ở field-level TRÙNG với `.index()` gọi riêng — cho thấy nhóm phát triển đã từng gặp warning “Duplicate schema index” ở model khác và tự rút kinh nghiệm áp dụng nơi khác trong codebase.

---

## 6. Relationships (đọc trực tiếp từ `ref:`)

> **[CẬP NHẬT DEV-073, 2026-09-21]** Phát hiện qua `GET /api/system-design` (endpoint mới, introspect
TRỰC TIẾP `mongoose schema.paths` thay vì đọc tài liệu này) — sơ đồ dưới đây có 3 chỗ sai/thiếu, đã sửa
tại đúng vị trí: (1) thiếu `AssetCategory --deletedBy--> User`, (2) `Vendor` ghi sai “không có ref ra
ngoài” (thực tế có `createdBy`/`updatedBy` → `User`), (3) thiếu `CalibrationRecord --certificateFileId--> Upload` (mục 4.16 cũng sai TÊN + KIỂU field — trước ghi `certificateFileUrl: String`, thật ra là
`certificateFileId: ObjectId ref Upload`). Đây chính xác là loại doc-drift mà endpoint `/api/system-design`
được tạo ra để tránh về sau — response của nó luôn tự động đúng theo schema thật, không cần đồng bộ tay.
> 

```
User        --role-->                 Role
User        --extraPermissions[]-->   Permission
User        --denyPermissions[]-->    Permission
User        --department-->           Department

Role        --permissions[]-->        Permission

Document    --department-->           Department
Document    --createdBy/updatedBy/deletedBy--> User
Document    --workflowInstanceId-->   WorkflowInstance
Document    --relatedAsset-->         Asset
Document    --referenceTo[]-->        Document          (self-reference)
Document.signedBy[].user -->          User               (embedded array field)

WorkflowInstance --documentId-->      Document
WorkflowInstance --templateId-->      WorkflowTemplate
WorkflowInstance.steps[].approvedBy --> User
WorkflowInstance.steps[].role         (STRING TỰ DO — không FK thật, xem 4.11)
WorkflowTemplate.steps[].role         (STRING TỰ DO — validate tên khớp Role chỉ lúc tạo Template)

Asset       --category-->             AssetCategory
Asset       --department-->           Department
Asset       --assignedTo/lastInventoryCheckBy/createdBy/updatedBy/deletedBy--> User
AssetCategory --parentCategory-->     AssetCategory     (self-reference, cây phân cấp)
AssetCategory --deletedBy-->          User              [SỬA DEV-073] bỏ sót ở bản gốc dù mục 4.14 có liệt kê field này

MedicalDeviceProfile --asset-->       Asset             (1-1, unique index)
MedicalDeviceProfile --createdBy/updatedBy--> User
CalibrationRecord    --deviceProfile--> MedicalDeviceProfile
CalibrationRecord    --recordedBy-->  User
CalibrationRecord    --certificateFileId--> Upload      [SỬA DEV-073, xem mục 4.16]

AssetAssignmentHistory --asset-->     Asset
AssetAssignmentHistory --fromDepartment/toDepartment--> Department
AssetAssignmentHistory --fromUser/toUser/handedOverBy--> User

Notification --recipient/createdBy--> User
Notification --resourceId-->          (polymorphic — Document | WorkflowInstance | ImportHistory | Asset, không FK thật)

Upload       --uploadedBy-->          User
ImportHistory --importedBy-->         User
RefreshToken/PasswordResetToken --user--> User
UserAudit    --user/performedBy-->    User
ApiPerformance --user-->              User

--- [BỔ SUNG DEV-071 — 10 model mới, DEV-057→070] ---

AssetMaintenancePlan --asset-->       Asset
AssetMaintenancePlan --completedBy/cancelledBy/createdBy/updatedBy--> User

Vendor       --createdBy/updatedBy--> User              [SỬA DEV-073] bản gốc ghi "không có ref ra ngoài" —
                                                          SAI, mâu thuẫn với chính bảng field ở mục 4.23 (có
                                                          liệt kê 2 field này); Vendor vẫn chủ yếu là model
                                                          BỊ tham chiếu (từ Contract), chỉ KHÔNG tự tham chiếu
Contract     --vendor-->              Vendor
Contract     --assets[]-->            Asset             (many-to-many)
Contract     --cancelledBy/createdBy/updatedBy--> User

ConsumableCategory --parentCategory--> ConsumableCategory (self-reference, cây phân cấp)
ConsumableCategory --deletedBy-->     User
ConsumableItem --category-->          ConsumableCategory
ConsumableItem --department-->        Department
ConsumableItem --createdBy/updatedBy--> User
ConsumableRequest --department-->     Department
ConsumableRequest.items[].consumableItem --> ConsumableItem  (embedded array field)
ConsumableRequest --createdBy/updatedBy--> User
ConsumableTransaction --consumableItem--> ConsumableItem
ConsumableTransaction --performedBy--> User

TwoFactorOtp --user-->                User

DocumentPdfExport --document-->       Document
DocumentPdfExport --exportedBy-->     User
DocumentVersion --document-->         Document
DocumentVersion --editedBy-->         User

--- [BỔ SUNG 2026-10-23 — 3 model sau tách module Tài sản, DEV-077/116] ---

ItDeviceProfile  --asset-->           Asset             (1-1, unique index, chỉ tài sản assetType=IT)
ItDeviceProfile  --createdBy/updatedBy--> User
SoftwareLicense  --assets[]-->        Asset             (many-to-many, số máy ≤ totalSeats)
SoftwareLicense  --vendor-->          Vendor
SoftwareLicense  --proofFileId-->     Upload
SoftwareLicense  --createdBy/updatedBy/deletedBy--> User
OperatorCertificate --user-->         User
OperatorCertificate --deviceCategory--> AssetCategory   (nhánh y tế)
OperatorCertificate --recordedBy/revokedBy/deletedBy--> User
```

### 6.1 Phân loại quan hệ (CONFIRMED từ schema)

| Loại | Ví dụ |
| --- | --- |
| One-to-one (qua unique index) | `MedicalDeviceProfile.asset → Asset`, **[MỚI 2026-10-23]** `ItDeviceProfile.asset → Asset` |
| One-to-many (reference, không embed) | `Document.department`, `Asset.category`, `Notification.recipient`, phần lớn còn lại |
| Many-to-many (qua mảng ObjectId) | `Role.permissions[]`, `User.extraPermissions[]/denyPermissions[]`, **[MỚI DEV-071]** `Contract.assets[]`, **[MỚI 2026-10-23]** `SoftwareLicense.assets[]` |
| Self-reference | `Document.referenceTo[]`, `AssetCategory.parentCategory`, **[MỚI DEV-071]** `ConsumableCategory.parentCategory` |
| Embedded subdocument (không phải collection riêng) | `WorkflowInstance.steps[]`, `WorkflowTemplate.steps[]`, `Document.signedBy[]`, `ImportHistory.errors[]`, **[MỚI DEV-071]** `ConsumableRequest.items[]` |
| Polymorphic reference thủ công | `Notification.resourceId` + `resourceType` |
| “Soft FK” bằng String (không phải ObjectId) | `WorkflowInstance/WorkflowTemplate.steps[].role`, `CalibrationRecord.calibratedBy` |

**Không có** quan hệ nào dùng MongoDB native `$lookup`-only design pattern triệt để (denormalization) — toàn bộ dùng chuẩn “reference + populate” kiểu RDBMS-adjacent, dù MongoDB không ép buộc referential integrity ở tầng DB (không có FK constraint thật — đã ghi nhận Phase 02).

---

## 7. Database Access Flow (Controller → Service → Data Access → Model)

Domain `documents` là domain DUY NHẤT tách riêng tầng “data access thuần” (`documents.query.ts`) khỏi business logic (`document.service.ts`) — khớp Phase 02/03. Các domain khác gọi thẳng Model trong Service (không có `.query.ts` riêng).

### 7.1 Ví dụ: Tạo Document

```
document.controller.ts:createDocuments
  → document.service.ts:createDocumentService(payload)
    → documents.validator.ts:validateDocumentRule / validateReference   (rule nghiệp vụ, DB lookup)
    → documents.query.ts:findPendingRepairProposalForAsset               (Document.findOne — check trùng đề xuất)
    → generateDocumentCode()  → shared/utils/getNext.ts:getNextSequence  (Counter.findOneAndUpdate atomic $inc, NGOÀI transaction)
    → documents.mapper.ts:buildReferenceArray
    → withTransaction(session):
        documents.query.ts:createDocument(data, session)  → Document.create([data], {session})
        UserAudit.create([...], {session})
    → (ngoài transaction) notifyUsersByDepartment → Notification.create
```

### 7.2 Ví dụ: Domain KHÔNG tách `.query.ts` riêng (vd RBAC xoá Permission)

```
rbac.controller.ts → rbac.service.ts:deletePermissionService(id)
  → Permission.findById(id)              (Model gọi thẳng trong Service, không qua data-access layer riêng)
  → Role.exists({permissions:id})        (guard 1)
  → User.exists({$or:[{extraPermissions:id},{denyPermissions:id}]})  (guard 2)
  → permission.deleteOne()
  → clearAllPermissionCache()
```

**Nhận xét (CONFIRMED)**: pattern tách `.query.ts` KHÔNG phải chuẩn chung toàn hệ thống — chỉ domain `documents` áp dụng. Các domain khác (rbac, users, assets, departments) để Service gọi thẳng Model.

---

## 8. CRUD Operations — Entity chính

### 8.1 Document

| Operation | API | Service | DB operation |
| --- | --- | --- | --- |
| CREATE | `POST /api/documents/proposal` | `createDocumentService` | `Document.create([...], {session})` trong `withTransaction` |
| READ (list) | `GET /api/documents` | `getAllDocumentsService` (suy luận từ controller — chưa đọc toàn bộ) | `Document.find(filter).populate(...).lean()` (`documents.query.ts:findDocuments`) |
| READ (detail) | `GET /api/documents/:id` | — | `Document.findById` (INFERRED từ pattern, chưa đọc dòng cụ thể) |
| UPDATE | `PUT /api/documents/:id` | `updateDocumentService` | Whitelist field (`title`, `meta` — `DOCUMENT_UPDATE_WHITELIST`, theo Phase 03), chi tiết câu lệnh Mongo CHƯA đọc ở phase này (UNKNOWN — nằm trong 1113 dòng chưa đọc hết của `document.service.ts`) |
| DELETE (1 bản ghi) | `DELETE /api/documents/:id` | `deleteDocumentService` (tên suy luận) | UNKNOWN — chưa xác nhận có gọi `countReportsByProposal` trước khi xoá PROPOSAL hay không (carry-over UNKNOWN từ Phase 03) |
| DELETE (bulk theo tháng) | `DELETE /api/documents/delete-by-month` | `deleteDocumentsByMonthService` | `Document.deleteMany(query)` (`documents.query.ts:deleteDocumentsByFilter`) — **hard delete thật, xem mục 12.1** |
| RESTORE | `PATCH /api/documents/restore/:id` | — | Chỉ chủ sở hữu hoặc Admin (Phase 03) |

### 8.2 Asset

| Operation | Service | DB operation |
| --- | --- | --- |
| Soft DELETE | `deleteAssetService` (suy luận tên) | set `isActive:false` (INFERRED từ comment ở hard-delete, chưa đọc trực tiếp dòng code) |
| Hard DELETE | `hardDeleteAssetService` | `Asset.deleteOne({_id:id})` — **CONFIRMED chỉ cho phép khi `asset.isActive === false`** (đã soft-delete trước), guard bằng permission riêng `ASSET_DELETE_PERMANENT`. Xem rủi ro mồ côi ở mục 12.2. **[CẬP NHẬT 2026-10-23, DEV-116/120]** quyền nay là `IT_ASSET_DELETE_PERMANENT` / `MEDICAL_ASSET_DELETE_PERMANENT` (`ASSET_DELETE_PERMANENT` đã gỡ ở DEV-120); service còn chặn khi còn `MedicalDeviceProfile`, và trả slot `SoftwareLicense` + xoá `ItDeviceProfile` đi kèm. Vẫn chưa check `Document.relatedAsset` (xác minh lại ở 2026-10-23: chỉ còn comment, chưa có logic). |
| RESTORE | (tồn tại, tên suy luận từ comment “restore”) | UNKNOWN chi tiết |

### 8.3 RBAC (Role/Permission/Policy)

| Operation | Service | Guard trước khi xoá |
| --- | --- | --- |
| DELETE Permission | `deletePermissionService` | `Role.exists({permissions:id})` + `User.exists({$or:[extraPermissions, denyPermissions]})` → 409 nếu đang dùng |
| DELETE Role | `deleteRoleService` | `User.countDocuments({role:id})` → 409 nếu > 0. **Không check `WorkflowTemplate/WorkflowInstance.steps[].role`** (vì đó là String-match theo tên, không phải ObjectId ref tới `_id` Role — về mặt kỹ thuật không thể `.exists()` trực tiếp bằng ObjectId, nhưng cũng không thấy check theo TÊN role ở đây) — **CONFIRMED gap**: xoá 1 Role có tên đang được dùng trong `steps[].role` của Template/Instance đang hoạt động vẫn được phép nếu không còn User nào gán Role đó — làm đúng rủi ro đã ghi nhận Phase 02 (workflow kẹt vĩnh viễn) trở thành khả thi hơn (không cần đổi tên Role, chỉ cần xoá Role sau khi đã chuyển hết User sang Role khác). |
| DELETE Policy | (tương tự, `policy.deleteOne()`) | Chưa đọc chi tiết guard (UNKNOWN) |

### 8.4 User / Auth

Đã phân tích chi tiết ở Phase 03 (`register`, `login`, `refresh`, `logout`, `forgotPassword`, `resetPassword`) — không lặp lại, chỉ bổ sung góc nhìn DB:

- `login()`: `User.findOne({username}).select("+password").populate("role","name").populate("department","code name")` — populate 2 tầng field-limited (chỉ lấy field cần).
- `refresh()`: `RefreshToken.findOne({token, revoked:false})` — **KHÔNG có index trên `token`** (xem mục 9.1).
- `logout()`: `RefreshToken.findOneAndUpdate({token, user:userId}, {revoked:true})` — cùng vấn đề thiếu index.

---

## 9. Query Analysis — Query quan trọng & phức tạp

### 9.1 `RefreshToken` — thiếu index trên `token` (CONFIRMED)

```jsx
// auths.service.ts (login/refresh/logout, theo Phase 03 + xác nhận lại model)
RefreshToken.create({ user, token, expiresAt })
RefreshToken.findOne({ token: X, revoked: false })              // refresh()
RefreshToken.findOneAndUpdate({ token: X, user: userId }, {...}) // logout()
```

Model `refreshToken.model.ts` **không khai bất kỳ index nào** (mục 4.3). Mọi lần user gọi `/refresh-token` hoặc `/logout`, MongoDB phải quét toàn bộ collection `RefreshToken` để tìm đúng `token` — **POTENTIAL RISK tăng dần theo số lượng refresh token tích luỹ** (token cũ không bị xoá tự động — không có TTL index, khác với `PasswordResetToken` có TTL). Đây là điểm khác biệt rõ so với `PasswordResetToken` (đã có `{token:1}` unique + TTL) — cùng loại token nhưng 2 mức độ tối ưu index khác hẳn nhau.

### 9.2 Dashboard — `adminDashboardSummaryService` (`services/dashboard/dashboard.service.ts`)

7 query chạy song song qua `Promise.all`, trong đó 4 là `Document.aggregate`:

```jsx
Document.aggregate([{ $match: { isActive: true, deletedAt: null } }, { $group: {...} }])
Document.aggregate([{ $match: { category: PROPOSAL, isActive: true, deletedAt: null, createdAt: {$gte: startOfYear} } }, { $group: { _id: {$month:"$createdAt"} } }, { $sort }])
Document.aggregate([...REPORT tương tự...])
Document.aggregate([{ $match: {isActive:true, deletedAt:null} }, { $group: {_id:"$department"} }, { $lookup: departments }, { $unwind }, { $project }, { $sort }])
Document.find({isActive:true, deletedAt:null}).sort({createdAt:-1}).limit(5).populate(2 field).lean()
Department.countDocuments()
User.countDocuments({isActive:true})
```

**Quan sát (OBSERVED)**: mọi query đều `$match`/filter theo `{isActive:true, deletedAt:null}` (đôi khi kèm `category`/`createdAt`) nhưng **không có index nào trên `isActive` hay `deletedAt`** trong `Document` schema (mục 4.9) — chỉ có index ghép `department+subType+createdAt` và `createdAt` đơn. MongoDB có thể tận dụng index `{createdAt:-1}` cho phần sort/range nhưng vẫn phải quét thêm để lọc `isActive`/`deletedAt` trong bộ nhớ nếu selectivity thấp — **POTENTIAL RISK**, đặc biệt khi bảng `Document` lớn dần (dashboard admin thường xuyên được gọi).

`$lookup` sang `departments` trong 1 trong 4 aggregate — quy mô nhỏ (số Department cố định) nên rủi ro thấp (INFERRED).

### 9.3 Workflow — `getPendingApprovalsForRole` (`services/documents/workflow.service.ts`)

```jsx
const filter = {
  status: "pending",
  $expr: { $eq: [{ $arrayElemAt: ["$steps.role", "$currentStep"] }, role] },
};
WorkflowInstance.find(filter).populate(2).sort({createdAt:1}).skip().limit()
WorkflowInstance.countDocuments(filter)
```

**CONFIRMED — risk cụ thể nhất tìm được ở Phase 04**: đây là endpoint “hộp thư chờ duyệt” (`GET /api/workflows/pending`), gọi thường xuyên bởi mọi user có quyền duyệt. Điều kiện dùng `$expr` + `$arrayElemAt` để so khớp `steps[currentStep].role` ngay trong MongoDB — **nhưng `WorkflowInstance` không có bất kỳ index nào** (mục 4.11), kể cả trên `status`. MongoDB **không thể dùng index cho phần `$expr`** (đánh giá per-document), và cũng không có index cho `status` để ít nhất thu hẹp tập ứng viên trước khi evaluate `$expr` → **mỗi lần gọi endpoint này là 1 COLLSCAN đầy đủ trên toàn bộ `WorkflowInstance`**. Đây là query có nguy cơ cao nhất trong toàn hệ thống theo evidence trực tiếp (comment trong code còn tự nhận “hiệu quả hơn khi số lượng lớn” nhưng nhận định đó CHỈ đúng phần so sánh với “load hết rồi filter ở Node”, không đúng so với việc có index hỗ trợ).

### 9.4 `findReportsByProposal` / đếm REPORT theo PROPOSAL (`documents.query.ts`)

Không đọc lại chi tiết hàm (đã có ở Phase 03: `countReportsByProposal`) — chỉ bổ sung: index `{referenceTo:1, category:1, isActive:1, createdAt:1}` được thiết kế đúng shape cho pattern query này (comment trong `document.model.ts` xác nhận rõ, mục 4.9) — **đây là 1 trong số ít nơi index và query pattern đã được đối chiếu khớp nhau tường minh trong chính source code**.

### 9.5 Bulk operations

- `Document.deleteMany(query)` — `deleteDocumentsByMonthService` (mục 12.1).
- `Model.create([...], {session})` dạng mảng — dùng trong mọi `withTransaction` khi cần atomicity nhiều bản ghi.
- `bulkWrite`/`insertMany` xuất hiện ở `services/excel/excel.service.ts` và `services/upload/upload.service.ts` (`Upload.insertMany` theo Phase 03 mục 10.2) — chưa đọc chi tiết câu lệnh `bulkWrite` trong `excel.service.ts` ở phase này (UNKNOWN, để dành nếu cần đọc sâu Business Logic import Excel).

### 9.6 Transaction — danh sách đầy đủ nơi dùng `withTransaction` (bổ sung so với Phase 02/03)

Phase 02/03 chỉ nêu 2 flow (Document tạo mới, Workflow approve). Grep trực tiếp Phase 04 xác nhận **5 file service** thực sự dùng `withTransaction`:

| File | Số lần gọi | Ghi chú |
| --- | --- | --- |
| `services/documents/document.service.ts` | ≥1 (đã trace Phase 02) | Document + UserAudit |
| `services/documents/workflow.service.ts` | ≥1 (đã trace Phase 02) | WorkflowInstance + Document |
| `services/assets/assetDevice/assetAssignment.service.ts` | 3 | Đổi `Asset.assignedTo`/status + ghi `AssetAssignmentHistory` (khớp mục đích nêu trong `mongodb-transaction-setup-guide.md`) |
| `services/assets/assetDevice/calibrationRecord.service.ts` | 1 | Tạo `CalibrationRecord` + cập nhật `MedicalDeviceProfile` (nextCalibrationDueDate…) — INFERRED từ tên file, chưa đọc chi tiết nội dung transaction |
| `services/excel/excel.service.ts` | 1 (bọc quanh 2 write) | Import Excel — tạo `Document` hàng loạt + `ImportHistory`, đúng như mô tả trong `mongodb-transaction-setup-guide.md` §1 |

**`documentCode` được sinh TRƯỚC khi vào `withTransaction`** (qua `Counter.findOneAndUpdate` atomic, không truyền `session`) — CONFIRMED từ `document.service.ts` dòng gọi `generateDocumentCode()` đứng trước dòng `withTransaction(...)`. Hệ quả: nếu transaction sau đó bị abort (lỗi write Document/UserAudit), số thứ tự đã “cấp phát” từ Counter **không được hoàn trả** — tạo ra khoảng trống (gap) trong dãy số `documentCode` của 1 khoa/năm/loại, nhưng **không tạo trùng số** (đúng mục tiêu thiết kế ghi trong comment file `generateDocumentCode.ts`: “documentCode KHÔNG BAO GIỜ trùng”). Đây là đánh đổi có chủ đích (chấp nhận gap để tránh phức tạp hoá transaction), không phải bug.

---

## 10. Indexes — Tổng hợp toàn hệ thống

| Model | Có index ngoài `_id`? | Index nổi bật |
| --- | --- | --- |
| User | ✅ | compound filter+pagination, text search username |
| UserAudit | ✅ | 3 compound (field+createdAt), thiết kế lại có chủ đích |
| RefreshToken | ❌ **KHÔNG CÓ** | — (POTENTIAL RISK, mục 9.1) |
| PasswordResetToken | ✅ | unique token + TTL |
| Role | ❌ (chỉ unique `name`) | — |
| Permission | ❌ (chỉ unique `name`) | — |
| Policy | ❌ **KHÔNG CÓ** | — (POTENTIAL RISK, mục 4.7) |
| Department | ❌ (chỉ unique `code`) | bảng nhỏ, rủi ro thấp |
| Document | ✅ (8 index) | nhiều nhất hệ thống, nhưng thiếu index `isActive`/`deletedAt` |
| WorkflowTemplate | ❌ **KHÔNG CÓ** | — |
| WorkflowInstance | ❌ **KHÔNG CÓ** | — (POTENTIAL RISK cao nhất, mục 9.3) |
| Counter | ❌ (chỉ unique `key`) | đủ dùng, query luôn theo `key` |
| Asset | ✅ | department+status, category+status, text search |
| AssetCategory | ✅ | unique code, text search; thiếu index `parentCategory` |
| MedicalDeviceProfile | ✅ | unique asset (1-1), compound cron kiểm định |
| CalibrationRecord | ✅ | deviceProfile+calibratedAt |
| AssetAssignmentHistory | ✅ | asset+effectiveAt, toUser, toDepartment |
| Notification | ✅ | recipient+createdAt, recipient+isRead+createdAt, resourceType+resourceId |
| Upload | ❌ **KHÔNG CÓ** | — |
| ApiPerformance | ✅ | endpoint, createdAt, TTL 30 ngày |
| ImportHistory | ✅ | importedBy+createdAt, createdAt |
| **[MỚI DEV-071]** AssetMaintenancePlan | ✅ | asset+scheduledDate, scheduledDate+status |
| **[MỚI DEV-071]** Vendor | ✅ | name, isActive |
| **[MỚI DEV-071]** Contract | ✅ | vendor+createdAt, assets, status+endDate+expiryAlertSentAt |
| **[MỚI DEV-071]** ConsumableCategory | ✅ | unique code, parentCategory (hơn `AssetCategory`, mục 4.14) |
| **[MỚI DEV-071]** ConsumableItem | ✅ | unique compound department+name, department+isActive, category |
| **[MỚI DEV-071]** ConsumableRequest | ✅ | department+requestMonth, status |
| **[MỚI DEV-071]** ConsumableTransaction | ✅ | consumableItem+createdAt |
| **[MỚI DEV-071]** TwoFactorOtp | ✅ | unique-ish user+createdAt, TTL expiresAt |
| **[MỚI DEV-071]** DocumentPdfExport | ✅ | document+createdAt |
| **[MỚI DEV-071]** DocumentVersion | ✅ | document+versionNumber |
| **[MỚI 2026-10-23]** ItDeviceProfile | ✅ | unique asset (1-1), ipAddress, osName+osVersion |
| **[MỚI 2026-10-23]** SoftwareLicense | ✅ | isActive+softwareName, cron hết hạn, assets |
| **[MỚI 2026-10-23]** OperatorCertificate | ✅ | user+deviceCategory+isActive+expiresAt, cron alertSentAt |

**Tổng kết OBSERVED (SỬA DEV-071 — mẫu số đổi 21→31, tử số KHÔNG đổi; [CẬP NHẬT 2026-10-23] 3 model thêm sau đó đều CÓ index → 7/34 ≈ 21%)**: **7/31 model** không có bất kỳ
index bổ sung nào ngoài `_id` (`RefreshToken`, `Role`, `Permission`, `Policy`, `WorkflowTemplate`,
`WorkflowInstance`, `Upload` — cả 7 đều nằm trong nhóm 21 model gốc). **Cả 10 model mới (DEV-057→070) đều
CÓ index bổ sung** — không model nào trong nhóm mới thuộc diện “không có index ngoài `_id`”, khác biệt rõ so
với nhóm 21 model gốc (tỷ lệ thiếu index giảm từ 7/21 ≈ 33% xuống 7/31 ≈ 23%). Trong đó `RefreshToken`,
`Policy`, `WorkflowInstance` có evidence trực tiếp bị query theo field không có index ở tần suất cao
(login/refresh/logout, ABAC fallback, hộp thư chờ duyệt).

---

## 11. Data Validation — Tổng hợp theo tầng

| Tầng | Cơ chế | Phạm vi |
| --- | --- | --- |
| Schema (Mongoose) | `required`, `enum`, `unique`, `min`, `trim`, `uppercase`, `lowercase`, `sparse` | Shape cơ bản + 1 số ràng buộc giá trị (enum, min). **[SỬA DEV-071]** Claim gốc “KHÔNG có custom validator function nào” KHÔNG còn đúng — `ConsumableRequest.items` (mục 4.27) có 1 custom `validate:` function chặn mảng rỗng (`items.length>0`), thêm từ `DEV-067`. Vẫn là NGOẠI LỆ DUY NHẤT đã xác nhận (không thấy thêm nơi nào khác trong 10 model mới đọc ở DEV-071). |
| DTO (Zod) | `dto/<domain>/*.dto.ts`, middleware `validateBody/Params/Query` | Shape đầy đủ hơn schema (type coercion, custom rule Zod) — chạy TRƯỚC khi vào Service. Đã ghi nhận Phase 03: một số route bị comment out `validateQuery` (`GET /documents`, `GET /workflows/pending`). |
| Service (validator riêng) | `documents.validator.ts` và tương đương ở domain khác | Rule phụ thuộc dữ liệu DB (vd `referenceTo` phải cùng `department`, Role phải tồn tại khi tạo WorkflowTemplate) — Zod/Schema không làm được vì cần query DB. |

**Trùng lặp validation (OBSERVED)**: `category`/`subType`/`status` được validate ở CẢ 3 tầng (Mongoose `enum` + Zod DTO enum + service rule `DOCUMENT_RULES`) — không phải bug, là phòng thủ nhiều lớp hợp lý (defense in depth), nhưng nghĩa là sửa 1 enum value phải đồng bộ ở ít nhất 2-3 nơi (Mongoose schema + Zod DTO), rủi ro lệch nếu chỉ sửa 1 chỗ (UNKNOWN — chưa xác nhận có từng xảy ra lệch thật hay không, đây là rủi ro cấu trúc, không phải bug quan sát được).

**Thiếu validation ở tầng Schema cho `Mixed` field**: `Document.meta` và `Asset.specs` hoàn toàn không có ràng buộc shape ở DB — mọi validate phụ thuộc tầng trên (Zod/Service). Nếu Zod DTO có lỗ hổng hoặc route nào quên gắn `validateBody`, dữ liệu tuỳ ý có thể lọt vào field này.

---

## 12. Data Integrity

### 12.1 Hard-delete hàng loạt không kiểm tra tham chiếu — `DELETE /api/documents/delete-by-month` (CONFIRMED, phát hiện MỚI ở Phase 04)

```jsx
// document.service.ts: deleteDocumentsByMonthService
const query = { createdAt: {$gte, $lte}, ...buildDocumentFilter(filters) };
const result = await deleteDocumentsByFilter(query);   // Document.deleteMany(query) — KHÔNG dùng transaction
```

Route: `DELETE /api/documents/delete-by-month`, guard bằng `authorizePermission("DOCUMENT_DELETE")`, **không có `validateBody`** cho `month`/`year`/filter (comment trong route tự ghi “chưa xử lý ở đây”).

**Rủi ro (CONFIRMED theo cấu trúc dữ liệu)**: đây là hard-delete thật (`deleteMany`, không phải set `isActive:false`), không kiểm tra:

- `WorkflowInstance.documentId` đang trỏ tới Document bị xoá → dangling reference.
- `Document.referenceTo[]` của các Document KHÁC (không nằm trong khoảng tháng bị xoá) đang trỏ tới Document bị xoá → REPORT mồ côi PROPOSAL.
- `Notification.resourceId` (khi `resourceType="Document"`) trỏ tới Document đã xoá → lỗi khi FE cố deep-link.
- `Document.workflowInstanceId`/`Asset.relatedAsset` chiều ngược lại cũng có thể lệch.

Comment trong route tự thừa nhận đây là tính năng “P2.9 — Business Improvement, chưa xử lý validation” — cho thấy nhóm phát triển đã biết đây là tính năng chưa hoàn thiện, không phải oversight hoàn toàn không ai biết.

### 12.2 Hard-delete Asset không check `Document.relatedAsset` — comment lỗi thời (CONFIRMED, phát hiện MỚI ở Phase 04)

`hardDeleteAssetService` (`asset.service.ts`) có comment: *“Ghi chú cho Giai đoạn 3: khi đã có field liên kết Document↔︎Asset (`relatedAsset`), cần bổ sung thêm điều kiện chặn hard-delete… hiện tại (Giai đoạn 1) chưa có field đó nên chưa check được.”*

Đối chiếu thực tế: `Document.relatedAsset` **đã tồn tại trong schema hiện tại** (mục 4.9, Giai đoạn 3 đã triển khai — xác nhận qua `document.model.ts` và luồng `PROPOSE_REPAIR`/`syncAssetOnDocumentApproved` ở Phase 02). Nghĩa là điều kiện “Giai đoạn 3” mà comment nhắc tới đã xảy ra, nhưng code `hardDeleteAssetService` **chưa được cập nhật để thêm check** — `grep` xác nhận không có logic nào query `Document.countDocuments({relatedAsset:id})` hay tương tự trong file này.

**Rủi ro CONFIRMED**: hard-delete 1 Asset đang có Document (PROPOSE_REPAIR/MANUAL) tham chiếu qua `relatedAsset` sẽ để lại `Document.relatedAsset` là ObjectId mồ côi (asset không còn tồn tại) — không crash ngay (không có `.populate("relatedAsset")` bắt buộc ở mọi nơi đọc Document, nên không chắc gây lỗi runtime ngay lập tức — UNKNOWN mức độ ảnh hưởng thực tế), nhưng là dữ liệu sai lệch âm thầm đúng loại rủi ro mà `mongodb-transaction-setup-guide.md` mô tả ở mục 1 (dù đây không phải vấn đề transaction mà là vấn đề thiếu kiểm tra tham chiếu trước khi xoá).

### 12.3 RBAC — Role xoá được dù đang dùng trong Workflow Template/Instance (mở rộng phát hiện Phase 02)

Đã nêu ở mục 8.3: `deleteRoleService` chỉ check `User.countDocuments({role:id})`, không check `WorkflowTemplate`/`WorkflowInstance.steps[].role` (theo TÊN, vì đây là String không phải ObjectId). Không có cách nào để `deleteRoleService` biết Role này có đang được dùng trong 1 Template active hay không nếu không tự viết thêm 1 query `WorkflowTemplate.exists({"steps.role": role.name})` — **hiện tại KHÔNG có query như vậy** (CONFIRMED, không thấy trong `rbac.service.ts` phần đã đọc).

### 12.4 Guard tốt đã xác nhận (đối trọng, để khách quan)

- Xoá `Permission`/`Role` có guard đầy đủ chống dangling reference tới `User` (mục 8.3) — thiết kế tốt, có test-case tường minh trong comment (giải thích rõ bug đã từng xảy ra và cách sửa).
- `generateDocumentCode`/`getNextSequence` dùng atomic `findOneAndUpdate + $inc + upsert` — chống race condition đúng chuẩn MongoDB, không dùng `countDocuments` (tránh race condition kinh điển khi 2 request đọc cùng count rồi cùng +1).
- `hardDeleteAssetService` **có** 1 lớp bảo vệ (bắt buộc soft-delete trước + permission riêng `ASSET_DELETE_PERMANENT` — [CẬP NHẬT 2026-10-23] nay là `IT_ASSET_DELETE_PERMANENT`/`MEDICAL_ASSET_DELETE_PERMANENT`) dù chưa đủ (thiếu check `relatedAsset`, mục 12.2).
- `PasswordResetToken` dùng TTL index tự dọn dẹp — tránh tích luỹ dữ liệu vô hạn (khác `RefreshToken` không có cơ chế tương tự — **CONFIRMED bất đối xứng**: `RefreshToken` hết hạn (`expiresAt`) nhưng KHÔNG có TTL index, nghĩa là token hết hạn/`revoked:true` vẫn tồn tại vĩnh viễn trong collection cho tới khi có 1 job dọn dẹp thủ công nào đó — UNKNOWN liệu có cron/script nào làm việc này, không thấy trong `shared/cron/` theo Phase 01/02).

### 12.5 Concurrent update / Race condition khác

- `WorkflowInstance` approve step: đọc bằng `findById`, sửa field trong Node, rồi `wf.save({session})` trong transaction — đây là pattern **read-modify-write không có optimistic locking tường minh** (không dùng `versionKey`/`__v` check tường minh trong code, dù Mongoose mặc định có `__v` và `save()` sẽ tự check version nếu document bị sửa ở nơi khác giữa lúc đọc và lúc save — **INFERRED**: hành vi mặc định của Mongoose `VersionError` áp dụng, nhưng code KHÔNG bắt riêng `VersionError` để retry — nếu 2 approver duyệt đồng thời cùng 1 step, request thứ 2 có thể nhận lỗi `VersionError` ném ra ngoài `withTransaction` thay vì được xử lý gracefully — UNKNOWN vì chưa đọc phần bắt lỗi cụ thể quanh `approveStep`, để dành Phase 08/09 nếu cần đọc sâu).

---

## 13. Important Data Flows (bổ sung góc nhìn Database so với Phase 02)

### 13.1 Sinh `documentCode` (atomic, ngoài transaction chính)

```
Input: category, departmentId, (createdAt optional)
→ generateDocumentCode() [shared/utils/generateDocumentCode.ts]
  → Department.findById(departmentId)  — lấy deptCode, throw 404 nếu không có
  → prefix theo category (PR/RP/RF)
  → counterKey = `${category}-${departmentId}-${year}`
  → getNextSequence(counterKey) [shared/utils/getNext.ts]
    → Counter.findOneAndUpdate({key: counterKey}, {$inc:{seq:1}}, {new:true, upsert:true})  — ATOMIC, không transaction, không race condition
  → format: `${prefix}-${deptCode}-${year}-${seq padded 4 số}`
→ Output: string documentCode, dùng ngay sau đó trong withTransaction để tạo Document
```

### 13.2 Approve Workflow — điểm chạm DB chi tiết hơn Phase 02

```
Input: workflowId, userId, userRole, comment
→ WorkflowInstance.findById(workflowId)                     [KHÔNG có index hỗ trợ — dùng _id nên OK]
→ check status/role (in-memory, không query thêm)
→ withTransaction(session):
    wf.save({session})                                       [read-modify-write, xem 12.5]
    (nếu bước cuối) Document.findByIdAndUpdate(documentId, {workflowStatus}, {session})
→ (ngoài transaction, nếu bước cuối) syncAssetOnDocumentApproved
    → Asset.findByIdAndUpdate(...)  [có index department+status/category+status hỗ trợ nếu filter theo đó, nhưng update theo _id nên không cần]
→ (side-effect) Notification.create(...)                     [có index recipient+createdAt hỗ trợ đọc sau này]
```

---

## 14. Potential Database Risks — Tổng hợp ưu tiên

| # | Risk | Model/File | Mức độ (POTENTIAL, chưa benchmark) | Evidence |
| --- | --- | --- | --- | --- |
| 1 | `WorkflowInstance` không có index nào, bị query bằng `$expr` ở endpoint tần suất cao (hộp thư chờ duyệt) | `workflowInstance.model.ts`, `workflow.service.ts:getPendingApprovalsForRole` | CAO | Mục 9.3 |
| 2 | `RefreshToken` không có index trên `token`, không có TTL dọn token cũ/revoked | `refreshToken.model.ts` | TRUNG BÌNH–CAO (tăng dần theo thời gian, không tự dọn) | Mục 9.1, 12.4 |
| 3 | Hard-delete hàng loạt Document theo tháng không kiểm tra tham chiếu ngược (WorkflowInstance, referenceTo, Notification) | `deleteDocumentsByMonthService` | CAO (data integrity, không phải performance) | Mục 12.1 |
| 4 | Hard-delete Asset không check `Document.relatedAsset` dù field đã tồn tại (comment lỗi thời) | `hardDeleteAssetService` | TRUNG BÌNH (data integrity) | Mục 12.2 |
| 5 | Xoá Role không check `WorkflowTemplate/WorkflowInstance.steps[].role` theo tên | `deleteRoleService` | TRUNG BÌNH (mở rộng rủi ro đã biết ở Phase 02) | Mục 12.3 |
| 6 | `Policy` không có index trên `resource+action`, query mỗi lần ABAC fallback | `policy.model.ts` | THẤP–TRUNG BÌNH (phụ thuộc số lượng Policy thực tế) | Mục 4.7 |
| 7 | `Document` không có index trên `isActive`/`deletedAt` dù dashboard lọc theo 2 field này thường xuyên | `document.model.ts` | TRUNG BÌNH | Mục 9.2 |
| 8 | `Upload` không có index nào | `upload.model.ts` | THẤP (chưa rõ pattern truy vấn thực tế) | Mục 4.19 |
| 9 | Read-modify-write trên `WorkflowInstance` không có xử lý `VersionError` tường minh khi approve đồng thời | `workflow.service.ts:approveStep` | UNKNOWN mức độ (chưa đọc error-handling chi tiết quanh hàm) | Mục 12.5 |
| 10 | MongoDB replica set — vẫn CHƯA XÁC MINH môi trường production thực tế có đáp ứng (bắt buộc cho toàn bộ 5 file dùng `withTransaction`) | `withTransaction.ts`, `mongodb-transaction-setup-guide.md` | KHÔNG XÁC ĐỊNH ĐƯỢC MỨC ĐỘ (nhị phân: hoặc hoạt động hoàn toàn, hoặc lỗi runtime hoàn toàn ở 5 file) | Mục 2.1, carry-over Phase 02/03 |

---

## 15. Unknowns (chuyển sang phase sau)

- MongoDB có đang chạy replica set ở môi trường thực tế (dev/production) hay không — **vẫn chưa xác minh được từ source code** (chỉ có hướng dẫn setup cho local Windows dev, không phải xác nhận môi trường thật đang chạy gì).
- Nội dung chi tiết `updateDocumentService`/`deleteDocumentService` (câu lệnh Mongo cụ thể, có gọi `countReportsByProposal` trước khi xoá PROPOSAL hay không) — carry-over Phase 03.
- Chi tiết `bulkWrite` trong `excel.service.ts` (câu lệnh cụ thể, có transaction bao ngoài đúng cách hay không ngoài đoạn đã xác nhận ở dòng ~512).
- Có cron/script nào dọn `RefreshToken` hết hạn/revoked hay không (không thấy trong `shared/cron/` ở các phase trước, nhưng `shared/cron/` chưa được đọc toàn bộ file-by-file ở phase nào).
- Xử lý `VersionError` (Mongoose optimistic concurrency) quanh `approveStep` — có bắt riêng để retry hay để lỗi ném thẳng ra `error.middleware.ts`.
- ~~Custom validator function (`validate:` option) ở tầng Mongoose schema — chưa grep xác nhận có/không trong toàn bộ `models/`~~ — **[RESOLVED DEV-071]** CONFIRMED có 1 nơi: `ConsumableRequest.items` (mục 4.27, Mục 5).
- Guard cụ thể trước khi `policy.deleteOne()` trong `rbac.service.ts` (có check Policy đang được dùng ở đâu không, vì Policy không có “consumer” rõ ràng như Role/Permission).
- Asset soft-delete (`deleteAssetService`) — câu lệnh Mongo cụ thể chưa đọc trực tiếp (chỉ suy luận từ comment ở hard-delete).
- **[MỚI DEV-071]** Thuật toán cụ thể dùng để sinh `DocumentPdfExport.contentHash`/`signature` (tên hàm hash/sign, có phải HMAC hay chỉ SHA-256 thuần) — chưa đọc `documentPdfExport.service.ts`/util liên quan.
- **[MỚI DEV-071]** `TwoFactorOtp.attempts` — giới hạn số lần thử sai tối đa được enforce ở tầng nào (Service hay chỉ đếm mà không chặn) — chưa đọc `auths.service.ts` phần xác thực OTP.
- **[MỚI DEV-071]** Nội dung cụ thể `shared/cron/contractAlerts.cron.ts`/`consumableAlerts.cron.ts` (tần suất chạy, logic set `expiryAlertSentAt`/`lowStockAlertSentAt`) — chỉ xác nhận 2 file này TỒN TẠI (grep), chưa đọc nội dung.

---

**PHASE 04 COMPLETED**