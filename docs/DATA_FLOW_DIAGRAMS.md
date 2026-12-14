# SƠ ĐỒ LUỒNG DỮ LIỆU HỆ THỐNG

> **Tài liệu đang sống.** Tạo ở `DEV-124` (2026-11-29), đối chiếu trực tiếp với source code cùng ngày.
> Thay thế `luong-du-lieu-DMS.html` (gốc repo, 2026-08-20, nay là tài liệu lịch sử).
> Hiển thị trong app: trang **System Design → tab "Luồng dữ liệu"** (`GET /api/system-design/data-flows`,
> quyền `SYSTEM_DESIGN_VIEW`). App đọc thẳng file này, nên sửa file là app tự cập nhật, không có bản sao thứ hai.

## 0. Cách đọc và cách giữ đồng bộ

**Phạm vi:** đường đi của dữ liệu từ trình duyệt → backend → MongoDB, cùng các **tác dụng phụ**: thông báo,
email, nhật ký (audit), cron và việc một domain ghi sang domain khác. Phía frontend chi tiết hơn
(React Query, interceptor, xử lý lỗi) nằm ở `docs/frontend/DATA_FLOW.md`; quan hệ model nằm ở trang System Design (tab "Sơ đồ cấu trúc").

**Quy ước bằng chứng:** mỗi bước ghi `đường-dẫn#tênHàm`. Không ghi số dòng vì số dòng đổi liên tục khi sửa code,
còn tên hàm thì ổn định.

**Kiểm tra tự động:** test `backend/src/services/systemDesign/__tests__/dataFlowDoc.test.ts` chạy cùng bộ unit test backend (và CI) và báo lỗi khi:

1. Một tham chiếu `đường-dẫn#tênHàm` trong file này trỏ tới file không còn tồn tại, hoặc tên hàm không còn trong file đó.
2. `app.ts` có route prefix `/api/...` mà mục 1 chưa liệt kê.
3. `shared/cron/index.ts` đăng ký cron job mà mục 4 chưa liệt kê.

Khi test đỏ: sửa tài liệu này cho khớp code. Không sửa test để né.

**Chú giải sơ đồ:** `FE` = frontend React, `API` = Express (route + middleware), `SVC` = service, `DB` = MongoDB.
Mũi tên nét đứt trong sequence diagram là phản hồi. "Không chặn" nghĩa là được gọi mà không `await`; lỗi ở đó chỉ được log, không làm hỏng thao tác chính.

---

## 1. Sơ đồ tổng thể

```mermaid
flowchart TB
    U["Người dùng<br/>(trình duyệt)"] --> FE["Frontend React + Vite<br/>React Query, Zustand, axios"]
    FE -->|"HTTPS JSON, Bearer accessToken"| MW["Express: requestId → helmet → cors<br/>→ json 10mb → compression → performance"]
    MW --> R["Router theo prefix /api/..."]
    R --> AUTH["authenticate<br/>(JWT → User + Role)"]
    AUTH --> PERM["authorizePermission<br/>(role + extra − deny, cache 5 phút)"]
    PERM --> VAL["validateBody / Query / Params<br/>(DTO)"]
    VAL --> CTRL["Controller"]
    CTRL --> SVC["Service (nghiệp vụ)"]
    SVC --> DB[("MongoDB<br/>Mongoose, transaction")]
    SVC -.->|"tác dụng phụ"| NOTI["Notification<br/>(in-app, có thể kèm email)"]
    SVC -.-> AUD["UserAudit"]
    NOTI --> DB
    NOTI -.-> SMTP["SMTP (mailer)"]
    SVC --> DISK["Thư mục uploads/<br/>(file đính kèm)"]
    CRON["node-cron: 7 job mỗi sáng<br/>(Asia/Ho_Chi_Minh)"] --> SVC
    PERF["performanceLogBuffer"] --> DB
    MW -.-> PERF
    CTRL -.->|"lỗi"| ERR["errorHandler<br/>{success:false, message, requestId}"]
```

Thứ tự khởi động `backend/server.ts`: `connectDB()` → `registerCronJobs()` → `server.listen()`.

**Toàn bộ route prefix** (mount ở `backend/src/app.ts`):

| Prefix | Domain | Luồng liên quan |
|---|---|---|
| `/api/auths` | Đăng nhập, 2FA, phiên, quên mật khẩu | 3.1 |
| `/api/users` | Người dùng | 3.1, 5 |
| `/api/user-audits` | Đọc nhật ký UserAudit | 5 |
| `/api/departments` | Khoa/phòng | 3.6 |
| `/api/signatures` | Thư viện chữ ký khoa/phòng (ảnh cắt từ bản scan giấy đề xuất, DEV-145) | 3.2 |
| `/api/rbac` | Quyền, role, policy | 2, 5 |
| `/api/documents` | Hồ sơ (đề xuất/báo cáo), xuất PDF | 3.2 |
| `/api/supplier-statements` | Bảng kê công nợ nhà cung cấp hằng tháng (bảng riêng `SupplierStatement` + `SupplierStatementLine`, DEV-133) | 3.2 |
| `/api/workflows` | Mẫu và phiên duyệt | 3.2, 4 |
| `/api/export` | Nhập/xuất Excel hồ sơ, đồng bộ khoa | 3.6 |
| `/api/upload` | File đính kèm chung | 3.7 |
| `/api/it-assets` | Tài sản CNTT (+ hồ sơ CNTT) | 3.3, 3.4 |
| `/api/medical-assets` | Thiết bị y tế (+ hồ sơ, kiểm định, chứng chỉ người vận hành) | 3.3, 3.4 |
| `/api/assets/lookup-options` | Danh mục tra cứu dùng chung cho form tài sản | 3.3 |
| `/api/software-licenses` | Bản quyền phần mềm | 3.4 |
| `/api/inventory` | Kho vật tư tiêu hao | 3.5 |
| `/api/vendors` | Nhà cung cấp | 3.5 |
| `/api/contracts` | Hợp đồng | 3.5 |
| `/api/notifications` | Đọc/đánh dấu thông báo | 5 |
| `/api/dashboard` | KPI, báo cáo tuần | 3.8 |
| `/api/performances` | Thống kê thời gian xử lý API | 1 |
| `/api/system-design` | Sơ đồ cấu trúc + tài liệu này | 0 |
| `/api/project-docs` | Đọc tài liệu phân tích 01–13 | — |

---

## 2. Chuỗi xử lý một request

```mermaid
sequenceDiagram
    autonumber
    participant FE as FE (axios)
    participant API as Express
    participant AU as authenticate
    participant PE as authorizePermission
    participant V as validate DTO
    participant C as Controller
    participant S as Service
    participant DB as MongoDB

    FE->>API: Request + Authorization: Bearer accessToken
    API->>API: gán requestId (header X-Request-Id)
    API->>AU: kiểm JWT (HS256)
    AU->>DB: User + Role (aggregate)
    alt thiếu/sai token, user bị khoá
        AU-->>FE: 401
    end
    AU->>PE: req.user
    alt role.isSystemRole (ADMIN)
        PE->>DB: UserAudit ADMIN_BYPASS (không chặn, chỉ khi bypass có tác dụng)
    else user thường
        PE->>PE: quyền hiệu lực = role + extra − deny (cache 5 phút)
        opt route bật enablePolicies và thiếu quyền
            PE->>DB: Policy theo resource/action, chạy điều kiện
        end
    end
    alt không đủ quyền
        PE-->>FE: 403
    end
    PE->>V: hợp lệ hoá body/query/params
    alt sai DTO
        V-->>FE: 400 kèm details
    end
    V->>C: req đã sạch
    C->>S: gọi service
    S->>DB: đọc/ghi (transaction khi ghi nhiều collection)
    S-->>C: kết quả hoặc ApiError
    C-->>FE: 200/201 {success, message?, data, pagination?}
    Note over C,FE: Lỗi ném ra được catchAsync chuyển tới errorHandler,<br/>trả {success:false, message, requestId}
```

Bằng chứng:

- Xác thực: `backend/src/middlewares/auth.middleware.ts#authenticate`.
- Phân quyền và bypass: `backend/src/middlewares/authorizePermission.middleware.ts#authorizePermission`, `backend/src/middlewares/authorizePermission.middleware.ts#auditAdminBypassIfEffective`. Cache quyền: `backend/src/services/rbac/permission.cache.ts#getCachedPermissions`.
- Policy (ABAC) **chỉ** chạy ở các route bật `enablePolicies` (hiện là `GET /api/documents/:id`, `/:id/versions`, `/:id/export-pdf`) và **chỉ khi** user thiếu quyền thường.
- Lỗi: `backend/src/middlewares/error.middleware.ts#errorHandler`.
- Thời gian xử lý được đo ở `backend/src/middlewares/performance.middleware.ts#performanceMiddleware`, gom lô rồi ghi vào `ApiPerformance` qua `backend/src/shared/performance/performanceLogBuffer.ts#flush`.
- Phía FE: interceptor gắn token và tự refresh khi 401, xem `frontend/src/api/axios.ts#refreshAccessToken` và mục 3.1.

---

## 3. Luồng nghiệp vụ

### 3.1 Đăng nhập, 2FA, làm mới token, đăng xuất

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng
    participant FE as FE
    participant API as /api/auths
    participant S as auths.service
    participant DB as MongoDB
    participant M as SMTP

    User->>FE: nhập username + mật khẩu
    FE->>API: POST /login (authRateLimiter)
    API->>S: login()
    S->>DB: User + role + department
    alt sai thông tin
        S-->>FE: 401 (so hash giả để chống dò user)
    else bật 2FA
        S->>DB: xoá OTP cũ, lưu TwoFactorOtp (hash)
        S->>M: gửi mã OTP
        S-->>FE: {requiresTwoFactor, username}
        User->>FE: nhập mã OTP
        FE->>API: POST /login/verify-otp
        API->>S: verifyLoginOtp()
    end
    S->>DB: RefreshToken (lưu hash, hạn 7 ngày, kèm userAgent/ip)
    S->>DB: UserAudit LOGIN
    S-->>FE: {accessToken, refreshToken, user}
    FE->>FE: accessToken vào Zustand (bộ nhớ), refreshToken vào localStorage, chuyển tới /app

    Note over FE,API: accessToken hết hạn
    FE->>API: request bất kỳ → 401
    FE->>API: POST /refresh-token (một promise dùng chung cho mọi 401 đồng thời)
    API->>S: refresh()
    S->>DB: tìm RefreshToken theo hash, chưa revoke, user còn hoạt động
    alt hợp lệ
        S-->>FE: {accessToken} mới (refreshToken giữ nguyên, không xoay vòng)
        FE->>API: gửi lại các request đang chờ
    else không hợp lệ
        S-->>FE: 400/401
        FE->>FE: logout cục bộ, về /login
    end

    User->>FE: Đăng xuất
    FE->>API: POST /logout
    API->>S: logout()
    S->>DB: revoke RefreshToken (chỉ của chính user), UserAudit LOGOUT
    FE->>FE: xoá token + cache, về /login
```

| Bước | Bằng chứng |
|---|---|
| Đăng nhập, bước 1 | `backend/src/services/auth/auths.service.ts#login`, FE `frontend/src/features/auth/hooks/useLogin.ts#useLogin` |
| OTP | `backend/src/services/auth/auths.service.ts#issueTwoFactorOtp`, `backend/src/services/auth/auths.service.ts#verifyLoginOtp`, FE `frontend/src/features/auth/hooks/useVerifyLoginOtp.ts#useVerifyLoginOtp` |
| Cấp token | `backend/src/services/auth/auths.service.ts#issueLoginTokens` |
| Làm mới | `backend/src/services/auth/auths.service.ts#refresh`, FE `frontend/src/api/axios.ts#refreshAccessToken` |
| Đăng xuất | `backend/src/services/auth/auths.service.ts#logout`, FE `frontend/src/features/auth/hooks/useLogout.ts#useLogout` |
| Bật/tắt 2FA | `backend/src/services/auth/auths.service.ts#enableTwoFactor`, `backend/src/services/auth/auths.service.ts#confirmEnableTwoFactor`, `backend/src/services/auth/auths.service.ts#disableTwoFactor` (đều ghi UserAudit) |
| Phiên đăng nhập | `backend/src/services/auth/auths.service.ts#listMySessions`, `backend/src/services/auth/auths.service.ts#revokeMySession` |
| Quên/đặt lại mật khẩu | `backend/src/services/auth/auths.service.ts#forgotPassword` (gửi mail link, giới hạn ở tầng service), `backend/src/services/auth/auths.service.ts#resetPassword` (ghi UserAudit) |

Ghi chú:

- Rate limit: `authRateLimiter` gắn riêng ở `register`, `login`, `refresh-token`, `reset-password`, `login/verify-otp`, `2fa/enable`, `2fa/confirm`.
- `refresh()` không xoay vòng refreshToken: dùng lại token cũ tới khi hết hạn hoặc bị revoke.

### 3.2 Hồ sơ: tạo → gửi duyệt → duyệt/từ chối (kèm đồng bộ tài sản)

```mermaid
sequenceDiagram
    autonumber
    actor NV as Người tạo
    actor DY as Người duyệt (role của bước)
    participant FE as FE
    participant D as document.service
    participant W as workflow.service
    participant A as assetMaintenance.service
    participant N as notification.service
    participant DB as MongoDB

    NV->>FE: điền form hồ sơ
    FE->>D: POST /api/documents/proposal (DOCUMENT_CREATE)
    D->>D: kiểm quyền tạo theo khoa, rule category/subType, tham chiếu (giấy đề xuất còn hoạt động)
    opt subType PROPOSE_REPAIR
        D->>DB: tài sản phải tồn tại, chưa DISPOSED/LOST
    end
    D->>DB: sinh documentCode (Counter)
    D->>DB: transaction: Document + UserAudit CREATE (PROPOSE_REPAIR: chặn nếu tài sản đã có đề xuất chưa duyệt xong, biên bản: chặn 409 nếu giấy đề xuất đã có biên bản đang hoạt động cùng loại)
    D-)N: báo cả khoa "Có tài liệu mới" (không chặn)
    opt biên bản + người tạo có WORKFLOW_SUBMIT + giấy đề xuất có workflow pending/approved/completed
        D->>W: tự gửi duyệt biên bản theo mẫu workflow của giấy đề xuất (DEV-142, lỗi chỉ log)
    end
    D-->>FE: 201

    NV->>FE: Gửi duyệt (chọn mẫu workflow)
    FE->>W: POST /api/workflows/submit (WORKFLOW_SUBMIT)
    W->>DB: hồ sơ còn hoạt động, cùng khoa hoặc ADMIN, workflow gần nhất phải rejected/cancelled hoặc chưa có
    W->>DB: transaction: WorkflowInstance (currentStep 0) + Document.workflowStatus = pending
    W-)N: báo role của bước 1 (không chặn)
    opt hồ sơ là giấy đề xuất
        W->>DB: gửi luôn các biên bản đang hoạt động của giấy đó: cùng mẫu, workflow riêng, chưa báo bước 1 (DEV-142)
    end

    DY->>FE: Duyệt
    FE->>W: POST /api/workflows/:id/approve (WORKFLOW_APPROVE)
    W->>W: instance đang pending, role người duyệt phải khớp step.role
    W->>W: biên bản: giấy đề xuất phải đã approved/completed, nếu không 400 kể cả ADMIN (DEV-142)
    alt còn bước sau
        W->>DB: transaction: lưu instance (currentStep + 1)
        W-)N: báo role của bước kế tiếp
    else bước cuối
        W->>DB: transaction: instance approved + Document.workflowStatus approved
        W->>A: syncAssetOnDocumentApproved (sau commit, lỗi chỉ log)
        A->>DB: PROPOSE_REPAIR: tài sản sang UNDER_MAINTENANCE.<br/>CHECK_DAMAGE: IN_USE hoặc DISPOSED theo meta.repairResult
        W-)N: báo người tạo "đã duyệt"
        opt hồ sơ là giấy đề xuất
            W-)N: báo role đang chờ ở các biên bản của giấy đó "đã duyệt được" (DEV-142)
        end
    end

    DY->>FE: Từ chối
    FE->>W: POST /api/workflows/:id/reject (WORKFLOW_REJECT)
    W->>DB: transaction: instance rejected + Document.workflowStatus rejected
    opt hồ sơ là giấy đề xuất (từ chối hoặc huỷ)
        W->>DB: huỷ workflow các biên bản của giấy đó nếu chưa có bước nào duyệt (DEV-142)
    end
    W-)N: báo người tạo "bị từ chối"
```

```mermaid
stateDiagram-v2
    direction LR
    state "Chưa gửi duyệt" as moi
    [*] --> moi: tạo hồ sơ
    moi --> pending: submit
    pending --> pending: duyệt bước giữa
    pending --> approved: duyệt bước cuối
    pending --> rejected: từ chối
    pending --> cancelled: huỷ
    approved --> completed: hoàn tất thủ công
    rejected --> pending: gửi duyệt lại
    cancelled --> pending: gửi duyệt lại
```

Trạng thái của **WorkflowInstance** được phản chiếu vào `Document.workflowStatus`. Lưu ý: hồ sơ mới tạo đã có
`workflowStatus = "pending"` (giá trị mặc định của schema) nhưng **chưa có** `workflowInstanceId`. Code phân biệt
"chưa gửi duyệt" với "đang chờ duyệt" bằng `backend/src/services/documents/documents.query.ts#hasPendingWorkflow`, không
dựa vào riêng `workflowStatus`. Hồ sơ ở trạng thái `approved` hoặc `completed` thì bị khoá sửa.

| Bước | Bằng chứng |
|---|---|
| Tạo hồ sơ | `backend/src/services/documents/document.service.ts#createDocumentService`, FE `frontend/src/features/documents/hooks/useCreateDocument.ts#useCreateDocument` |
| Sửa / xoá / khôi phục | `backend/src/services/documents/document.service.ts#updateDocumentService` (lưu DocumentVersion + UserAudit UPDATE), `backend/src/services/documents/document.service.ts#deleteDocumentService`, `backend/src/services/documents/document.service.ts#restoreDocumentService` |
| Gửi duyệt | `backend/src/services/documents/workflow.service.ts#submitWorkflow`, FE `frontend/src/features/documents/hooks/useSubmitWorkflow.ts#useSubmitWorkflow` |
| Duyệt / từ chối | `backend/src/services/documents/workflow.service.ts#approveStep`, `backend/src/services/documents/workflow.service.ts#rejectStep`, FE `frontend/src/features/documents/hooks/useWorkflowActions.ts#useApproveWorkflow` |
| Huỷ / hoàn tất thủ công | `backend/src/services/documents/workflow.service.ts#cancelWorkflow`, `backend/src/services/documents/workflow.service.ts#completeWorkflow` |
| Biên bản tự gửi duyệt (DEV-142) | `backend/src/services/documents/workflow.service.ts#autoSubmitNewReport` (gọi từ `backend/src/services/documents/document.service.ts#createDocumentService`; giấy đề xuất gửi duyệt thì `submitWorkflow` gửi theo các biên bản), chặn duyệt sớm `backend/src/services/documents/workflow.service.ts#findProposalBlockingReport` (gọi trong `approveStep`) |
| Đồng bộ tài sản | `backend/src/services/documents/workflow.service.ts#syncAssetOnDocumentApproved` → `backend/src/services/assets/assetDevice/assetMaintenance.service.ts#startAssetMaintenanceService` / `backend/src/services/assets/assetDevice/assetMaintenance.service.ts#resolveAssetMaintenanceService` |

Ghi chú:

- **Biên bản tự gửi duyệt theo giấy đề xuất (DEV-142, user chốt 2026-12-10).** Biên bản đi theo mẫu workflow của giấy đề xuất nhưng có workflow RIÊNG. Gửi khi: lưu biên bản lúc giấy đề xuất đã/đang có workflow (cần người tạo có `WORKFLOW_SUBMIT`, giấy "đã ký, hoàn tất" thì không), hoặc khi giấy đề xuất được gửi duyệt/gửi lại. Biên bản chỉ **duyệt** được sau khi giấy đề xuất `approved`/`completed` (400 nếu sớm, kể cả ADMIN duyệt thay; từ chối thì được) — vì duyệt CHECK_DAMAGE đóng luồng sửa chữa mà tài sản chỉ ở `UNDER_MAINTENANCE` sau khi giấy đề xuất duyệt xong. Giấy đề xuất bị từ chối/huỷ thì workflow biên bản chưa có bước duyệt tự `cancelled`. Hộp thư `GET /api/workflows/pending` bỏ các biên bản chưa duyệt được.
- **Hồ sơ không có file đính kèm.** Model `Document` không tham chiếu `Upload`; file tải lên được quản lý riêng ở luồng 3.7. Bảng kê công nợ (nay ở bảng riêng `SupplierStatement`, DEV-133) trỏ file Excel gốc từ `SupplierStatement.sourceFile` (bản ghi `Upload`).
- **Bảng kê công nợ (DEV-130, `/api/supplier-statements`, quyền `SUPPLIER_STATEMENT_*`).** Xem trước đọc file + đối chiếu khoa theo `Department.aliases`, không ghi DB (`backend/src/services/documents/supplierStatement.service.ts#previewSupplierStatementService`). Lưu nháp đọc lại file ở máy chủ, ghi file gốc vào uploads + `Upload`, tạo hoặc ghi đè nháp cùng tháng (đầu `SupplierStatement` + thay toàn bộ dòng `SupplierStatementLine`; từ DEV-133 không còn lưu bản cũ vào `DocumentVersion`) trong 1 transaction (`backend/src/services/documents/supplierStatement.service.ts#importSupplierStatementService`). Sửa dòng có thể thêm tên gọi khác cho khoa (`backend/src/services/documents/supplierStatement.service.ts#updateSupplierStatementLineService`). Xác nhận khoá sửa; chỉ ADMIN huỷ xác nhận. Route tài liệu chung trả 400 cho bảng kê.
- **Đối chiếu bảng kê ↔ giấy tờ (DEV-133 đợt 6, `/api/supplier-statements/:id/reconciliation…`, quyền `SUPPLIER_STATEMENT_RECONCILE`).** Mỗi phần (dòng × khoa) cần 1 loại giấy theo quy tắc của dòng (`backend/src/services/documents/supplierStatementReconcile.ts#lineKindOf`): sạc mực ↔ giấy thay mực, linh kiện máy in ↔ BB xác nhận tình trạng, "Sửa…" ↔ giấy sửa chữa, linh kiện máy tính ↔ BB kiểm tra hư hỏng, còn lại ↔ giấy dự trù. Đọc dòng + liên kết đã lưu (`SupplierStatementMatch`) + giấy cùng khoảng ngày, bỏ giấy đã ghép ở bảng kê khác, rồi ghép thuần (`backend/src/services/documents/supplierStatementReconcile.ts#reconcileStatement`: giữ liên kết đã lưu, gợi ý phần còn lại theo điểm, gom nhóm nhiều ↔ nhiều, so tổng tiền). Xem không ghi DB (`backend/src/services/documents/supplierStatementReconciliation.service.ts#reconciliationView`); sửa tay ghi liên kết MANUAL (`backend/src/services/documents/supplierStatementReconciliation.service.ts#updateReconciliationMatchesService`); chốt lưu gợi ý thành AUTO và khoá sửa (`backend/src/services/documents/supplierStatementReconciliation.service.ts#lockReconciliationService`); chỉ ADMIN huỷ chốt; xuất Excel 2 sheet (`backend/src/services/documents/supplierStatementReconciliation.service.ts#buildReconciliationWorkbook`). Đã chốt thì không huỷ xác nhận bảng kê được; nhập đè nháp xoá liên kết của bảng kê đó.
- **Chữ ký khoa/phòng trên giấy đề xuất (DEV-145, `/api/signatures`, quyền `SIGNATURE_*`).** Ảnh PNG đã cắt ở trình duyệt từ bản scan được kiểm lại (magic bytes, kích thước, trùng băm) rồi lưu trong MongoDB, không có URL tĩnh (`backend/src/services/signatures/signatures.service.ts#createSignatureService`). Khi lập/sửa giấy đề xuất, `meta.signatures` (ô `khth`/`head`/`preparer`) được kiểm quyền từng ô bị đổi: chỉ chữ ký khoa mình, ô trưởng khoa cần `SIGNATURE_ATTACH_HEAD`, khoa khác cần `SIGNATURE_ATTACH_ANY_DEPARTMENT`; mỗi lần gán/gỡ ghi một dòng `UserAudit` `SIGNATURE_ATTACH` cùng transaction với ghi giấy (`backend/src/services/signatures/signatures.service.ts#applySignaturesToMeta`). Bản giấy web, bản xem trước chưa lưu và PDF nạp ảnh đã gắn rồi nhúng dưới nhãn ô ký (`backend/src/services/signatures/signatures.service.ts#loadPaperSignatureImages`).
- Khi tài sản bị thanh lý (`DISPOSED`) qua CHECK_DAMAGE, bản quyền phần mềm đang gán cho máy đó được tự trả slot (`backend/src/services/itDevices/assetLifecycle.hooks.ts#releaseAssetFromSoftwareLicenses`).
- Sau duyệt/từ chối, FE invalidate cache workflow và hồ sơ, **không** invalidate cache tài sản. Trang tài sản vẫn có dữ liệu mới khi mở lại vì `staleTime: 0`.
- Xuất PDF hồ sơ: `GET /api/documents/:id/export-pdf` ghi bản ghi `DocumentPdfExport` để tra cứu mã xác thực qua `GET /api/documents/pdf-exports/:exportId/verify`. Từ DEV-125, trang 1 in đúng mẫu giấy của bệnh viện (`backend/src/services/documents/documentForm.template.ts#buildFormContent`, câu chữ ở `backend/src/shared/constants/documentForms.ts`), trang 2 là phụ lục (chi phí, phê duyệt, mã QR). Biên bản chưa ghi tên thiết bị thì đọc thêm `meta` của giấy đề xuất được tham chiếu.

### 3.3 Tài sản: tạo → cấp phát → điều chuyển → thu hồi

Một bộ route dùng chung cho hai loại tài sản, dựng bởi `backend/src/routes/assets/assetModule.routes.ts#buildAssetModuleRouter`:
`/api/it-assets` (quyền `IT_ASSET_*`) và `/api/medical-assets` (quyền `MEDICAL_ASSET_*`). Middleware `setAssetScope` + `requireAssetInScope` chặn việc dùng prefix của loại này để thao tác tài sản của loại kia.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> IN_STOCK: tạo (tay hoặc Excel)
    IN_STOCK --> IN_USE: assign
    RESERVED --> IN_USE: assign
    IN_USE --> IN_USE: transfer
    IN_USE --> IN_STOCK: return
    RESERVED --> IN_STOCK: return
    IN_USE --> UNDER_MAINTENANCE: duyệt PROPOSE_REPAIR
    IN_STOCK --> UNDER_MAINTENANCE: duyệt PROPOSE_REPAIR
    UNDER_MAINTENANCE --> IN_USE: duyệt CHECK_DAMAGE (REPAIRED)
    UNDER_MAINTENANCE --> DISPOSED: duyệt CHECK_DAMAGE (UNREPAIRABLE)
```

```mermaid
sequenceDiagram
    autonumber
    participant FE as FE
    participant API as /api/{it|medical}-assets
    participant S as assetAssignment.service
    participant DB as MongoDB

    FE->>API: POST /:id/assign (…_ASSIGN)
    API->>API: requireAssetInScope
    API->>S: assignAssetService()
    S->>DB: tài sản IN_STOCK/RESERVED, khoa và người nhận tồn tại
    opt thiết bị y tế yêu cầu chứng chỉ
        S->>DB: người nhận phải có OperatorCertificate còn hạn
    end
    S->>DB: transaction: Asset IN_USE + AssetAssignmentHistory ASSIGN
    S-->>FE: 200
    FE->>FE: invalidate cache tài sản + lịch sử
```

| Bước | Bằng chứng |
|---|---|
| Tạo / sửa / xoá mềm / khôi phục | `backend/src/services/assets/assetDevice/asset.service.ts#createAssetService`, `backend/src/services/assets/assetDevice/asset.service.ts#updateAssetService`, `backend/src/services/assets/assetDevice/asset.service.ts#deleteAssetService`, `backend/src/services/assets/assetDevice/asset.service.ts#restoreAssetService` |
| Xoá vĩnh viễn | `backend/src/services/assets/assetDevice/asset.service.ts#hardDeleteAssetService` (trả slot bản quyền + xoá hồ sơ CNTT) |
| Cấp phát / điều chuyển / thu hồi | `backend/src/services/assets/assetDevice/assetAssignment.service.ts#assignAssetService`, `backend/src/services/assets/assetDevice/assetAssignment.service.ts#transferAssetService`, `backend/src/services/assets/assetDevice/assetAssignment.service.ts#returnAssetService`, FE `frontend/src/features/assets/hooks/useAssetAssignmentActions.ts#useAssignAsset` |
| Kiểm kê bằng QR | `backend/src/services/assets/assetDevice/assetQRCode.service.ts#checkInAssetService` (ghi `lastInventoryCheckAt/By`) |
| Hồ sơ liên quan tới tài sản | `backend/src/controllers/assets/asset.controller.ts#getAssetDocuments` (cần thêm `DOCUMENT_VIEW`) |

Ghi chú: sửa chữa (`UNDER_MAINTENANCE`) **không** có lịch sử riêng; dấu vết nằm ở chuỗi hồ sơ PROPOSE_REPAIR → CHECK_DAMAGE của luồng 3.2. `AssetAssignmentHistory` chỉ ghi ASSIGN, TRANSFER và RETURN.

### 3.4 Thiết bị y tế và thiết bị CNTT

```mermaid
sequenceDiagram
    autonumber
    participant FE as FE
    participant API as /api/medical-assets
    participant S as calibrationRecord.service
    participant DB as MongoDB
    participant DISK as uploads/

    FE->>API: POST /:assetId/calibration-records (multipart, có thể kèm file chứng nhận)
    opt có file chứng nhận
        API->>DISK: multer lưu file (field certificateFile)
    end
    API->>S: createCalibrationRecordService()
    S->>DB: tài sản còn hoạt động + MedicalDeviceProfile tồn tại
    S->>DB: transaction: Upload (nếu có file) + CalibrationRecord + Profile.nextCalibrationDueDate mới
    S-->>FE: 201
```

```mermaid
sequenceDiagram
    autonumber
    participant FE as FE
    participant API as /api/software-licenses
    participant S as softwareLicense.service
    participant DB as MongoDB

    FE->>API: gán bản quyền cho một máy CNTT
    API->>S: assignAssetToLicenseService()
    S->>DB: tài sản loại IT, chưa DISPOSED/LOST
    S->>DB: findOneAndUpdate nguyên tử: chỉ thêm máy khi số máy < totalSeats và máy chưa có trong danh sách
    alt không cập nhật được
        S-->>FE: 400 (đã gán rồi, hoặc hết slot)
    else
        S-->>FE: 200
    end
```

| Bước | Bằng chứng |
|---|---|
| Hồ sơ thiết bị y tế (1–1 với Asset) | `backend/src/services/assets/medicalDevice/medicalDevice.service.ts#createMedicalDeviceProfileService`, `backend/src/services/assets/medicalDevice/medicalDevice.service.ts#updateMedicalDeviceProfileService` |
| Kiểm định | `backend/src/services/assets/assetDevice/calibrationRecord.service.ts#createCalibrationRecordService`, `backend/src/services/assets/assetDevice/calibrationRecord.service.ts#updateCalibrationCertificateService`, FE `frontend/src/features/assets/hooks/useCreateCalibrationRecord.ts#useCreateCalibrationRecord` |
| Hồ sơ CNTT (1–1 với Asset) | `backend/src/services/itDevices/itDeviceProfile.service.ts#upsertItDeviceProfileService` (cảnh báo IP trùng: `backend/src/services/itDevices/itDeviceProfile.service.ts#findDuplicateIpWarnings`) |
| Gán / bỏ gán bản quyền | `backend/src/services/itDevices/softwareLicense.service.ts#assignAssetToLicenseService`, `backend/src/services/itDevices/softwareLicense.service.ts#unassignAssetFromLicenseService`, FE `frontend/src/features/softwareLicenses/hooks/useSoftwareLicenseActions.ts#useAssignAssetToLicense` |
| Chứng từ bản quyền | `backend/src/services/itDevices/softwareLicense.service.ts#setLicenseProofFileService` (tạo `Upload`, gán `proofFileId`) |
| Tự trả slot khi tài sản bị xoá hoặc thanh lý | `backend/src/services/itDevices/assetLifecycle.hooks.ts#releaseAssetFromSoftwareLicenses` |

Ghi chú: không lưu khoá bản quyền trong hệ thống. Chứng chỉ người vận hành (`/operator-certificates`) được dùng khi cấp phát thiết bị y tế (luồng 3.3) và có cảnh báo hết hạn (mục 4).

### 3.5 Kho vật tư, nhà cung cấp và hợp đồng

```mermaid
sequenceDiagram
    autonumber
    participant FE as FE
    participant API as /api/inventory
    participant S as consumableItem.service
    participant DB as MongoDB

    FE->>API: POST /items/:id/transactions {type IN|OUT, quantity} (CONSUMABLE_TRANSACTION_CREATE)
    API->>S: createConsumableTransactionService()
    S->>DB: transaction bắt đầu, đọc ConsumableItem
    alt vật tư ngừng theo dõi, hoặc xuất quá tồn
        S-->>FE: 400
    else
        S->>DB: cập nhật quantityOnHand. Nếu vượt lại ngưỡng tối thiểu thì reset lowStockAlertSentAt
        S->>DB: ConsumableTransaction (balanceAfter)
        S-->>FE: 201
    end
```

| Bước | Bằng chứng |
|---|---|
| Nhập/xuất kho | `backend/src/services/inventory/consumableItem.service.ts#createConsumableTransactionService`, FE `frontend/src/features/inventory/hooks/useConsumableActions.ts#useCreateConsumableTransaction` |
| Đề xuất mua | `backend/src/services/inventory/consumableRequest.service.ts#createConsumableRequestService` → `backend/src/services/inventory/consumableRequest.service.ts#fulfillConsumableRequestService` (chỉ đổi trạng thái sang FULFILLED, **không** tự cộng tồn kho; nhập kho là một giao dịch IN riêng) / `backend/src/services/inventory/consumableRequest.service.ts#cancelConsumableRequestService` |
| Nhà cung cấp | `backend/src/services/vendors/vendor.service.ts#createVendorService` |
| Hợp đồng (gắn Vendor + danh sách Asset) | `backend/src/services/vendors/contract.service.ts#createContractService`, `backend/src/services/vendors/contract.service.ts#cancelContractService`, hợp đồng theo tài sản: `backend/src/services/vendors/contract.service.ts#getContractsForAssetService` |

### 3.6 Nhập/xuất Excel và lịch sử nhập

```mermaid
sequenceDiagram
    autonumber
    participant FE as FE
    participant API as /api/export hoặc /api/{it|medical}-assets
    participant S as services/excel/* / assetExcel.service
    participant DB as MongoDB

    FE->>API: POST /import-proposal?dryRun=true|false (file .xlsx, multer bộ nhớ)
    API->>S: importDocumentsExcel(buffer)
    S->>S: đọc workbook, kiểm header, giới hạn số dòng
    loop từng dòng
        alt dryRun
            S->>S: chỉ kiểm tra, đếm create/update
        else ghi thật
            S->>DB: transaction riêng cho từng dòng: tìm đề xuất trùng → tạo/cập nhật + tạo báo cáo kèm theo
        end
        Note right of S: dòng lỗi được ghi vào result.errors, các dòng khác vẫn chạy
    end
    S->>DB: ImportHistory (mode, status, số dòng, tối đa N lỗi)
    S-->>FE: {totalRows, created, updated, errors}

    FE->>API: GET /export-documents-excel
    API->>S: exportDocumentsExcelPRO()
    S-->>FE: stream .xlsx (ExcelJS WorkbookWriter)
    FE->>FE: Blob → triggerBrowserDownload
```

| Bước | Bằng chứng |
|---|---|
| Nhập hồ sơ | `backend/src/services/excel/excelImport.service.ts#importDocumentsExcel`, FE `frontend/src/features/documents/hooks/useImportDocumentsExcel.ts#useImportDocumentsExcel` |
| Xuất hồ sơ / file mẫu | `backend/src/services/excel/excelExport.service.ts#exportDocumentsExcelPRO`, `backend/src/services/excel/excelTemplate.service.ts#getImportExcelTemplate` |
| Lịch sử nhập | `backend/src/services/excel/excelImport.service.ts#listImportHistory`, FE `frontend/src/features/documents/hooks/useImportHistory.ts#useImportHistory` |
| Đồng bộ khoa/phòng | `backend/src/services/excel/departmentSync.service.ts#syncDepartmentFromExcel` (có dryRun, `Department.insertMany`) |
| Nhập / xuất tài sản | `backend/src/services/assets/assetDevice/assetExcel.service.ts#importAssetsExcel` (chỉ tạo mới, ghi ImportHistory), `backend/src/services/assets/assetDevice/assetExcel.service.ts#exportAssetsExcelPRO`, FE `frontend/src/features/assets/hooks/useImportAssetsExcel.ts#useImportAssetsExcel` |
| Tải file về ở FE | `frontend/src/utils/downloadBlob.ts#triggerBrowserDownload` |

### 3.7 Tải file lên / xuống

```mermaid
sequenceDiagram
    autonumber
    participant FE as FE
    participant API as /api/upload
    participant M as multer (diskStorage)
    participant S as upload.service
    participant DB as MongoDB
    participant DISK as uploads/

    FE->>API: POST / FormData files[] (UPLOAD_FILES)
    API->>M: chỉ nhận PDF/JPEG/PNG/DOCX/XLSX, tối đa 10MB/file, 10 file
    M->>DISK: lưu tên Date.now()-tên-gốc
    API->>S: saveFilesToDB()
    S->>DB: Upload.insertMany (fileName, fileUrl, size, mime, uploadedBy)
    S-->>FE: 201
    FE->>API: GET /:id/download (VIEW_FILE_DETAIL)
    API-->>FE: res.download (Blob, có header Authorization, không mở URL trực tiếp)
```

| Bước | Bằng chứng |
|---|---|
| Cấu hình multer | `backend/src/services/upload/upload.middleware.ts#createUploader` |
| Lưu metadata | `backend/src/services/upload/upload.service.ts#saveFilesToDB`, FE `frontend/src/features/files/hooks/useUploadFiles.ts#useUploadFiles` |
| Tải xuống | `backend/src/controllers/upload/upload.controller.ts#downloadFile`, FE `frontend/src/api/files.api.ts#downloadFile` |

Ghi chú: `Upload` hiện chỉ được tham chiếu bởi `CalibrationRecord.certificateFileId` và `SoftwareLicense.proofFileId`. Hai luồng đó tự tạo bản ghi `Upload`, không đi qua `/api/upload`. Import Excel dùng `uploadExcel` (lưu bộ nhớ, không ghi đĩa).

### 3.8 Dashboard/KPI và báo cáo tuần

```mermaid
flowchart LR
    FE["FE hook useXxxDashboard<br/>(staleTime 0)"] -->|"GET /api/dashboard/... (DASHBOARD_READ)"| C["dashboard controllers"]
    C --> S1["dashboard.service<br/>hồ sơ, đề xuất→báo cáo, hỏng hóc"]
    C --> S2["assetDashboard.service<br/>(lọc theo loại tài sản được phép)"]
    C --> S3["medicalDeviceDashboard.service"]
    C --> S4["workflowDashboard.service<br/>(duyệt quá hạn)"]
    S1 & S2 & S3 & S4 -->|"aggregate mỗi request, không cache"| DB[("MongoDB")]
    CRON["Cron thứ Hai 08:30"] --> W["weeklyReport.service"]
    W -->|"cùng service tổng hợp ở trên"| S1
    W --> MAIL["sendMail tới BAN_GIAM_DOC (toàn viện)<br/>và TRUONG_KHOA (theo khoa)"]
```

| Bước | Bằng chứng |
|---|---|
| Tổng hợp toàn viện | `backend/src/services/dashboard/dashboard.service.ts#adminDashboardSummaryService`, FE `frontend/src/features/dashboard/hooks/useAdminDashboardSummary.ts#useAdminDashboardSummary` |
| Theo khoa | `backend/src/services/dashboard/dashboard.service.ts#departmentDashboardService` |
| Báo cáo tuần | `backend/src/services/dashboard/weeklyReport.service.ts#sendWeeklyReportsService` (chạy tay: `POST /api/dashboard/weekly-report/run`, quyền `DASHBOARD_WEEKLY_REPORT_TRIGGER`) |

Ghi chú: mọi KPI đọc thẳng từ các collection nghiệp vụ, không có kho dữ liệu tổng hợp riêng và không có cache phía backend.

---

## 4. Luồng chạy nền (cron)

Đăng ký tại `backend/src/shared/cron/index.ts#registerCronJobs`. Tất cả chạy theo múi giờ `Asia/Ho_Chi_Minh`. Mỗi job đều có route chạy tay tương ứng (`.../alerts/run`, quyền `*_ALERTS_TRIGGER`).

| Giờ | Cron | Service | Kiểm tra gì | Người nhận | Chống gửi lặp |
|---|---|---|---|---|---|
| 08:00 hằng ngày | `assetAlerts.cron.ts` | `backend/src/services/assets/assetDevice/assetAlerts.service.ts#runAssetAlertsService` | Bảo hành hết hạn trong 30 ngày, bảo trì quá hạn 7 ngày | IT (tài sản CNTT), PHONG_VAT_TU_TTB + IT (thiết bị y tế) | `warrantyAlertSentAt` (bảo trì: không có cờ) |
| 08:05 hằng ngày | `medicalDeviceAlerts.cron.ts` | `backend/src/services/assets/medicalDevice/medicalDeviceAlerts.service.ts#runMedicalDeviceAlertsService` | Kiểm định, giấy phép, chứng chỉ người vận hành hết hạn trong 30 ngày | PHONG_VAT_TU_TTB + IT (chứng chỉ: báo thêm người được cấp) | `calibrationAlertSentAt`, `licenseAlertSentAt`, `OperatorCertificate.alertSentAt` |
| 08:10 hằng ngày | `workflowSlaAlerts.cron.ts` | `backend/src/services/documents/workflowSlaAlerts.service.ts#checkWorkflowSlaService` | Bước duyệt quá `slaDays` (mặc định 3 ngày) | Role của bước. Quá ≥ 2 lần SLA thì leo thang lên ADMIN | `slaReminderSentAt`, `slaEscalatedAt` trên từng bước |
| 08:15 hằng ngày | `consumableAlerts.cron.ts` | `backend/src/services/inventory/consumableAlerts.service.ts#runConsumableAlertsService` | Tồn kho ≤ ngưỡng tối thiểu | PHONG_VAT_TU_TTB + khoa sở hữu | `lowStockAlertSentAt` (reset khi nhập vượt ngưỡng) |
| 08:20 hằng ngày | `contractAlerts.cron.ts` | `backend/src/services/vendors/contractAlerts.service.ts#runContractAlertsService` | Hợp đồng hết hạn trong 30 ngày | PHONG_VAT_TU_TTB | `expiryAlertSentAt` |
| 08:25 hằng ngày | `softwareLicenseAlerts.cron.ts` | `backend/src/services/itDevices/softwareLicenseAlerts.service.ts#runSoftwareLicenseAlertsService` | Bản quyền hết hạn trong 30 ngày | IT | `expiryAlertSentAt` (reset khi sửa `expiresAt`) |
| 08:30 thứ Hai | `weeklyReport.cron.ts` | `backend/src/services/dashboard/weeklyReport.service.ts#sendWeeklyReportsService` | Tổng hợp tuần | BAN_GIAM_DOC, TRUONG_KHOA (chỉ email) | — |

```mermaid
sequenceDiagram
    autonumber
    participant CR as node-cron
    participant S as xxxAlerts.service
    participant N as notification.service
    participant DB as MongoDB
    participant M as SMTP

    CR->>S: runXxxAlertsService()
    S->>DB: role nhận có ít nhất một user hoạt động không?
    alt không có người nhận
        S-->>CR: bỏ qua, KHÔNG đánh dấu đã gửi (để lần sau thử lại)
    else
        S->>DB: tìm bản ghi tới hạn và cờ AlertSentAt còn null
        loop từng bản ghi
            S->>N: notifyUsersByRoleName(s)(..., sendEmail: true)
            N->>DB: Notification cho từng user
            N-)M: email (không chặn, thành công thì thêm EMAIL vào channelsSent)
            S->>DB: đặt cờ AlertSentAt = now
        end
    end
```

Kiểm tra người nhận trước khi gửi: `backend/src/services/assets/assetAlertRecipients.ts#hasValidAlertRecipients`.

---

## 5. Ma trận tác dụng phụ

**Thông báo** đi qua `backend/src/services/notifications/notification.service.ts#createNotification`. Hàm này luôn ghi `Notification` in-app; khi `sendEmail: true` thì gửi thêm email mà không chặn caller, lỗi chỉ log. FE hỏi số chưa đọc mỗi 30 giây (`frontend/src/features/notifications/hooks/useUnreadNotificationCount.ts#useUnreadNotificationCount`).

| Sự kiện | Notification | Email | UserAudit | Ghi sang domain khác |
|---|---|---|---|---|
| Đăng nhập / đăng xuất / 2FA / đổi, đặt lại mật khẩu | — | OTP, link đặt lại mật khẩu | Có | — |
| Tạo / sửa / xoá / khôi phục user | — | — | Có (`backend/src/services/users/users.service.ts`) | — |
| Tạo / sửa / xoá khoa | — | — | Có (`backend/src/services/departments/departments.service.ts`) | — |
| Tạo hồ sơ | Cả khoa | — | CREATE | — |
| Sửa / xoá / khôi phục hồ sơ | — | — | Có | DocumentVersion (khi sửa) |
| Gửi duyệt | Role bước 1 | — | — | Document.workflowStatus |
| Duyệt bước giữa | Role bước kế | — | — | — |
| Duyệt bước cuối | Người tạo | — | — | Document.workflowStatus, **Asset.status** (PROPOSE_REPAIR / CHECK_DAMAGE), trả slot bản quyền khi thanh lý |
| Từ chối | Người tạo | — | — | Document.workflowStatus |
| Tạo / sửa / xoá Policy (RBAC) | ADMIN | — | — | — |
| Cấp phát / điều chuyển / thu hồi tài sản | — | — | — | AssetAssignmentHistory |
| Xoá vĩnh viễn tài sản | — | — | — | Trả slot bản quyền, xoá ItDeviceProfile |
| Ghi kiểm định | — | — | — | Upload, MedicalDeviceProfile.nextCalibrationDueDate |
| Nhập/xuất kho | — | — | — | ConsumableTransaction |
| Import Excel | — | — | — | ImportHistory |
| ADMIN dùng quyền bypass | — | — | ADMIN_BYPASS | — |
| Cron cảnh báo (mục 4) | Có | Có | — | Cờ `*AlertSentAt` |
| Báo cáo tuần | — | Có | — | — |
| Thông báo hàng loạt (admin) | Người được chọn | Tuỳ chọn | — | — (`backend/src/services/notifications/notification.service.ts#broadcastNotificationService`) |

**Không** ghi UserAudit: tài sản, kho vật tư, nhà cung cấp, hợp đồng, bản quyền, upload. Các domain này lưu dấu vết bằng `createdBy`/`updatedBy`, lịch sử riêng (AssetAssignmentHistory, ConsumableTransaction) hoặc ImportHistory.

---

## 6. Đối chiếu với `luong-du-lieu-DMS.html` (2026-08-20)

| Nội dung trong file HTML cũ | Thực tế ngày 2026-11-29 |
|---|---|
| 18 module, 86 path, 115 operation (dựng từ OpenAPI v1.0.0) | 21 route prefix (mục 1). Chưa đếm lại số operation |
| Route `/api/assets`, `assets/alerts/run` | Đã tách thành `/api/it-assets` và `/api/medical-assets` (DEV-111→120); route cũ đã gỡ |
| "File đính kèm của Document được xử lý qua module Upload trước" | **Sai.** Document không tham chiếu Upload (mục 3.7) |
| "Mọi thao tác tạo/sửa/xoá … đều được ghi vào User Audit Log" | **Sai.** UserAudit chỉ ghi ở auth, users, departments, documents và ADMIN_BYPASS (mục 5) |
| RBAC Gate có "điều kiện động từ Policy (ABAC)" trên mọi route | Policy chỉ chạy ở 3 route xem chi tiết hồ sơ, và chỉ khi user thiếu quyền thường (mục 2) |
| 2 job cảnh báo (tài sản, thiết bị y tế) | 7 cron job (mục 4) |
| Không có | Kho vật tư, nhà cung cấp/hợp đồng, bản quyền phần mềm, hồ sơ CNTT, 2FA, quản lý phiên, xuất PDF hồ sơ, SLA duyệt, báo cáo tuần |
| Luồng Đăng nhập, Document → Workflow → Notification, Assignment, Dashboard đọc thẳng MongoDB | Vẫn đúng về hướng đi; chi tiết đã bổ sung ở mục 3 |
