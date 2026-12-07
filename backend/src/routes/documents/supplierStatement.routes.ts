// routes/documents/supplierStatement.routes.ts
//
// DEV-130 (đợt 4, 2026-12-04) — bảng kê công nợ nhà cung cấp, mount tại `/api/supplier-statements` (app.ts).
// Quyền RIÊNG `SUPPLIER_STATEMENT_*` (tách khỏi `DOCUMENT_*`, DEV-130 mục 7): VIEW = xem/tải; IMPORT = xem trước,
// lưu nháp, xác nhận; UPDATE = sửa dòng, xoá nháp, huỷ xác nhận (huỷ xác nhận còn phải là ADMIN — kiểm ở service).
// Thứ tự: authenticate → authorizePermission → upload/validate, để người chưa đăng nhập/thiếu quyền bị chặn TRƯỚC
// khi máy chủ nhận file. Đường dẫn tĩnh ("/template", "/import"...) khai TRƯỚC "/:id".
import { Router } from "express";
import {
  confirmSupplierStatement,
  deleteSupplierStatement,
  downloadSupplierStatementSourceFile,
  downloadSupplierStatementTemplate,
  exportSupplierStatementReconciliation,
  getSupplierStatementDetail,
  getSupplierStatementReconciliation,
  importSupplierStatement,
  listSupplierStatements,
  lockSupplierStatementReconciliation,
  previewSupplierStatement,
  unconfirmSupplierStatement,
  unlockSupplierStatementReconciliation,
  updateSupplierStatementLine,
  updateSupplierStatementReconciliationMatches,
} from "../../controllers/documents/supplierStatement.controller";
import { authenticate } from "../../middlewares/auth.middleware";
import { authorizePermission } from "../../middlewares/authorizePermission.middleware";
import { uploadExcel } from "../../middlewares/upload.middleware";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.middleware";
import { IdParamDTO } from "../../dto/common.dto";
import {
  ImportStatementDTO,
  LockReconciliationDTO,
  PreviewStatementDTO,
  QueryReconciliationDTO,
  QueryStatementDetailDTO,
  QueryStatementsDTO,
  StatementLineParamDTO,
  UpdateReconciliationMatchesDTO,
  UpdateStatementLineDTO,
} from "../../dto/documents/supplierStatement.dto";

const router = Router();

router.get("/template", authenticate, authorizePermission("SUPPLIER_STATEMENT_VIEW"), downloadSupplierStatementTemplate);

router.post(
  "/import/preview",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_IMPORT"),
  uploadExcel.single("file"),
  validateBody(PreviewStatementDTO),
  previewSupplierStatement,
);

router.post(
  "/import",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_IMPORT"),
  uploadExcel.single("file"),
  validateBody(ImportStatementDTO),
  importSupplierStatement,
);

router.get(
  "/",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_VIEW"),
  validateQuery(QueryStatementsDTO),
  listSupplierStatements,
);

router.get(
  "/:id",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_VIEW"),
  validateParams(IdParamDTO),
  validateQuery(QueryStatementDetailDTO),
  getSupplierStatementDetail,
);

router.get(
  "/:id/source-file",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_VIEW"),
  validateParams(IdParamDTO),
  downloadSupplierStatementSourceFile,
);

router.post(
  "/:id/confirm",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_IMPORT"),
  validateParams(IdParamDTO),
  confirmSupplierStatement,
);

router.post(
  "/:id/unconfirm",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_UPDATE"),
  validateParams(IdParamDTO),
  unconfirmSupplierStatement,
);

router.patch(
  "/:id/lines/:rowKey",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_UPDATE"),
  validateParams(StatementLineParamDTO),
  validateBody(UpdateStatementLineDTO),
  updateSupplierStatementLine,
);

/* ---------- DEV-133 đợt 6: đối chiếu cuối tháng — quyền RIÊNG SUPPLIER_STATEMENT_RECONCILE (ADMIN, IT,
   PHONG_VAT_TU_TTB; user chốt 2026-12-05). Huỷ chốt còn phải là ADMIN (kiểm ở service). ---------- */

router.get(
  "/:id/reconciliation/export",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_RECONCILE"),
  validateParams(IdParamDTO),
  validateQuery(QueryReconciliationDTO),
  exportSupplierStatementReconciliation,
);

router.get(
  "/:id/reconciliation",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_RECONCILE"),
  validateParams(IdParamDTO),
  validateQuery(QueryReconciliationDTO),
  getSupplierStatementReconciliation,
);

router.put(
  "/:id/reconciliation/matches",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_RECONCILE"),
  validateParams(IdParamDTO),
  validateBody(UpdateReconciliationMatchesDTO),
  updateSupplierStatementReconciliationMatches,
);

router.post(
  "/:id/reconciliation/lock",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_RECONCILE"),
  validateParams(IdParamDTO),
  validateBody(LockReconciliationDTO),
  lockSupplierStatementReconciliation,
);

router.post(
  "/:id/reconciliation/unlock",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_RECONCILE"),
  validateParams(IdParamDTO),
  unlockSupplierStatementReconciliation,
);

router.delete(
  "/:id",
  authenticate,
  authorizePermission("SUPPLIER_STATEMENT_UPDATE"),
  validateParams(IdParamDTO),
  deleteSupplierStatement,
);

export default router;
