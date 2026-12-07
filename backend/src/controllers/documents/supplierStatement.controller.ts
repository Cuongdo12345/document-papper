// controllers/documents/supplierStatement.controller.ts
//
// DEV-130 (đợt 4) — bảng kê công nợ nhà cung cấp. Nghiệp vụ ở `services/documents/supplierStatement.service.ts`.
import { Request, Response } from "express";
import { catchAsync } from "../../shared/utils/catchAsync";
import ApiError from "../../shared/errors/ApiError";
import {
  confirmSupplierStatementService,
  decodeUploadFileName,
  deleteSupplierStatementService,
  getSupplierStatementDetailService,
  getSupplierStatementSourceFileService,
  importSupplierStatementService,
  listSupplierStatementsService,
  previewSupplierStatementService,
  unconfirmSupplierStatementService,
  updateSupplierStatementLineService,
} from "../../services/documents/supplierStatement.service";
import {
  exportReconciliationService,
  getReconciliationService,
  lockReconciliationService,
  unlockReconciliationService,
  updateReconciliationMatchesService,
} from "../../services/documents/supplierStatementReconciliation.service";
import {
  buildSupplierStatementTemplate,
  SUPPLIER_STATEMENT_TEMPLATE_FILE_NAME,
} from "../../services/documents/supplierStatementTemplate";

const requireFile = (req: Request): Express.Multer.File => {
  if (!req.file) throw ApiError.badRequest("Chưa chọn file Excel bảng kê (trường 'file')");
  return req.file;
};

export const previewSupplierStatement = catchAsync(async (req: Request, res: Response) => {
  const file = requireFile(req);
  const data = await previewSupplierStatementService({
    buffer: file.buffer,
    fileName: decodeUploadFileName(file.originalname),
    vendorId: req.body.vendorId,
  });
  res.json({ message: "Đã đọc bảng kê (chưa lưu)", data });
});

export const importSupplierStatement = catchAsync(async (req: Request, res: Response) => {
  const file = requireFile(req);
  const data = await importSupplierStatementService({
    buffer: file.buffer,
    fileName: decodeUploadFileName(file.originalname),
    mimeType: file.mimetype,
    fileSize: file.size,
    vendorId: req.body.vendorId,
    userId: req.user!._id,
  });
  res.status(data.replaced ? 200 : 201).json({
    // DEV-133 đợt 3: nhập đè nháp thay toàn bộ dòng, không còn lưu bản cũ vào lịch sử phiên bản.
    message: data.replaced ? "Đã ghi đè bản nháp bảng kê" : "Đã lưu nháp bảng kê",
    data,
  });
});

export const listSupplierStatements = catchAsync(async (req: Request, res: Response) => {
  const data = await listSupplierStatementsService(req.query as any);
  res.json({ message: "Lấy danh sách bảng kê thành công", data });
});

export const getSupplierStatementDetail = catchAsync(async (req: Request, res: Response) => {
  const data = await getSupplierStatementDetailService(req.params.id as string, req.query as any);
  res.json({ message: "Lấy chi tiết bảng kê thành công", data });
});

export const confirmSupplierStatement = catchAsync(async (req: Request, res: Response) => {
  const data = await confirmSupplierStatementService(req.params.id as string, req.user!._id);
  res.json({ message: "Đã xác nhận bảng kê", data });
});

export const unconfirmSupplierStatement = catchAsync(async (req: Request, res: Response) => {
  const data = await unconfirmSupplierStatementService(
    req.params.id as string,
    req.user!._id,
    req.user!.role.isSystemRole === true,
  );
  res.json({ message: "Đã huỷ xác nhận bảng kê", data });
});

export const updateSupplierStatementLine = catchAsync(async (req: Request, res: Response) => {
  const data = await updateSupplierStatementLineService(
    req.params.id as string,
    req.params.rowKey as string,
    req.body,
    req.user!._id,
  );
  res.json({ message: "Đã sửa dòng bảng kê", data });
});

export const deleteSupplierStatement = catchAsync(async (req: Request, res: Response) => {
  const data = await deleteSupplierStatementService(req.params.id as string, req.user!._id);
  res.json({ message: "Đã xoá bản nháp bảng kê", data });
});

export const downloadSupplierStatementSourceFile = catchAsync(async (req: Request, res: Response) => {
  const { filePath, fileName } = await getSupplierStatementSourceFileService(req.params.id as string);
  res.download(filePath, fileName);
});

/* ---------- DEV-133 đợt 6: đối chiếu cuối tháng ---------- */

export const getSupplierStatementReconciliation = catchAsync(async (req: Request, res: Response) => {
  const data = await getReconciliationService(req.params.id as string, (req.query as any).windowDays);
  res.json({ message: "Lấy kết quả đối chiếu thành công", data });
});

export const updateSupplierStatementReconciliationMatches = catchAsync(async (req: Request, res: Response) => {
  const data = await updateReconciliationMatchesService(req.params.id as string, req.body.matches, req.user!._id, req.body.windowDays);
  res.json({ message: "Đã lưu cặp ghép", data });
});

export const lockSupplierStatementReconciliation = catchAsync(async (req: Request, res: Response) => {
  const data = await lockReconciliationService(req.params.id as string, req.user!._id, req.body?.windowDays);
  res.json({ message: "Đã chốt đối chiếu tháng", data });
});

export const unlockSupplierStatementReconciliation = catchAsync(async (req: Request, res: Response) => {
  const data = await unlockReconciliationService(req.params.id as string, req.user!._id, req.user!.role.isSystemRole === true);
  res.json({ message: "Đã huỷ chốt đối chiếu tháng", data });
});

export const exportSupplierStatementReconciliation = catchAsync(async (req: Request, res: Response) => {
  const { buffer, fileName } = await exportReconciliationService(req.params.id as string, (req.query as any).windowDays);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.send(buffer);
});

export const downloadSupplierStatementTemplate =catchAsync(async (_req: Request, res: Response) => {
  const buffer = await buildSupplierStatementTemplate();
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${SUPPLIER_STATEMENT_TEMPLATE_FILE_NAME}"`);
  res.send(buffer);
});
