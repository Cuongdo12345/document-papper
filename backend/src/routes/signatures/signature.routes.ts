import { Router } from "express";
import {
  createSignature,
  deleteSignature,
  getSignatureImage,
  listSelectableSignatures,
  listSignatures,
  updateSignature,
} from "../../controllers/signatures/signature.controller";
import { authenticate } from "../../middlewares/auth.middleware";
import { authorizePermission } from "../../middlewares/authorizePermission.middleware";
import { uploadSignatureImage } from "../../middlewares/upload.middleware";
import { validateBody, validateParams, validateQuery } from "../../middlewares/validate.middleware";
import { IdParamDTO } from "../../dto/common.dto";
import {
  CreateSignatureDTO,
  QuerySignatureDTO,
  SelectableSignatureQueryDTO,
  UpdateSignatureDTO,
} from "../../dto/signatures/signatures.dto";

const router = Router();

// DEV-145 — thư viện chữ ký khoa/phòng. Ảnh chữ ký là dữ liệu cá nhân: chỉ phục vụ qua các route có xác thực dưới đây.

router.post("/", authenticate, authorizePermission("SIGNATURE_MANAGE"), uploadSignatureImage.single("image"), validateBody(CreateSignatureDTO), createSignature);
router.get("/", authenticate, authorizePermission("SIGNATURE_VIEW"), validateQuery(QuerySignatureDTO), listSignatures);

// Danh sách chữ ký người gọi được phép chọn cho một ô ký của giấy (lọc theo khoa/vai trò/quyền trong service). Quyền vào route:
// xem tài liệu; quyền gán thật sự (khoa mình / SIGNATURE_ATTACH_HEAD / SIGNATURE_ATTACH_ANY_DEPARTMENT) kiểm trong service.
// Static path PHẢI đứng trước "/:id".
router.get("/selectable", authenticate, authorizePermission("DOCUMENT_VIEW"), validateQuery(SelectableSignatureQueryDTO), listSelectableSignatures);

router.get("/:id/image", authenticate, authorizePermission("SIGNATURE_VIEW"), validateParams(IdParamDTO), getSignatureImage);
router.patch("/:id", authenticate, authorizePermission("SIGNATURE_MANAGE"), validateParams(IdParamDTO), validateBody(UpdateSignatureDTO), updateSignature);
router.delete("/:id", authenticate, authorizePermission("SIGNATURE_MANAGE"), validateParams(IdParamDTO), deleteSignature);

export default router;
