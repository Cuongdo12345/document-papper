import { Request, Response } from "express";
import {
  createSignatureService,
  deleteSignatureService,
  getSignatureImageService,
  listSelectableSignaturesService,
  listSignaturesService,
  updateSignatureService,
  type SignatureCaller,
} from "../../services/signatures/signatures.service";
import { catchAsync } from "../../shared/utils/catchAsync";
import ApiError from "../../shared/errors/ApiError";
import { getCachedPermissions } from "../../services/rbac/permission.cache";
import { PERMISSIONS } from "../../shared/constants/permission.constant";

/** Cờ quyền gán chữ ký của người gọi — tra qua cache permission (KHÔNG đọc từ body, `req.user.permissions` luôn rỗng). */
export async function buildSignatureCaller(req: Request): Promise<SignatureCaller> {
  const userPermissions = await getCachedPermissions(req.user!._id.toString());
  return {
    userId: req.user!._id,
    isAdmin: req.user!.role.isSystemRole === true,
    department: req.user!.department,
    canAttachHead: userPermissions.includes(PERMISSIONS.SIGNATURE_ATTACH_HEAD),
    canAttachAnyDepartment: userPermissions.includes(PERMISSIONS.SIGNATURE_ATTACH_ANY_DEPARTMENT),
  };
}

export const createSignature = catchAsync(async (req: Request, res: Response) => {
  if (!req.file) throw ApiError.badRequest("Thiếu file ảnh chữ ký (trường `image`)");
  const data = await createSignatureService({ ...req.body, file: req.file.buffer, userId: req.user!._id });
  res.status(201).json({ success: true, message: "Nhập chữ ký thành công", data });
});

export const listSignatures = catchAsync(async (req: Request, res: Response) => {
  const result = await listSignaturesService(req.query as any);
  res.json({ success: true, message: "Lấy danh sách chữ ký thành công", ...result });
});

export const listSelectableSignatures = catchAsync(async (req: Request, res: Response) => {
  const { department, slot } = req.query as any;
  const data = await listSelectableSignaturesService(await buildSignatureCaller(req), department, slot);
  res.json({ success: true, message: "Lấy danh sách chữ ký có thể chọn thành công", data });
});

export const getSignatureImage = catchAsync(async (req: Request, res: Response) => {
  const { data, contentType } = await getSignatureImageService(req.params.id as string);
  res.setHeader("Content-Type", contentType);
  // Dữ liệu cá nhân: không cho cache dùng chung/proxy.
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.send(data);
});

export const updateSignature = catchAsync(async (req: Request, res: Response) => {
  const data = await updateSignatureService(req.params.id as string, req.body, req.user!._id);
  res.json({ success: true, message: "Cập nhật chữ ký thành công", data });
});

export const deleteSignature = catchAsync(async (req: Request, res: Response) => {
  await deleteSignatureService(req.params.id as string, req.user!._id);
  res.json({ success: true, message: "Xoá chữ ký thành công" });
});
