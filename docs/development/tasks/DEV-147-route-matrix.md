# DEV-147 — Ma trận route × permission (Đợt 0)

> Sinh tự động ngày 2026-12-13 bằng quét AST (TypeScript compiler API) toàn bộ `backend/src/routes/**` + `app.ts` (tiền tố mount). Đây là ảnh chụp tại thời điểm 2026-12-13 (script quét là script tạm, CHƯA lưu vào repo) — route đổi thì ma trận này lỗi thời, không phải nguồn sự thật; nguồn sự thật là `backend/src/routes/**`. Route của module Tài sản (`buildAssetModuleRouter`) được nhân đôi cho `/api/it-assets` và `/api/medical-assets`, quyền động `p()/c()/m()` đã được giải thành tên thật. Cột "Guard khác" liệt kê middleware còn lại (validate, rate limit, upload, phạm vi loại tài sản). Quyền kiểm bên trong service/controller KHÔNG hiện ở đây (xem mục "Quyền kiểm ngoài route" trong DEV-147.md).

Tổng: **286 dòng** (250 route khai báo, tài sản nhân đôi). `ADMIN` (role hệ thống `isSystemRole`) bỏ qua mọi `authorizePermission` (có ghi `ADMIN_BYPASS` khi thiếu quyền thật).

## /api/assets (2)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/assets/lookup-options` | IT_ASSET_VIEW \| MEDICAL_ASSET_VIEW | validate:Query | assets/assetLookup.routes.ts:18 |
| GET | `/api/assets/lookup-options/:id` | IT_ASSET_VIEW \| MEDICAL_ASSET_VIEW | validate:Params | assets/assetLookup.routes.ts:30 |

## /api/auths (12)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| POST | `/api/auths/2fa/confirm` | — (chỉ đăng nhập) | validate:Body · authRateLimiter | auth/auth.routes.ts:90 |
| POST | `/api/auths/2fa/disable` | — (chỉ đăng nhập) | validate:Body | auth/auth.routes.ts:91 |
| POST | `/api/auths/2fa/enable` | — (chỉ đăng nhập) | authRateLimiter | auth/auth.routes.ts:89 |
| POST | `/api/auths/forgot-password` | — (công khai) ⚠ không authenticate | validate:Body | auth/auth.routes.ts:71 |
| POST | `/api/auths/login` | — (công khai) ⚠ không authenticate | validate:Body · authRateLimiter | auth/auth.routes.ts:61 |
| POST | `/api/auths/login/verify-otp` | — (công khai) ⚠ không authenticate | validate:Body · authRateLimiter | auth/auth.routes.ts:86 |
| POST | `/api/auths/logout` | — (chỉ đăng nhập) | validate:Body | auth/auth.routes.ts:70 |
| POST | `/api/auths/refresh-token` | — (công khai) ⚠ không authenticate | validate:Body · authRateLimiter | auth/auth.routes.ts:62 |
| POST | `/api/auths/register` | — (công khai) ⚠ không authenticate | validate:Body · requireSelfRegisterEnabled, authRateLimiter | auth/auth.routes.ts:60 |
| POST | `/api/auths/reset-password` | — (công khai) ⚠ không authenticate | validate:Body · authRateLimiter | auth/auth.routes.ts:77 |
| GET | `/api/auths/sessions` | — (chỉ đăng nhập) |  | auth/auth.routes.ts:99 |
| DELETE | `/api/auths/sessions/:id` | — (chỉ đăng nhập) | validate:Params | auth/auth.routes.ts:100 |

## /api/contracts (10)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/contracts` | CONTRACT_VIEW | validate:Query | vendors/contract.routes.ts:40 |
| POST | `/api/contracts` | CONTRACT_CREATE | validate:Body | vendors/contract.routes.ts:32 |
| GET | `/api/contracts/:id` | CONTRACT_VIEW | validate:Params | vendors/contract.routes.ts:84 |
| PUT | `/api/contracts/:id` | CONTRACT_UPDATE | validate:Params+Body | vendors/contract.routes.ts:92 |
| PATCH | `/api/contracts/:id/cancel` | CONTRACT_UPDATE | validate:Params+Body | vendors/contract.routes.ts:101 |
| PATCH | `/api/contracts/:id/restore` | CONTRACT_RESTORE | validate:Params | vendors/contract.routes.ts:113 |
| POST | `/api/contracts/alerts/run` | CONTRACT_ALERTS_TRIGGER |  | vendors/contract.routes.ts:77 |
| GET | `/api/contracts/asset/:assetId` | CONTRACT_VIEW | validate:Params | vendors/contract.routes.ts:50 |
| POST | `/api/contracts/bulk-cancel` | CONTRACT_UPDATE | validate:Body | vendors/contract.routes.ts:60 |
| POST | `/api/contracts/bulk-restore` | CONTRACT_RESTORE | validate:Body | vendors/contract.routes.ts:69 |

## /api/dashboard (15)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/dashboard/admin-summary` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:25 |
| GET | `/api/dashboard/assets/maintenance-overdue` | DASHBOARD_READ | authorizeAssetTypeQuery() | dashboard/dashboard.route.ts:38 |
| GET | `/api/dashboard/assets/summary` | DASHBOARD_READ | authorizeAssetTypeQuery() | dashboard/dashboard.route.ts:36 |
| GET | `/api/dashboard/assets/warranty-expiring` | DASHBOARD_READ | authorizeAssetTypeQuery() | dashboard/dashboard.route.ts:37 |
| GET | `/api/dashboard/department/:departmentId` | DASHBOARD_READ (+ khoa khác cần `DASHBOARD_VIEW_ALL_DEPARTMENTS`/ADMIN, kiểm ở controller — DEV-154) |  | dashboard/dashboard.route.ts:26 |
| GET | `/api/dashboard/device-stats` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:31 |
| GET | `/api/dashboard/kpi/device-damage-trend` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:28 |
| GET | `/api/dashboard/kpi/proposal-conversion` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:27 |
| GET | `/api/dashboard/kpi/top-damaged-devices` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:29 |
| GET | `/api/dashboard/kpi/top-damaged-inks` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:30 |
| GET | `/api/dashboard/medical-devices/by-class` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:47 |
| GET | `/api/dashboard/medical-devices/calibration-due` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:45 |
| GET | `/api/dashboard/medical-devices/summary` | DASHBOARD_READ |  | dashboard/dashboard.route.ts:44 |
| POST | `/api/dashboard/weekly-report/run` | DASHBOARD_WEEKLY_REPORT_TRIGGER |  | dashboard/dashboard.route.ts:55 |
| GET | `/api/dashboard/workflow/overdue-approvals` | DASHBOARD_READ (+ mọi khoa cần `DASHBOARD_VIEW_ALL_DEPARTMENTS`/ADMIN, người khác chỉ khoa mình — DEV-154) |  | dashboard/dashboard.route.ts:51 |

## /api/departments (8)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/departments` | DEPARTMENT_VIEW | validate:Query | departments/department.routes.ts:32 |
| POST | `/api/departments` | DEPARTMENT_CREATE | validate:Body | departments/department.routes.ts:28 |
| DELETE | `/api/departments/:id` | DEPARTMENT_DELETE | validate:Params | departments/department.routes.ts:54 |
| GET | `/api/departments/:id` | DEPARTMENT_VIEW_DETAIL | validate:Params | departments/department.routes.ts:52 |
| PUT | `/api/departments/:id` | DEPARTMENT_UPDATE | validate:Params+Body | departments/department.routes.ts:53 |
| PATCH | `/api/departments/:id/restore` | DEPARTMENT_RESTORE | validate:Params | departments/department.routes.ts:57 |
| POST | `/api/departments/bulk-delete` | DEPARTMENT_DELETE | validate:Body | departments/department.routes.ts:35 |
| POST | `/api/departments/bulk-restore` | DEPARTMENT_RESTORE | validate:Body | departments/department.routes.ts:44 |

## /api/documents (16)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/documents` | DOCUMENT_VIEW | validate:Query | documents/document.route.ts:56 |
| DELETE | `/api/documents/:id` | DOCUMENT_DELETE | validate:Params | documents/document.route.ts:221 |
| GET | `/api/documents/:id` | DOCUMENT_VIEW_DETAIL \| DOCUMENT_VIEW_ALL_DEPARTMENTS | validate:Params · loadDocument | documents/document.route.ts:122 |
| PUT | `/api/documents/:id` | DOCUMENT_UPDATE | validate:Params+Body | documents/document.route.ts:135 |
| GET | `/api/documents/:id/export-pdf` | DOCUMENT_VIEW_DETAIL \| DOCUMENT_VIEW_ALL_DEPARTMENTS | validate:Params · loadDocument | documents/document.route.ts:169 |
| GET | `/api/documents/:id/paper` | DOCUMENT_VIEW_DETAIL \| DOCUMENT_VIEW_ALL_DEPARTMENTS | validate:Params · loadDocument | documents/document.route.ts:184 |
| GET | `/api/documents/:id/versions` | DOCUMENT_VIEW_DETAIL \| DOCUMENT_VIEW_ALL_DEPARTMENTS | validate:Params · loadDocument | documents/document.route.ts:152 |
| GET | `/api/documents/:proposalId/reports` | DOCUMENT_VIEW | validate:Params | documents/document.route.ts:239 |
| POST | `/api/documents/bulk-delete` | DOCUMENT_DELETE | validate:Body | documents/document.route.ts:70 |
| POST | `/api/documents/bulk-fill-reports` | DOCUMENT_UPDATE | validate:Body | documents/document.route.ts:80 |
| POST | `/api/documents/bulk-restore` | DOCUMENT_UPDATE | validate:Body | documents/document.route.ts:88 |
| DELETE | `/api/documents/delete-by-month` | DOCUMENT_DELETE | validate:Body | documents/document.route.ts:213 |
| POST | `/api/documents/paper-draft` | DOCUMENT_CREATE | validate:Body | documents/document.route.ts:46 |
| GET | `/api/documents/pdf-exports/:exportId/verify` | DOCUMENT_VIEW | validate:Params | documents/document.route.ts:201 |
| POST | `/api/documents/proposal` | DOCUMENT_CREATE | validate:Body | documents/document.route.ts:35 |
| PATCH | `/api/documents/restore/:id` | DOCUMENT_UPDATE | validate:Params | documents/document.route.ts:229 |

## /api/export (5)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| POST | `/api/export/departments/sync-from-excel` | EXCEL_DEPARTMENT_SYNC | uploadExcel.single("file") | excel/excel.route.ts:30 |
| GET | `/api/export/export-documents-excel` | DOCUMENT_EXCEL_EXPORT |  | excel/excel.route.ts:15 |
| GET | `/api/export/import-history` | DOCUMENT_EXCEL_HISTORY |  | excel/excel.route.ts:39 |
| POST | `/api/export/import-proposal` | DOCUMENT_EXCEL_IMPORT | uploadExcel.single("file") | excel/excel.route.ts:22 |
| GET | `/api/export/template` | DOCUMENT_EXCEL_TEMPLATE |  | excel/excel.route.ts:18 |

## /api/inventory (23)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| POST | `/api/inventory/alerts/run` | CONSUMABLE_ALERTS_TRIGGER |  | inventory/inventory.routes.ts:56 |
| GET | `/api/inventory/categories` | CONSUMABLE_CATEGORY_VIEW | validate:Query | inventory/inventory.routes.ts:144 |
| POST | `/api/inventory/categories` | CONSUMABLE_CATEGORY_CREATE | validate:Body | inventory/inventory.routes.ts:136 |
| DELETE | `/api/inventory/categories/:id` | CONSUMABLE_CATEGORY_DELETE | validate:Params | inventory/inventory.routes.ts:187 |
| GET | `/api/inventory/categories/:id` | CONSUMABLE_CATEGORY_VIEW | validate:Params | inventory/inventory.routes.ts:170 |
| PUT | `/api/inventory/categories/:id` | CONSUMABLE_CATEGORY_UPDATE | validate:Params+Body | inventory/inventory.routes.ts:178 |
| PATCH | `/api/inventory/categories/:id/restore` | CONSUMABLE_CATEGORY_UPDATE | validate:Params | inventory/inventory.routes.ts:195 |
| POST | `/api/inventory/categories/bulk-delete` | CONSUMABLE_CATEGORY_DELETE | validate:Body | inventory/inventory.routes.ts:153 |
| POST | `/api/inventory/categories/bulk-restore` | CONSUMABLE_CATEGORY_UPDATE | validate:Body | inventory/inventory.routes.ts:162 |
| GET | `/api/inventory/items` | CONSUMABLE_VIEW | validate:Query | inventory/inventory.routes.ts:71 |
| POST | `/api/inventory/items` | CONSUMABLE_CREATE | validate:Body | inventory/inventory.routes.ts:63 |
| GET | `/api/inventory/items/:id` | CONSUMABLE_VIEW | validate:Params | inventory/inventory.routes.ts:97 |
| PUT | `/api/inventory/items/:id` | CONSUMABLE_UPDATE | validate:Params+Body | inventory/inventory.routes.ts:105 |
| GET | `/api/inventory/items/:id/transactions` | CONSUMABLE_VIEW | validate:Params+Query | inventory/inventory.routes.ts:123 |
| POST | `/api/inventory/items/:id/transactions` | CONSUMABLE_TRANSACTION_CREATE | validate:Params+Body | inventory/inventory.routes.ts:114 |
| POST | `/api/inventory/items/bulk-delete` | CONSUMABLE_UPDATE | validate:Body | inventory/inventory.routes.ts:80 |
| POST | `/api/inventory/items/bulk-restore` | CONSUMABLE_UPDATE | validate:Body | inventory/inventory.routes.ts:89 |
| GET | `/api/inventory/requests` | CONSUMABLE_REQUEST_VIEW | validate:Query | inventory/inventory.routes.ts:215 |
| POST | `/api/inventory/requests` | CONSUMABLE_REQUEST_CREATE | validate:Body | inventory/inventory.routes.ts:207 |
| GET | `/api/inventory/requests/:id` | CONSUMABLE_REQUEST_VIEW | validate:Params | inventory/inventory.routes.ts:223 |
| PUT | `/api/inventory/requests/:id` | CONSUMABLE_REQUEST_UPDATE | validate:Params+Body | inventory/inventory.routes.ts:231 |
| PATCH | `/api/inventory/requests/:id/cancel` | CONSUMABLE_REQUEST_UPDATE | validate:Params | inventory/inventory.routes.ts:248 |
| PATCH | `/api/inventory/requests/:id/fulfill` | CONSUMABLE_REQUEST_FULFILL | validate:Params | inventory/inventory.routes.ts:240 |

## /api/it-assets (38)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/it-assets` | IT_ASSET_VIEW | validate:Query | assets/assetModule.routes.ts:376 |
| POST | `/api/it-assets` | IT_ASSET_CREATE | validate:Body | assets/assetModule.routes.ts:375 |
| GET | `/api/it-assets/:assetId/profile` | IT_ASSET_VIEW_DETAIL | validate:Params · requireAssetInScope("assetId") | assets/assetModule.routes.ts:346 |
| PUT | `/api/it-assets/:assetId/profile` | IT_ASSET_UPDATE | validate:Params+Body · requireAssetInScope("assetId") | assets/assetModule.routes.ts:354 |
| DELETE | `/api/it-assets/:id` | IT_ASSET_DELETE | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:398 |
| GET | `/api/it-assets/:id` | IT_ASSET_VIEW_DETAIL | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:388 |
| PUT | `/api/it-assets/:id` | IT_ASSET_UPDATE | validate:Params+Body · requireAssetInScope() | assets/assetModule.routes.ts:389 |
| POST | `/api/it-assets/:id/assign` | IT_ASSET_ASSIGN | validate:Params+Body · requireAssetInScope() | assets/assetModule.routes.ts:403 |
| GET | `/api/it-assets/:id/assignment-history` | IT_ASSET_VIEW_DETAIL | validate:Params+Query · requireAssetInScope() | assets/assetModule.routes.ts:430 |
| POST | `/api/it-assets/:id/check-in` | IT_ASSET_INVENTORY_CHECK | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:440 |
| GET | `/api/it-assets/:id/documents` | DOCUMENT_VIEW | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:442 |
| DELETE | `/api/it-assets/:id/permanent` | IT_ASSET_DELETE_PERMANENT | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:400 |
| GET | `/api/it-assets/:id/qrcode` | IT_ASSET_VIEW_DETAIL | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:439 |
| PATCH | `/api/it-assets/:id/restore` | IT_ASSET_UPDATE | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:401 |
| POST | `/api/it-assets/:id/return` | IT_ASSET_ASSIGN | validate:Params+Body · requireAssetInScope() | assets/assetModule.routes.ts:421 |
| POST | `/api/it-assets/:id/transfer` | IT_ASSET_ASSIGN | validate:Params+Body · requireAssetInScope() | assets/assetModule.routes.ts:412 |
| POST | `/api/it-assets/alerts/run` | IT_ASSET_ALERTS_TRIGGER |  | assets/assetModule.routes.ts:382 |
| POST | `/api/it-assets/bulk-delete` | IT_ASSET_DELETE | validate:Body | assets/assetModule.routes.ts:377 |
| POST | `/api/it-assets/bulk-restore` | IT_ASSET_UPDATE | validate:Body | assets/assetModule.routes.ts:378 |
| GET | `/api/it-assets/categories` | IT_ASSET_CATEGORY_VIEW | validate:Query | assets/assetModule.routes.ts:147 |
| POST | `/api/it-assets/categories` | IT_ASSET_CATEGORY_CREATE | validate:Body | assets/assetModule.routes.ts:146 |
| DELETE | `/api/it-assets/categories/:id` | IT_ASSET_CATEGORY_DELETE | validate:Params · requireCategoryInScope() | assets/assetModule.routes.ts:160 |
| GET | `/api/it-assets/categories/:id` | IT_ASSET_CATEGORY_VIEW | validate:Params · requireCategoryInScope() | assets/assetModule.routes.ts:150 |
| PUT | `/api/it-assets/categories/:id` | IT_ASSET_CATEGORY_UPDATE | validate:Params+Body · requireCategoryInScope() | assets/assetModule.routes.ts:151 |
| DELETE | `/api/it-assets/categories/:id/permanent` | IT_ASSET_CATEGORY_DELETE_PERMANENT | validate:Params · requireCategoryInScope() | assets/assetModule.routes.ts:161 |
| PATCH | `/api/it-assets/categories/:id/restore` | IT_ASSET_CATEGORY_UPDATE | validate:Params · requireCategoryInScope() | assets/assetModule.routes.ts:169 |
| POST | `/api/it-assets/categories/bulk-delete` | IT_ASSET_CATEGORY_DELETE | validate:Body | assets/assetModule.routes.ts:148 |
| POST | `/api/it-assets/categories/bulk-restore` | IT_ASSET_CATEGORY_UPDATE | validate:Body | assets/assetModule.routes.ts:149 |
| GET | `/api/it-assets/export` | IT_ASSET_EXCEL_EXPORT |  | assets/assetModule.routes.ts:379 |
| POST | `/api/it-assets/import` | IT_ASSET_EXCEL_IMPORT | uploadExcel.single("file") | assets/assetModule.routes.ts:381 |
| GET | `/api/it-assets/import/template` | IT_ASSET_EXCEL_IMPORT |  | assets/assetModule.routes.ts:380 |
| GET | `/api/it-assets/lookup/:assetCode` | IT_ASSET_INVENTORY_CHECK |  | assets/assetModule.routes.ts:383 |
| PUT | `/api/it-assets/maintenance-plans/:id` | IT_ASSET_MAINTENANCE_PLAN_UPDATE | validate:Params+Body · requireMaintenancePlanInScope() | assets/assetModule.routes.ts:197 |
| PATCH | `/api/it-assets/maintenance-plans/:id/cancel` | IT_ASSET_MAINTENANCE_PLAN_UPDATE | validate:Params+Body · requireMaintenancePlanInScope() | assets/assetModule.routes.ts:215 |
| PATCH | `/api/it-assets/maintenance-plans/:id/complete` | IT_ASSET_MAINTENANCE_PLAN_UPDATE | validate:Params+Body · requireMaintenancePlanInScope() | assets/assetModule.routes.ts:206 |
| GET | `/api/it-assets/maintenance-plans/asset/:assetId` | IT_ASSET_MAINTENANCE_PLAN_VIEW | validate:Params+Query · requireAssetInScope("assetId") | assets/assetModule.routes.ts:188 |
| POST | `/api/it-assets/maintenance-plans/asset/:assetId` | IT_ASSET_MAINTENANCE_PLAN_CREATE | validate:Params+Body · requireAssetInScope("assetId") | assets/assetModule.routes.ts:179 |
| GET | `/api/it-assets/maintenance-plans/calendar` | IT_ASSET_MAINTENANCE_PLAN_VIEW | validate:Query | assets/assetModule.routes.ts:178 |

## /api/medical-assets (50)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/medical-assets` | MEDICAL_ASSET_VIEW | validate:Query | assets/assetModule.routes.ts:376 |
| POST | `/api/medical-assets` | MEDICAL_ASSET_CREATE | validate:Body | assets/assetModule.routes.ts:375 |
| GET | `/api/medical-assets/:assetId/calibration-records` | MEDICAL_DEVICE_VIEW | validate:Params · requireAssetInScope("assetId") | assets/assetModule.routes.ts:313 |
| POST | `/api/medical-assets/:assetId/calibration-records` | MEDICAL_DEVICE_CALIBRATE | validate:Params+Body · requireAssetInScope("assetId"), certificateUploader.single("certificateFile") | assets/assetModule.routes.ts:303 |
| PUT | `/api/medical-assets/:assetId/calibration-records/:recordId/certificate` | MEDICAL_DEVICE_CALIBRATE | validate:Params+Body · requireAssetInScope("assetId"), certificateUploader.single("certificateFile") | assets/assetModule.routes.ts:329 |
| GET | `/api/medical-assets/:assetId/calibration-records/:recordId/certificate/download` | MEDICAL_DEVICE_VIEW | validate:Params · requireAssetInScope("assetId") | assets/assetModule.routes.ts:321 |
| GET | `/api/medical-assets/:assetId/profile` | MEDICAL_DEVICE_VIEW | validate:Params · requireAssetInScope("assetId") | assets/assetModule.routes.ts:286 |
| POST | `/api/medical-assets/:assetId/profile` | MEDICAL_DEVICE_CREATE | validate:Params+Body · requireAssetInScope("assetId") | assets/assetModule.routes.ts:277 |
| PUT | `/api/medical-assets/:assetId/profile` | MEDICAL_DEVICE_UPDATE | validate:Params+Body · requireAssetInScope("assetId") | assets/assetModule.routes.ts:294 |
| DELETE | `/api/medical-assets/:id` | MEDICAL_ASSET_DELETE | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:398 |
| GET | `/api/medical-assets/:id` | MEDICAL_ASSET_VIEW_DETAIL | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:388 |
| PUT | `/api/medical-assets/:id` | MEDICAL_ASSET_UPDATE | validate:Params+Body · requireAssetInScope() | assets/assetModule.routes.ts:389 |
| POST | `/api/medical-assets/:id/assign` | MEDICAL_ASSET_ASSIGN | validate:Params+Body · requireAssetInScope() | assets/assetModule.routes.ts:403 |
| GET | `/api/medical-assets/:id/assignment-history` | MEDICAL_ASSET_VIEW_DETAIL | validate:Params+Query · requireAssetInScope() | assets/assetModule.routes.ts:430 |
| POST | `/api/medical-assets/:id/check-in` | MEDICAL_ASSET_INVENTORY_CHECK | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:440 |
| GET | `/api/medical-assets/:id/documents` | DOCUMENT_VIEW | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:442 |
| DELETE | `/api/medical-assets/:id/permanent` | MEDICAL_ASSET_DELETE_PERMANENT | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:400 |
| GET | `/api/medical-assets/:id/qrcode` | MEDICAL_ASSET_VIEW_DETAIL | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:439 |
| PATCH | `/api/medical-assets/:id/restore` | MEDICAL_ASSET_UPDATE | validate:Params · requireAssetInScope() | assets/assetModule.routes.ts:401 |
| POST | `/api/medical-assets/:id/return` | MEDICAL_ASSET_ASSIGN | validate:Params+Body · requireAssetInScope() | assets/assetModule.routes.ts:421 |
| POST | `/api/medical-assets/:id/transfer` | MEDICAL_ASSET_ASSIGN | validate:Params+Body · requireAssetInScope() | assets/assetModule.routes.ts:412 |
| POST | `/api/medical-assets/alerts/run` | MEDICAL_ASSET_ALERTS_TRIGGER |  | assets/assetModule.routes.ts:382 |
| POST | `/api/medical-assets/bulk-delete` | MEDICAL_ASSET_DELETE | validate:Body | assets/assetModule.routes.ts:377 |
| POST | `/api/medical-assets/bulk-restore` | MEDICAL_ASSET_UPDATE | validate:Body | assets/assetModule.routes.ts:378 |
| POST | `/api/medical-assets/calibration-alerts/run` | MEDICAL_DEVICE_ALERTS_TRIGGER |  | assets/assetModule.routes.ts:235 |
| GET | `/api/medical-assets/categories` | MEDICAL_ASSET_CATEGORY_VIEW | validate:Query | assets/assetModule.routes.ts:147 |
| POST | `/api/medical-assets/categories` | MEDICAL_ASSET_CATEGORY_CREATE | validate:Body | assets/assetModule.routes.ts:146 |
| DELETE | `/api/medical-assets/categories/:id` | MEDICAL_ASSET_CATEGORY_DELETE | validate:Params · requireCategoryInScope() | assets/assetModule.routes.ts:160 |
| GET | `/api/medical-assets/categories/:id` | MEDICAL_ASSET_CATEGORY_VIEW | validate:Params · requireCategoryInScope() | assets/assetModule.routes.ts:150 |
| PUT | `/api/medical-assets/categories/:id` | MEDICAL_ASSET_CATEGORY_UPDATE | validate:Params+Body · requireCategoryInScope() | assets/assetModule.routes.ts:151 |
| DELETE | `/api/medical-assets/categories/:id/permanent` | MEDICAL_ASSET_CATEGORY_DELETE_PERMANENT | validate:Params · requireCategoryInScope() | assets/assetModule.routes.ts:161 |
| PATCH | `/api/medical-assets/categories/:id/restore` | MEDICAL_ASSET_CATEGORY_UPDATE | validate:Params · requireCategoryInScope() | assets/assetModule.routes.ts:169 |
| POST | `/api/medical-assets/categories/bulk-delete` | MEDICAL_ASSET_CATEGORY_DELETE | validate:Body | assets/assetModule.routes.ts:148 |
| POST | `/api/medical-assets/categories/bulk-restore` | MEDICAL_ASSET_CATEGORY_UPDATE | validate:Body | assets/assetModule.routes.ts:149 |
| GET | `/api/medical-assets/export` | MEDICAL_ASSET_EXCEL_EXPORT |  | assets/assetModule.routes.ts:379 |
| POST | `/api/medical-assets/import` | MEDICAL_ASSET_EXCEL_IMPORT | uploadExcel.single("file") | assets/assetModule.routes.ts:381 |
| GET | `/api/medical-assets/import/template` | MEDICAL_ASSET_EXCEL_IMPORT |  | assets/assetModule.routes.ts:380 |
| GET | `/api/medical-assets/lookup/:assetCode` | MEDICAL_ASSET_INVENTORY_CHECK |  | assets/assetModule.routes.ts:383 |
| PUT | `/api/medical-assets/maintenance-plans/:id` | MEDICAL_ASSET_MAINTENANCE_PLAN_UPDATE | validate:Params+Body · requireMaintenancePlanInScope() | assets/assetModule.routes.ts:197 |
| PATCH | `/api/medical-assets/maintenance-plans/:id/cancel` | MEDICAL_ASSET_MAINTENANCE_PLAN_UPDATE | validate:Params+Body · requireMaintenancePlanInScope() | assets/assetModule.routes.ts:215 |
| PATCH | `/api/medical-assets/maintenance-plans/:id/complete` | MEDICAL_ASSET_MAINTENANCE_PLAN_UPDATE | validate:Params+Body · requireMaintenancePlanInScope() | assets/assetModule.routes.ts:206 |
| GET | `/api/medical-assets/maintenance-plans/asset/:assetId` | MEDICAL_ASSET_MAINTENANCE_PLAN_VIEW | validate:Params+Query · requireAssetInScope("assetId") | assets/assetModule.routes.ts:188 |
| POST | `/api/medical-assets/maintenance-plans/asset/:assetId` | MEDICAL_ASSET_MAINTENANCE_PLAN_CREATE | validate:Params+Body · requireAssetInScope("assetId") | assets/assetModule.routes.ts:179 |
| GET | `/api/medical-assets/maintenance-plans/calendar` | MEDICAL_ASSET_MAINTENANCE_PLAN_VIEW | validate:Query | assets/assetModule.routes.ts:178 |
| GET | `/api/medical-assets/operator-certificates` | OPERATOR_CERTIFICATE_VIEW | validate:Query | assets/assetModule.routes.ts:240 |
| POST | `/api/medical-assets/operator-certificates` | OPERATOR_CERTIFICATE_CREATE | validate:Body | assets/assetModule.routes.ts:239 |
| DELETE | `/api/medical-assets/operator-certificates/:id` | OPERATOR_CERTIFICATE_REVOKE | validate:Params · requireOperatorCertificateInScope() | assets/assetModule.routes.ts:266 |
| PATCH | `/api/medical-assets/operator-certificates/:id` | OPERATOR_CERTIFICATE_UPDATE | validate:Params+Body · requireOperatorCertificateInScope() | assets/assetModule.routes.ts:248 |
| PATCH | `/api/medical-assets/operator-certificates/:id/revoke` | OPERATOR_CERTIFICATE_REVOKE | validate:Params+Body · requireOperatorCertificateInScope() | assets/assetModule.routes.ts:257 |
| GET | `/api/medical-assets/operator-certificates/certified-users` | OPERATOR_CERTIFICATE_VIEW | validate:Query | assets/assetModule.routes.ts:241 |

## /api/notifications (7)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/notifications` | — (chỉ đăng nhập) | validate:Query | notifications/notification.routes.ts:29 |
| DELETE | `/api/notifications/:id` | — (chỉ đăng nhập) | validate:Params | notifications/notification.routes.ts:67 |
| PATCH | `/api/notifications/:id/read` | — (chỉ đăng nhập) | validate:Params | notifications/notification.routes.ts:58 |
| GET | `/api/notifications/admin` | NOTIFICATION_VIEW_ALL | validate:Query | notifications/notification.routes.ts:42 |
| POST | `/api/notifications/broadcast` | NOTIFICATION_BROADCAST | validate:Body | notifications/notification.routes.ts:50 |
| PATCH | `/api/notifications/read-all` | — (chỉ đăng nhập) |  | notifications/notification.routes.ts:65 |
| GET | `/api/notifications/unread-count` | — (chỉ đăng nhập) |  | notifications/notification.routes.ts:40 |

## /api/performances (1)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/performances/dashboard` | PERFORMANCE_VIEW |  | performances/performance.routes.ts:19 |

## /api/project-docs (2)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/project-docs` | SYSTEM_DESIGN_VIEW |  | projectDocs/projectDocs.routes.ts:16 |
| GET | `/api/project-docs/:id` | SYSTEM_DESIGN_VIEW |  | projectDocs/projectDocs.routes.ts:17 |

## /api/rbac (16)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/rbac/permissions` | PERMISSION_VIEW | validate:Query | rbac/rbac.routes.ts:57 |
| POST | `/api/rbac/permissions` | PERMISSION_CREATE | validate:Body | rbac/rbac.routes.ts:50 |
| DELETE | `/api/rbac/permissions/:id` | PERMISSION_DELETE | validate:Params | rbac/rbac.routes.ts:85 |
| GET | `/api/rbac/permissions/:id` | PERMISSION_VIEW | validate:Params | rbac/rbac.routes.ts:67 |
| PUT | `/api/rbac/permissions/:id` | PERMISSION_UPDATE | validate:Params+Body | rbac/rbac.routes.ts:74 |
| GET | `/api/rbac/policies` | POLICY_VIEW | validate:Query | rbac/rbac.routes.ts:149 |
| POST | `/api/rbac/policies` | POLICY_CREATE | validate:Body | rbac/rbac.routes.ts:142 |
| DELETE | `/api/rbac/policies/:id` | POLICY_DELETE | validate:Params | rbac/rbac.routes.ts:173 |
| GET | `/api/rbac/policies/:id` | POLICY_VIEW | validate:Params | rbac/rbac.routes.ts:157 |
| PUT | `/api/rbac/policies/:id` | POLICY_UPDATE | validate:Params+Body | rbac/rbac.routes.ts:164 |
| GET | `/api/rbac/roles` | ROLE_VIEW | validate:Query | rbac/rbac.routes.ts:101 |
| POST | `/api/rbac/roles` | ROLE_CREATE | validate:Body | rbac/rbac.routes.ts:94 |
| DELETE | `/api/rbac/roles/:id` | ROLE_DELETE | validate:Params | rbac/rbac.routes.ts:125 |
| GET | `/api/rbac/roles/:id` | ROLE_VIEW | validate:Params | rbac/rbac.routes.ts:109 |
| PUT | `/api/rbac/roles/:id` | ROLE_UPDATE | validate:Params+Body | rbac/rbac.routes.ts:116 |
| POST | `/api/rbac/roles/:id/assign-permissions` | ROLE_ASSIGN_PERMISSIONS | validate:Params+Body | rbac/rbac.routes.ts:132 |

## /api/signatures (6)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/signatures` | SIGNATURE_VIEW | validate:Query | signatures/signature.routes.ts:27 |
| POST | `/api/signatures` | SIGNATURE_MANAGE | validate:Body · uploadSignatureImage.single("image") | signatures/signature.routes.ts:26 |
| DELETE | `/api/signatures/:id` | SIGNATURE_MANAGE | validate:Params | signatures/signature.routes.ts:36 |
| PATCH | `/api/signatures/:id` | SIGNATURE_MANAGE | validate:Params+Body | signatures/signature.routes.ts:35 |
| GET | `/api/signatures/:id/image` | SIGNATURE_VIEW | validate:Params | signatures/signature.routes.ts:34 |
| GET | `/api/signatures/selectable` | DOCUMENT_VIEW | validate:Query | signatures/signature.routes.ts:32 |

## /api/software-licenses (11)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/software-licenses` | SOFTWARE_LICENSE_VIEW | validate:Query | itDevices/softwareLicense.routes.ts:40 |
| POST | `/api/software-licenses` | SOFTWARE_LICENSE_CREATE | validate:Body | itDevices/softwareLicense.routes.ts:39 |
| DELETE | `/api/software-licenses/:id` | SOFTWARE_LICENSE_DELETE | validate:Params | itDevices/softwareLicense.routes.ts:52 |
| GET | `/api/software-licenses/:id` | SOFTWARE_LICENSE_VIEW | validate:Params | itDevices/softwareLicense.routes.ts:43 |
| PUT | `/api/software-licenses/:id` | SOFTWARE_LICENSE_UPDATE | validate:Params+Body | itDevices/softwareLicense.routes.ts:44 |
| POST | `/api/software-licenses/:id/assign` | SOFTWARE_LICENSE_ASSIGN | validate:Params+Body | itDevices/softwareLicense.routes.ts:55 |
| PUT | `/api/software-licenses/:id/proof-file` | SOFTWARE_LICENSE_UPDATE | validate:Params · proofUploader.single("proofFile") | itDevices/softwareLicense.routes.ts:73 |
| GET | `/api/software-licenses/:id/proof-file/download` | SOFTWARE_LICENSE_VIEW | validate:Params | itDevices/softwareLicense.routes.ts:81 |
| PATCH | `/api/software-licenses/:id/restore` | SOFTWARE_LICENSE_UPDATE | validate:Params | itDevices/softwareLicense.routes.ts:53 |
| POST | `/api/software-licenses/:id/unassign` | SOFTWARE_LICENSE_ASSIGN | validate:Params+Body | itDevices/softwareLicense.routes.ts:63 |
| POST | `/api/software-licenses/alerts/run` | SOFTWARE_LICENSE_ALERTS_TRIGGER |  | itDevices/softwareLicense.routes.ts:41 |

## /api/supplier-statements (15)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/supplier-statements` | SUPPLIER_STATEMENT_VIEW | validate:Query | documents/supplierStatement.routes.ts:65 |
| DELETE | `/api/supplier-statements/:id` | SUPPLIER_STATEMENT_UPDATE | validate:Params | documents/supplierStatement.routes.ts:162 |
| GET | `/api/supplier-statements/:id` | SUPPLIER_STATEMENT_VIEW | validate:Params+Query | documents/supplierStatement.routes.ts:73 |
| POST | `/api/supplier-statements/:id/confirm` | SUPPLIER_STATEMENT_IMPORT | validate:Params | documents/supplierStatement.routes.ts:90 |
| PATCH | `/api/supplier-statements/:id/lines/:rowKey` | SUPPLIER_STATEMENT_UPDATE | validate:Params+Body | documents/supplierStatement.routes.ts:106 |
| GET | `/api/supplier-statements/:id/reconciliation` | SUPPLIER_STATEMENT_RECONCILE | validate:Params+Query | documents/supplierStatement.routes.ts:127 |
| GET | `/api/supplier-statements/:id/reconciliation/export` | SUPPLIER_STATEMENT_RECONCILE | validate:Params+Query | documents/supplierStatement.routes.ts:118 |
| POST | `/api/supplier-statements/:id/reconciliation/lock` | SUPPLIER_STATEMENT_RECONCILE | validate:Params+Body | documents/supplierStatement.routes.ts:145 |
| PUT | `/api/supplier-statements/:id/reconciliation/matches` | SUPPLIER_STATEMENT_RECONCILE | validate:Params+Body | documents/supplierStatement.routes.ts:136 |
| POST | `/api/supplier-statements/:id/reconciliation/unlock` | SUPPLIER_STATEMENT_RECONCILE | validate:Params | documents/supplierStatement.routes.ts:154 |
| GET | `/api/supplier-statements/:id/source-file` | SUPPLIER_STATEMENT_VIEW | validate:Params | documents/supplierStatement.routes.ts:82 |
| POST | `/api/supplier-statements/:id/unconfirm` | SUPPLIER_STATEMENT_UPDATE | validate:Params | documents/supplierStatement.routes.ts:98 |
| POST | `/api/supplier-statements/import` | SUPPLIER_STATEMENT_IMPORT | validate:Body · uploadExcel.single("file") | documents/supplierStatement.routes.ts:56 |
| POST | `/api/supplier-statements/import/preview` | SUPPLIER_STATEMENT_IMPORT | validate:Body · uploadExcel.single("file") | documents/supplierStatement.routes.ts:47 |
| GET | `/api/supplier-statements/template` | SUPPLIER_STATEMENT_VIEW |  | documents/supplierStatement.routes.ts:45 |

## /api/system-design (2)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/system-design` | SYSTEM_DESIGN_VIEW |  | systemDesign/systemDesign.routes.ts:16 |
| GET | `/api/system-design/data-flows` | SYSTEM_DESIGN_VIEW |  | systemDesign/systemDesign.routes.ts:18 |

## /api/upload (5)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/upload` | VIEW_FILES | validate:Query | upload/upload.routes.ts:32 |
| POST | `/api/upload` | UPLOAD_FILES | uploader.array("files") | upload/upload.routes.ts:31 |
| DELETE | `/api/upload/:id` | DELETE_FILE |  | upload/upload.routes.ts:39 |
| GET | `/api/upload/:id` | VIEW_FILE_DETAIL |  | upload/upload.routes.ts:33 |
| GET | `/api/upload/:id/download` | VIEW_FILE_DETAIL |  | upload/upload.routes.ts:38 |

## /api/user-audits (3)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/user-audits` | AUDIT_VIEW | validate:Query | users/userAudit.routes.ts:30 |
| GET | `/api/user-audits/dashboard` | AUDIT_VIEW_DASHBOARD | validate:Query | users/userAudit.routes.ts:44 |
| GET | `/api/user-audits/export` | AUDIT_VIEW | validate:Query | users/userAudit.routes.ts:37 |

## /api/users (21)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/users` | USER_VIEW | validate:Query | users/user.routes.ts:59 |
| POST | `/api/users` | USER_CREATE | validate:Body | users/user.routes.ts:51 |
| DELETE | `/api/users/:id` | USER_DELETE |  | users/user.routes.ts:169 |
| GET | `/api/users/:id` | USER_VIEW_DETAIL |  | users/user.routes.ts:108 |
| PUT | `/api/users/:id` | USER_UPDATE | validate:Body | users/user.routes.ts:127 |
| DELETE | `/api/users/:id/avatar` | USER_UPDATE | validate:Params | users/user.routes.ts:148 |
| PATCH | `/api/users/:id/avatar` | USER_UPDATE | validate:Params+Body | users/user.routes.ts:140 |
| PATCH | `/api/users/:id/role` | USER_ASSIGN_ROLE | validate:Body | users/user.routes.ts:161 |
| GET | `/api/users/:id/sessions` | SESSION_VIEW_ALL | validate:Params | users/user.routes.ts:214 |
| DELETE | `/api/users/:id/sessions/:sessionId` | SESSION_REVOKE_ALL | validate:Params | users/user.routes.ts:222 |
| POST | `/api/users/bulk-delete` | USER_DELETE | validate:Body | users/user.routes.ts:72 |
| POST | `/api/users/bulk-restore` | USER_RESTORE | validate:Body | users/user.routes.ts:85 |
| PATCH | `/api/users/change-password` | USER_CHANGE_PASSWORD | validate:Body | users/user.routes.ts:183 |
| GET | `/api/users/me` | — (chỉ đăng nhập) |  | users/user.routes.ts:69 |
| PATCH | `/api/users/me` | — (chỉ đăng nhập) | validate:Body | users/user.routes.ts:117 |
| DELETE | `/api/users/me/avatar` | — (chỉ đăng nhập) |  | users/user.routes.ts:125 |
| PATCH | `/api/users/me/avatar` | — (chỉ đăng nhập) | validate:Body | users/user.routes.ts:124 |
| PATCH | `/api/users/reset-2fa/:id` | USER_RESET_2FA |  | users/user.routes.ts:203 |
| PATCH | `/api/users/reset-password/:id` | USER_RESET_PASSWORD | validate:Body | users/user.routes.ts:191 |
| PATCH | `/api/users/restore/:id` | USER_RESTORE |  | users/user.routes.ts:176 |
| GET | `/api/users/sessions` | SESSION_VIEW_ALL | validate:Query | users/user.routes.ts:100 |

## /api/vendors (6)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/vendors` | VENDOR_VIEW | validate:Query | vendors/vendor.routes.ts:30 |
| POST | `/api/vendors` | VENDOR_CREATE | validate:Body | vendors/vendor.routes.ts:22 |
| GET | `/api/vendors/:id` | VENDOR_VIEW | validate:Params | vendors/vendor.routes.ts:56 |
| PUT | `/api/vendors/:id` | VENDOR_UPDATE | validate:Params+Body | vendors/vendor.routes.ts:64 |
| POST | `/api/vendors/bulk-delete` | VENDOR_UPDATE | validate:Body | vendors/vendor.routes.ts:39 |
| POST | `/api/vendors/bulk-restore` | VENDOR_UPDATE | validate:Body | vendors/vendor.routes.ts:48 |

## /api/workflows (12)

| Method | Đường dẫn | Quyền | Guard khác | Nguồn |
|---|---|---|---|---|
| GET | `/api/workflows/:id` | WORKFLOW_VIEW | validate:Params | documents/workflow.routes.ts:133 |
| POST | `/api/workflows/:id/approve` | WORKFLOW_APPROVE | validate:Params+Body | documents/workflow.routes.ts:63 |
| POST | `/api/workflows/:id/cancel` | WORKFLOW_CANCEL | validate:Params+Body | documents/workflow.routes.ts:154 |
| POST | `/api/workflows/:id/complete` | WORKFLOW_COMPLETE | validate:Params+Body | documents/workflow.routes.ts:163 |
| POST | `/api/workflows/:id/reject` | WORKFLOW_REJECT | validate:Params+Body | documents/workflow.routes.ts:72 |
| GET | `/api/workflows/document/:documentId` | WORKFLOW_VIEW | validate:Params | documents/workflow.routes.ts:125 |
| GET | `/api/workflows/history` | WORKFLOW_VIEW | validate:Query | documents/workflow.routes.ts:117 |
| GET | `/api/workflows/pending` | WORKFLOW_VIEW | validate:Query | documents/workflow.routes.ts:105 |
| POST | `/api/workflows/sla/run` | WORKFLOW_SLA_ALERTS_TRIGGER |  | documents/workflow.routes.ts:147 |
| POST | `/api/workflows/submit` | WORKFLOW_SUBMIT | validate:Body | documents/workflow.routes.ts:55 |
| GET | `/api/workflows/templates` | WORKFLOW_VIEW |  | documents/workflow.routes.ts:98 |
| POST | `/api/workflows/templates` | WORKFLOW_TEMPLATE_CREATE | validate:Body | documents/workflow.routes.ts:47 |

