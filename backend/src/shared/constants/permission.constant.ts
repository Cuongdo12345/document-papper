//ĐỊNH NGHĨA PERMISSION (RÕ – KHÔNG MƠ HỒ)
export const PERMISSIONS = {
  // USER
  USER_VIEW: "USER_VIEW",
  USER_CREATE: "USER_CREATE",
  USER_UPDATE: "USER_UPDATE",
  USER_DELETE: "USER_DELETE",
  USER_RESTORE: "USER_RESTORE",
  USER_VIEW_DETAIL: "USER_VIEW_DETAIL",
  USER_CHANGE_PASSWORD: "USER_CHANGE_PASSWORD",
  USER_RESET_PASSWORD: "USER_RESET_PASSWORD",
  // Roadmap C1 (Xác thực 2 lớp qua email OTP, DEV-068, 2026-09-19) — đường
  // khôi phục DUY NHẤT khi user tự bật 2FA rồi mất quyền truy cập email
  // (user xác nhận "chỉ ADMIN reset thủ công", không có backup codes). Mirror
  // ĐÚNG `USER_RESET_PASSWORD` — CỐ TÌNH KHÔNG gán cho role nào trong
  // `rolePermission.map.ts` (kể cả IT), chỉ ADMIN có qua wildcard
  // `Object.values(PERMISSIONS)`, giống hệt USER_RESET_PASSWORD hiện tại.
  USER_RESET_2FA: "USER_RESET_2FA",

  // Roadmap C2 (Quản lý phiên đăng nhập, DEV-069, 2026-09-19) — CHỈ áp dụng
  // cho hành động ADMIN xem/thu hồi phiên của NGƯỜI KHÁC; tự xem/thu hồi
  // phiên của CHÍNH MÌNH không cần permission riêng (giống
  // changePassword/2FA-self — action tự-scope qua `req.user!._id`). Tách
  // VIEW/REVOKE riêng (mirror USER_RESET_PASSWORD/USER_RESET_2FA — KHÔNG gán
  // cho role nào trong rolePermission.map.ts, chỉ ADMIN có qua wildcard) vì
  // xem (giám sát) rủi ro thấp hơn thu hồi (buộc user khác đăng xuất).
  // [MỞ RỘNG Roadmap C3, DEV-070, 2026-09-19] `SESSION_VIEW_ALL` dùng LẠI
  // cho `GET /users/sessions` (trang giám sát TẤT CẢ phiên của MỌI user) —
  // không tạo permission riêng, vì đây vẫn cùng 1 khả năng "xem phiên của
  // người khác", chỉ khác cách hiển thị (danh sách tổng hợp thay vì
  // drill-down từng user ở C2).
  SESSION_VIEW_ALL: "SESSION_VIEW_ALL",
  SESSION_REVOKE_ALL: "SESSION_REVOKE_ALL",
  // 🔒 MỚI (TASK-002, docs/tasks/TASK-002.md — Việc 2): permission RIÊNG cho
  // hành động "gán role cho 1 user" (khác USER_UPDATE — cập nhật thông tin
  // user thông thường). Tách riêng để có thể cấp hẹp hơn USER_UPDATE, tránh
  // lặp lại lỗ hổng ISS-01 (coarse-grained permission vô tình cho phép leo
  // thang đặc quyền). Không nhầm với ROLE_ASSIGN_PERMISSIONS (gán permission
  // CHO 1 Role, không phải gán role CHO 1 user).
  USER_ASSIGN_ROLE: "USER_ASSIGN_ROLE",

  //ROLE
  ROLE_VIEW: "ROLE_VIEW",
  ROLE_CREATE: "ROLE_CREATE",
  ROLE_UPDATE: "ROLE_UPDATE",
  ROLE_DELETE: "ROLE_DELETE",
  ROLE_ASSIGN_PERMISSIONS: "ROLE_ASSIGN_PERMISSIONS",

  //PERMISSION
  PERMISSION_VIEW: "PERMISSION_VIEW",
  PERMISSION_CREATE: "PERMISSION_CREATE",
  PERMISSION_UPDATE: "PERMISSION_UPDATE",
  PERMISSION_DELETE: "PERMISSION_DELETE",

  // POLICY (ABAC)
  // ⚠️ MỚI: `routes/rbac/rbac.routes.ts` (5 route CRUD /policies*) đã dùng
  // "POLICY_CREATE"/"POLICY_VIEW"/"POLICY_UPDATE"/"POLICY_DELETE" nhưng 4
  // permission này CHƯA từng tồn tại ở đây — route luôn trả 403 với mọi
  // role không phải ADMIN. Định nghĩa đúng khớp tên đã dùng trong route.
  POLICY_VIEW: "POLICY_VIEW",
  POLICY_CREATE: "POLICY_CREATE",
  POLICY_UPDATE: "POLICY_UPDATE",
  POLICY_DELETE: "POLICY_DELETE",

  // DOCUMENT
  DOCUMENT_VIEW: "DOCUMENT_VIEW",
  DOCUMENT_CREATE: "DOCUMENT_CREATE",
  DOCUMENT_VIEW_DETAIL: "DOCUMENT_VIEW_DETAIL",
  DOCUMENT_UPDATE: "DOCUMENT_UPDATE",
  DOCUMENT_DELETE: "DOCUMENT_DELETE",
  // 🔒 MỚI (DEV-040, 2026-09-10 — user báo lỗi trực tiếp: "muốn IT được xem
  // tài liệu tất cả các khoa"). Root cause: department-scoping cho Document
  // (DEV-009A/DEV-030) trước đây CHỈ có 1 lối thoát duy nhất — `isAdmin`
  // (role.isSystemRole/name==="ADMIN") — hoàn toàn KHÔNG đi qua hệ thống
  // permission, nên bất kỳ permission nào user gán cho IT qua UI "Phân
  // quyền" (RolePermissionMatrix) đều vô tác dụng với rule này. Permission
  // này là 1 CỜ RIÊNG (không thay thế DOCUMENT_VIEW/DOCUMENT_VIEW_DETAIL —
  // vẫn cần permission đó để được vào route trước) chỉ dùng để BYPASS rule
  // "chỉ xem tài liệu cùng khoa" — xem `getAllDocumentsService`,
  // `getReportsByProposalService` (document.service.ts) và route `:id`
  // (`document.route.ts`, liệt kê alternative permission ở
  // `authorizePermission`). CHỈ ảnh hưởng hành động XEM (list/detail/
  // reports) — CỐ TÌNH không đụng update/delete/restore (không phải điều
  // user yêu cầu, tránh leo thang quyền ngoài ý muốn).
  DOCUMENT_VIEW_ALL_DEPARTMENTS: "DOCUMENT_VIEW_ALL_DEPARTMENTS",
  // MỚI (BR-03/DEV-092, 2026-09-29): CỜ RIÊNG cho phép TẠO tài liệu cho khoa
  // KHÁC khoa của mình (vẫn cần DOCUMENT_CREATE để vào route). Không có cờ
  // này (và không phải ADMIN) thì `department` gửi lên PHẢI trùng khoa của
  // người tạo — xem `createDocumentService`. Tách khỏi
  // DOCUMENT_VIEW_ALL_DEPARTMENTS (chỉ XEM) và DEPARTMENT_VIEW (chỉ xem danh
  // mục khoa) theo quyết định của user — gán cho role nào qua UI "Phân quyền".
  DOCUMENT_CREATE_ALL_DEPARTMENTS: "DOCUMENT_CREATE_ALL_DEPARTMENTS",

  // MỚI (DEV-126, 2026-12-03): CỜ RIÊNG cho phép SỬA (title/meta) tài liệu của
  // khoa KHÁC khoa mình — vẫn cần DOCUMENT_UPDATE để vào route. Trước đây chỉ
  // ADMIN sửa được tài liệu khoa khác, nên nhân viên Phòng KHTH-VTTBYT/CNTT
  // không điền được biên bản do mình lập cho khoa khác. KHÔNG bỏ khoá "đã
  // duyệt/hoàn tất" (chỉ ADMIN bỏ qua) và KHÔNG kéo theo quyền xoá/gửi duyệt.
  // Cùng mô hình DOCUMENT_CREATE_ALL_DEPARTMENTS: không role nào có sẵn, gán
  // qua UI "Phân quyền".
  DOCUMENT_UPDATE_ALL_DEPARTMENTS: "DOCUMENT_UPDATE_ALL_DEPARTMENTS",

  // DOCUMENT — EXCEL (import/export/sync hàng loạt)
  // ⚠️ MỚI: `routes/excel/excel.route.ts` (5 route) đã có
  // `authorizePermission` gắn sẵn nhưng dùng permission CHƯA từng định
  // nghĩa — khớp CHÍNH XÁC tên đã dùng trong route (không đổi tên, vì route
  // đã deploy, đổi tên route rủi ro hơn thêm permission mới).
  DOCUMENT_EXCEL_EXPORT: "DOCUMENT_EXCEL_EXPORT",
  DOCUMENT_EXCEL_TEMPLATE: "DOCUMENT_EXCEL_TEMPLATE",
  DOCUMENT_EXCEL_IMPORT: "DOCUMENT_EXCEL_IMPORT",
  EXCEL_DEPARTMENT_SYNC: "EXCEL_DEPARTMENT_SYNC",
  DOCUMENT_EXCEL_HISTORY: "DOCUMENT_EXCEL_HISTORY",

  // WORKFLOW
  // ⚠️ MỚI: `routes/documents/workflow.routes.ts` (9 route) đã có
  // `authorizePermission` gắn sẵn nhưng dùng permission CHƯA từng định
  // nghĩa. Coarse-grained (ai được dùng tính năng workflow nói chung) —
  // KHÔNG thay thế check role-per-step (fine-grained,
  // `step.role === req.user.role`) đã có sẵn trong `workflow.service.ts`.
  WORKFLOW_TEMPLATE_CREATE: "WORKFLOW_TEMPLATE_CREATE",
  WORKFLOW_SUBMIT: "WORKFLOW_SUBMIT",
  WORKFLOW_APPROVE: "WORKFLOW_APPROVE",
  WORKFLOW_REJECT: "WORKFLOW_REJECT",
  WORKFLOW_VIEW: "WORKFLOW_VIEW",
  WORKFLOW_CANCEL: "WORKFLOW_CANCEL",
  WORKFLOW_COMPLETE: "WORKFLOW_COMPLETE",
  // Roadmap B1 (SLA & nhắc việc, 2026-09-15) — chạy tay kiểm tra nhắc/escalate
  // đề xuất trễ hạn duyệt, mirror đúng ASSET_ALERTS_TRIGGER/MEDICAL_DEVICE_ALERTS_TRIGGER.
  WORKFLOW_SLA_ALERTS_TRIGGER: "WORKFLOW_SLA_ALERTS_TRIGGER",

  // DEPARTMENT
  DEPARTMENT_VIEW: "DEPARTMENT_VIEW",
  DEPARTMENT_VIEW_DETAIL: "DEPARTMENT_VIEW_DETAIL",
  DEPARTMENT_CREATE: "DEPARTMENT_CREATE",
  DEPARTMENT_UPDATE: "DEPARTMENT_UPDATE",
  DEPARTMENT_DELETE: "DEPARTMENT_DELETE",
  // [DEV-086] Quyền RIÊNG cho khôi phục (không dùng lại DEPARTMENT_UPDATE) —
  // user chọn tách quyền, cùng cách USER_RESTORE/CONTRACT_RESTORE đã làm.
  DEPARTMENT_RESTORE: "DEPARTMENT_RESTORE",

  // AUDIT
  AUDIT_VIEW: "AUDIT_VIEW",
  AUDIT_VIEW_DETAIL: "AUDIT_VIEW_DETAIL",
  AUDIT_VIEW_DASHBOARD: "AUDIT_VIEW_DASHBOARD",

  // SYSTEM
  SYSTEM_SETTING: "SYSTEM_SETTING",
  SYSTEM_ADMIN: "SYSTEM_ADMIN",
  // DEV-072 (2026-09-21) — trang nội bộ "System Design" (bản đồ module +
  // quan hệ dữ liệu, sinh từ docs/04_DATABASE_ANALYSIS.md +
  // docs/02_ARCHITECTURE.md), CHỈ dev/admin dùng để tra cứu kiến trúc, không
  // liên quan nghiệp vụ người dùng cuối — cùng nhóm SYSTEM_* ở trên. KHÔNG
  // có route backend nào đọc permission này (trang FE thuần tĩnh, dữ liệu
  // bundle sẵn trong FE, không gọi API) — permission chỉ dùng để gate
  // hiển thị route/nav ở FE (ProtectedRoute + PermissionGuard), CHƯA có
  // route backend cần bảo vệ (không có "Security impact" backend nào để
  // verify 401/403 — khác các permission mới khác ở CLAUDE.md §18, vì
  // KHÔNG có route mới nào được thêm).
  SYSTEM_DESIGN_VIEW: "SYSTEM_DESIGN_VIEW",

  // DASHBOARD
  // ⚠️ MỚI: `routes/dashboard/dashboard.route.ts` (10 route) dùng
  // "DASHBOARD_READ" nhưng permission này CHƯA từng tồn tại — mọi role
  // không phải ADMIN bị chặn 403 ở toàn bộ dashboard. Khớp đúng tên đã
  // dùng trong route.
  DASHBOARD_READ: "DASHBOARD_READ",
  // Roadmap B7 (2026-09-18) — chạy tay gửi báo cáo tuần (bình thường chạy tự
  // động qua cron), cùng nguyên tắc ASSET_ALERTS_TRIGGER/WORKFLOW_SLA_ALERTS_TRIGGER.
  DASHBOARD_WEEKLY_REPORT_TRIGGER: "DASHBOARD_WEEKLY_REPORT_TRIGGER",
  // DEV-154 (L7-01, user chốt 2026-12-14): xem dashboard của khoa/phòng KHÁC và danh sách "đề xuất trễ hạn duyệt" của MỌI khoa.
  // Chỉ ADMIN (bypass), BAN_GIAM_DOC, PHONG_VAT_TU_TTB. Người còn lại có DASHBOARD_READ chỉ thấy khoa của mình.
  DASHBOARD_VIEW_ALL_DEPARTMENTS: "DASHBOARD_VIEW_ALL_DEPARTMENTS",

  // MEDICAL DEVICE — module THẬT đang chạy (khác "Equipment" ở trên)
  // ⚠️ MỚI: `routes/assets/medicalDevice.routes.ts` (3 route) đã có
  // `authorizePermission` gắn sẵn nhưng dùng permission CHƯA từng định
  // nghĩa — mọi role không phải ADMIN bị chặn 403 hoàn toàn ở module này.
  MEDICAL_DEVICE_CREATE: "MEDICAL_DEVICE_CREATE",
  MEDICAL_DEVICE_VIEW: "MEDICAL_DEVICE_VIEW",
  MEDICAL_DEVICE_UPDATE: "MEDICAL_DEVICE_UPDATE",
  // Giai đoạn 2 — ghi nhận kiểm định. Permission RIÊNG (không dùng chung
  // MEDICAL_DEVICE_UPDATE) vì đây là hành động nghiệp vụ có tính pháp lý
  // (bằng chứng thanh tra), không phải chỉnh sửa thông tin thông thường —
  // xem module-quan-ly-thiet-bi-y-te.md §4, §5.
  MEDICAL_DEVICE_CALIBRATE: "MEDICAL_DEVICE_CALIBRATE",
  // Giai đoạn 3 — chạy tay cảnh báo kiểm định ngoài lịch cron
  // (POST /api/medical-devices/alerts/run). Mirror đúng ASSET_ALERTS_TRIGGER.
  MEDICAL_DEVICE_ALERTS_TRIGGER: "MEDICAL_DEVICE_ALERTS_TRIGGER",

  // [MỚI, DEV-077] Theo dõi chứng chỉ vận hành thiết bị y tế — domain RIÊNG
  // (`OperatorCertificate`, gắn user+danh mục thiết bị, KHÔNG theo từng
  // Asset) nhưng cùng nhóm nghiệp vụ Thiết bị Y tế nên đặt permission cạnh
  // đây. VIEW cấp rộng hơn (cùng nhóm role có MEDICAL_DEVICE_VIEW), CREATE
  // chỉ IT/Vật tư-TTB (cùng nhóm role có MEDICAL_DEVICE_CREATE) — xem
  // `rolePermission.map.ts`.
  OPERATOR_CERTIFICATE_VIEW: "OPERATOR_CERTIFICATE_VIEW",
  OPERATOR_CERTIFICATE_CREATE: "OPERATOR_CERTIFICATE_CREATE",
  // [MỚI DEV-078] Sửa (chỉ certificateNumber) / Thu hồi+Xoá mềm (gộp 1 permission — quyết định user).
  OPERATOR_CERTIFICATE_UPDATE: "OPERATOR_CERTIFICATE_UPDATE",
  OPERATOR_CERTIFICATE_REVOKE: "OPERATOR_CERTIFICATE_REVOKE",

  // UPLOAD
  UPLOAD_FILES: "UPLOAD_FILES",
  VIEW_FILES: "VIEW_FILES",
  VIEW_FILE_DETAIL: "VIEW_FILE_DETAIL",
  DELETE_FILE: "DELETE_FILE",

  // PERFORMANCE
  // 🔒 DEV-011/IMP-016 (H-10=SEC-37=RV11-01): `GET /api/performance/dashboard`
  // trước đây KHÔNG có authorization nào (route bỏ `authorizePermission`,
  // controller cũng không tự check role dù docstring/comment ở route.ts mô
  // tả ý định "chỉ ADMIN mới xem được") — bất kỳ user đã đăng nhập nào cũng
  // xem được số liệu hiệu năng nội bộ hệ thống (endpoint/response time/error
  // rate). Định nghĩa permission mới, chỉ gán cho ADMIN (khớp đúng ý định
  // gốc đã ghi ở route.ts — không mở rộng cho role khác, ngoài evidence).
  PERFORMANCE_VIEW: "PERFORMANCE_VIEW",

  // NOTIFICATION — self-scoped list/read/delete (GET /, PATCH /:id/read,
  // PATCH /read-all, DELETE /:id) KHÔNG cần permission, enforce ở TẦNG SERVICE
  // theo `recipient === req.user._id` (xem `notification.routes.ts` comment
  // gốc). 2 permission dưới đây CHỈ dành cho action ẢNH HƯỞNG NGƯỜI KHÁC —
  // mới thêm khi làm UI quản trị Notification cho ADMIN (2026-09-10).
  NOTIFICATION_BROADCAST: "NOTIFICATION_BROADCAST", // soạn + gửi thông báo hệ thống tới nhiều user (tất cả/theo role/theo phòng ban/user cụ thể)
  NOTIFICATION_VIEW_ALL: "NOTIFICATION_VIEW_ALL", // xem thông báo của BẤT KỲ user nào (giám sát/debug) — KHÁC hẳn GET /notifications (luôn tự lọc theo chính người gọi)

  // INVENTORY — Roadmap B3 (Quản lý vật tư tiêu hao, 2026-09-15). Module MỚI,
  // ĐỘC LẬP hoàn toàn với ASSET_* (tài sản cố định) — xem giải thích ở
  // `consumableItem.interface.ts`.
  CONSUMABLE_VIEW: "CONSUMABLE_VIEW",
  CONSUMABLE_CREATE: "CONSUMABLE_CREATE",
  CONSUMABLE_UPDATE: "CONSUMABLE_UPDATE", // sửa thông tin + bật/tắt isActive — KHÔNG gồm nhập/xuất kho (permission riêng bên dưới)
  CONSUMABLE_TRANSACTION_CREATE: "CONSUMABLE_TRANSACTION_CREATE", // nhập/xuất kho — tách riêng khỏi CONSUMABLE_UPDATE vì đây là hành động vận hành hàng ngày, tần suất/actor có thể khác việc sửa thông tin danh mục
  CONSUMABLE_ALERTS_TRIGGER: "CONSUMABLE_ALERTS_TRIGGER", // chạy tay cảnh báo tồn kho thấp, mirror ASSET_ALERTS_TRIGGER

  // CONSUMABLE CATEGORY — Nhóm vật tư tiêu hao (2026-09-16, user yêu cầu sau
  // khi B3 DONE — trước đó `category` là text tự do). Mirror ĐÚNG bộ quyền
  // ASSET_CATEGORY_* — KHÔNG có DELETE_PERMANENT (xem
  // `consumableCategory.service.ts` — 0 UI/consumer thật, không xây dead code).
  CONSUMABLE_CATEGORY_VIEW: "CONSUMABLE_CATEGORY_VIEW",
  CONSUMABLE_CATEGORY_CREATE: "CONSUMABLE_CATEGORY_CREATE",
  CONSUMABLE_CATEGORY_UPDATE: "CONSUMABLE_CATEGORY_UPDATE",
  CONSUMABLE_CATEGORY_DELETE: "CONSUMABLE_CATEGORY_DELETE",

  // CONSUMABLE REQUEST — Dự trù/đề xuất mua vật tư tiêu hao hàng tháng
  // (Roadmap B8, DEV-067, 2026-09-18). Module MỚI, ĐỘC LẬP với CONSUMABLE_*
  // (item/tồn kho) — xem giải thích ở `consumableRequest.interface.ts`.
  // KHÔNG có luồng duyệt (user xác nhận) nên KHÔNG có permission kiểu
  // *_APPROVE — chỉ có CREATE/VIEW/UPDATE (sửa khi PENDING + huỷ) và
  // FULFILL RIÊNG (đánh dấu đã mua — hành động của Phòng Vật tư-TTB/IT sau
  // khi mua thực tế, khác việc khoa/phòng tự sửa đề xuất của mình).
  CONSUMABLE_REQUEST_VIEW: "CONSUMABLE_REQUEST_VIEW",
  CONSUMABLE_REQUEST_CREATE: "CONSUMABLE_REQUEST_CREATE",
  CONSUMABLE_REQUEST_UPDATE: "CONSUMABLE_REQUEST_UPDATE",
  CONSUMABLE_REQUEST_FULFILL: "CONSUMABLE_REQUEST_FULFILL",

  // VENDOR & CONTRACT — Roadmap B4 (Quản lý nhà cung cấp & hợp đồng bảo trì,
  // 2026-09-16). Module MỚI, ĐỘC LẬP với ASSET_*/CONSUMABLE_*.
  VENDOR_VIEW: "VENDOR_VIEW",
  VENDOR_CREATE: "VENDOR_CREATE",
  VENDOR_UPDATE: "VENDOR_UPDATE", // gồm cả bật/tắt isActive (ngừng hợp tác) — không tách permission riêng
  CONTRACT_VIEW: "CONTRACT_VIEW",
  CONTRACT_CREATE: "CONTRACT_CREATE",
  CONTRACT_UPDATE: "CONTRACT_UPDATE", // gồm cả huỷ hợp đồng — cùng nguyên tắc ASSET_MAINTENANCE_PLAN_UPDATE
  CONTRACT_ALERTS_TRIGGER: "CONTRACT_ALERTS_TRIGGER", // chạy tay cảnh báo hợp đồng sắp hết hạn, mirror ASSET_ALERTS_TRIGGER
  // [MỚI 2026-09-16, DEV-058] Khôi phục hợp đồng đã huỷ — TÁCH RIÊNG khỏi
  // CONTRACT_UPDATE (khác "cancel", vốn gộp vào CONTRACT_UPDATE), theo yêu
  // cầu user kiểm soát chặt hơn ai được khôi phục hợp đồng đã huỷ.
  CONTRACT_RESTORE: "CONTRACT_RESTORE",

  // ===== TÁCH MODULE TÀI SẢN (ASSET_MODULE_SPLIT_PLAN.md, Giai đoạn 3 — DEV-114, 2026-10-08) =====
  // 46 quyền MỚI cho 2 module Thiết bị CNTT / Thiết bị y tế + Bản quyền phần mềm. Giai đoạn 3 chỉ thêm quyền.
  // Giai đoạn 4 gắn vào route; Giai đoạn 8 (DEV-120) đã gỡ ASSET_* / ASSET_CATEGORY_* cũ (20 quyền) khỏi file này.
  // Ánh xạ role: xem `assetSplitPermissions.ts`. Quyền xoá vĩnh viễn CỐ TÌNH chỉ ADMIN (giữ tinh thần quyền xoá vĩnh viễn cũ).
  // IT_ASSET_* (Thiết bị CNTT)
  IT_ASSET_VIEW: "IT_ASSET_VIEW",
  IT_ASSET_VIEW_DETAIL: "IT_ASSET_VIEW_DETAIL",
  IT_ASSET_CREATE: "IT_ASSET_CREATE",
  IT_ASSET_UPDATE: "IT_ASSET_UPDATE",
  IT_ASSET_DELETE: "IT_ASSET_DELETE",
  IT_ASSET_DELETE_PERMANENT: "IT_ASSET_DELETE_PERMANENT",
  IT_ASSET_ASSIGN: "IT_ASSET_ASSIGN",
  IT_ASSET_DISPOSE: "IT_ASSET_DISPOSE",
  IT_ASSET_ALERTS_TRIGGER: "IT_ASSET_ALERTS_TRIGGER",
  IT_ASSET_EXCEL_EXPORT: "IT_ASSET_EXCEL_EXPORT",
  IT_ASSET_EXCEL_IMPORT: "IT_ASSET_EXCEL_IMPORT",
  IT_ASSET_INVENTORY_CHECK: "IT_ASSET_INVENTORY_CHECK",
  IT_ASSET_MAINTENANCE_PLAN_VIEW: "IT_ASSET_MAINTENANCE_PLAN_VIEW",
  IT_ASSET_MAINTENANCE_PLAN_CREATE: "IT_ASSET_MAINTENANCE_PLAN_CREATE",
  IT_ASSET_MAINTENANCE_PLAN_UPDATE: "IT_ASSET_MAINTENANCE_PLAN_UPDATE",
  // IT_ASSET_CATEGORY_* (danh mục nhánh CNTT)
  IT_ASSET_CATEGORY_VIEW: "IT_ASSET_CATEGORY_VIEW",
  IT_ASSET_CATEGORY_CREATE: "IT_ASSET_CATEGORY_CREATE",
  IT_ASSET_CATEGORY_UPDATE: "IT_ASSET_CATEGORY_UPDATE",
  IT_ASSET_CATEGORY_DELETE: "IT_ASSET_CATEGORY_DELETE",
  IT_ASSET_CATEGORY_DELETE_PERMANENT: "IT_ASSET_CATEGORY_DELETE_PERMANENT",
  // MEDICAL_ASSET_* (Thiết bị y tế)
  MEDICAL_ASSET_VIEW: "MEDICAL_ASSET_VIEW",
  MEDICAL_ASSET_VIEW_DETAIL: "MEDICAL_ASSET_VIEW_DETAIL",
  MEDICAL_ASSET_CREATE: "MEDICAL_ASSET_CREATE",
  MEDICAL_ASSET_UPDATE: "MEDICAL_ASSET_UPDATE",
  MEDICAL_ASSET_DELETE: "MEDICAL_ASSET_DELETE",
  MEDICAL_ASSET_DELETE_PERMANENT: "MEDICAL_ASSET_DELETE_PERMANENT",
  MEDICAL_ASSET_ASSIGN: "MEDICAL_ASSET_ASSIGN",
  MEDICAL_ASSET_DISPOSE: "MEDICAL_ASSET_DISPOSE",
  MEDICAL_ASSET_ALERTS_TRIGGER: "MEDICAL_ASSET_ALERTS_TRIGGER",
  MEDICAL_ASSET_EXCEL_EXPORT: "MEDICAL_ASSET_EXCEL_EXPORT",
  MEDICAL_ASSET_EXCEL_IMPORT: "MEDICAL_ASSET_EXCEL_IMPORT",
  MEDICAL_ASSET_INVENTORY_CHECK: "MEDICAL_ASSET_INVENTORY_CHECK",
  MEDICAL_ASSET_MAINTENANCE_PLAN_VIEW: "MEDICAL_ASSET_MAINTENANCE_PLAN_VIEW",
  MEDICAL_ASSET_MAINTENANCE_PLAN_CREATE: "MEDICAL_ASSET_MAINTENANCE_PLAN_CREATE",
  MEDICAL_ASSET_MAINTENANCE_PLAN_UPDATE: "MEDICAL_ASSET_MAINTENANCE_PLAN_UPDATE",
  // MEDICAL_ASSET_CATEGORY_* (danh mục nhánh Thiết bị y tế)
  MEDICAL_ASSET_CATEGORY_VIEW: "MEDICAL_ASSET_CATEGORY_VIEW",
  MEDICAL_ASSET_CATEGORY_CREATE: "MEDICAL_ASSET_CATEGORY_CREATE",
  MEDICAL_ASSET_CATEGORY_UPDATE: "MEDICAL_ASSET_CATEGORY_UPDATE",
  MEDICAL_ASSET_CATEGORY_DELETE: "MEDICAL_ASSET_CATEGORY_DELETE",
  MEDICAL_ASSET_CATEGORY_DELETE_PERMANENT: "MEDICAL_ASSET_CATEGORY_DELETE_PERMANENT",
  // SOFTWARE_LICENSE_* (Bản quyền phần mềm, KHÔNG lưu khoá bản quyền)
  SOFTWARE_LICENSE_VIEW: "SOFTWARE_LICENSE_VIEW",
  SOFTWARE_LICENSE_CREATE: "SOFTWARE_LICENSE_CREATE",
  SOFTWARE_LICENSE_UPDATE: "SOFTWARE_LICENSE_UPDATE",
  SOFTWARE_LICENSE_DELETE: "SOFTWARE_LICENSE_DELETE",
  SOFTWARE_LICENSE_ASSIGN: "SOFTWARE_LICENSE_ASSIGN",
  SOFTWARE_LICENSE_ALERTS_TRIGGER: "SOFTWARE_LICENSE_ALERTS_TRIGGER",

  // ===== BẢNG KÊ CÔNG NỢ NHÀ CUNG CẤP (DEV-130 đợt 2, 2026-12-04) =====
  // Resource RIÊNG `SUPPLIER_STATEMENT`, TÁCH khỏi `DOCUMENT_*` (dữ liệu ở bảng riêng
  // `SupplierStatement` từ DEV-133): người có quyền xem tài liệu chung không tự
  // động xem được công nợ. Gán mặc định: ADMIN (wildcard), IT, PHONG_VAT_TU_TTB
  // (user chốt 2026-12-03). Huỷ xác nhận bảng kê: chỉ ADMIN — không có quyền riêng.
  SUPPLIER_STATEMENT_VIEW: "SUPPLIER_STATEMENT_VIEW", // xem danh sách / chi tiết / tải file gốc
  SUPPLIER_STATEMENT_IMPORT: "SUPPLIER_STATEMENT_IMPORT", // nhập Excel, lưu nháp, xác nhận
  SUPPLIER_STATEMENT_UPDATE: "SUPPLIER_STATEMENT_UPDATE", // sửa khoa/nhóm từng dòng khi còn nháp, xoá nháp
  // DEV-133 đợt 6 (user chốt 2026-12-05): xem + sửa cặp ghép + chốt đối chiếu cuối tháng (bảng kê ↔ giấy tờ).
  // Thấy TÓM TẮT giấy mọi khoa trong trang đối chiếu, KHÔNG mở rộng quyền ở module Tài liệu. Huỷ chốt: chỉ ADMIN.
  SUPPLIER_STATEMENT_RECONCILE: "SUPPLIER_STATEMENT_RECONCILE",

  // ===== THƯ VIỆN CHỮ KÝ KHOA/PHÒNG (DEV-145, 2026-12-11) =====
  // Chữ ký tay cắt từ bản scan giấy đề xuất, lưu theo khoa/phòng để chọn khi lập giấy. Dữ liệu cá nhân nhạy cảm:
  // ảnh KHÔNG ra thư mục tĩnh, chỉ qua API có xác thực. Không role nào có sẵn ngoài ADMIN — gán qua UI "Phân quyền".
  SIGNATURE_VIEW: "SIGNATURE_VIEW", // xem thư viện chữ ký (mọi khoa) + tải ảnh
  SIGNATURE_MANAGE: "SIGNATURE_MANAGE", // nhập từ scan, sửa tên/vai trò, ẩn/xoá chữ ký
  // Gán chữ ký TRƯỞNG KHOA/PHỤ TRÁCH vào giấy (user chốt 2026-12-11: người lập giấy KHÔNG tự gán, trừ khi được phân quyền).
  SIGNATURE_ATTACH_HEAD: "SIGNATURE_ATTACH_HEAD",
  // Gán chữ ký của khoa/phòng KHÁC khoa mình (mặc định chỉ chọn chữ ký của khoa/phòng mình).
  SIGNATURE_ATTACH_ANY_DEPARTMENT: "SIGNATURE_ATTACH_ANY_DEPARTMENT",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
