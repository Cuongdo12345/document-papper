import { Request, Response } from "express";
import {
  createAssetService,
  getAllAssetsService,
  getAssetByIdService,
  updateAssetService,
  deleteAssetService,
  bulkDeleteAssetService,
  hardDeleteAssetService,
  restoreAssetService,
  bulkRestoreAssetService,
} from "../../services/assets/assetDevice/asset.service";
import {
  generateAssetQRCodeService,
  checkInAssetService,
  findAssetByCodeService,
} from "../../services/assets/assetDevice/assetQRCode.service";
import {
  exportAssetsExcelPRO,
  getImportAssetsExcelTemplate,
  importAssetsExcel,
} from "../../services/assets/assetDevice/assetExcel.service";
import { catchAsync } from "../../shared/utils/catchAsync";
import { runAssetAlertsService } from "../../services/assets/assetDevice/assetAlerts.service";
import { getAllDocumentsService } from "../../services/documents/document.service";
import ApiError from "../../shared/errors/ApiError";
import { decodeUploadFileName } from "../../shared/utils/uploadFileName.util";
import { getAssetScope } from "../../middlewares/assetScope.middleware";

/**
 * CREATE
 */
export const createAsset = catchAsync(async (req: Request, res: Response) => {
  const asset = await createAssetService(req.body, req.user?._id, getAssetScope(res));

  res.status(201).json({
    message: "Tạo tài sản thành công",
    data: asset,
  });
});

/**
 * GET ALL
 */
export const getAllAssets = catchAsync(async (req: Request, res: Response) => {
  const result = await getAllAssetsService(req.query, getAssetScope(res));

  res.json({
    message: "Lấy danh sách tài sản thành công",
    ...result,
  });
});

/**
 * GET BY ID
 */
export const getAssetById = catchAsync(async (req: Request, res: Response) => {
  const asset = await getAssetByIdService(req.params.id);

  res.json({
    message: "Lấy chi tiết tài sản thành công",
    data: asset,
  });
});

/**
 * UPDATE
 */
export const updateAsset = catchAsync(async (req: Request, res: Response) => {
  const asset = await updateAssetService(
    req.params.id,
    req.body,
    req.user?._id,
  );

  res.json({
    message: "Cập nhật tài sản thành công",
    data: asset,
  });
});

/**
 * DELETE
 */
export const deleteAsset = catchAsync(async (req: Request, res: Response) => {
  await deleteAssetService(req.params.id, req.user?._id);

  res.json({
    message: "Xoá tài sản thành công",
  });
});

/**
 * BULK DELETE (xoá mềm hàng loạt — DEV-060, 2026-09-16)
 */
export const bulkDeleteAssets = catchAsync(async (req: Request, res: Response) => {
  const result = await bulkDeleteAssetService(req.body.ids, req.user?._id, getAssetScope(res));

  res.json({
    message: `Đã xoá ${result.deletedIds.length}/${req.body.ids.length} tài sản`,
    data: result,
  });
});

/**
 * HARD DELETE (xoá vĩnh viễn — chỉ áp dụng cho asset đã soft-delete trước đó)
 */
export const hardDeleteAsset = catchAsync(
  async (req: Request, res: Response) => {
    await hardDeleteAssetService(req.params.id);

    res.json({
      message: "Xoá vĩnh viễn tài sản thành công",
    });
  },
);

/**
 * RESTORE (khôi phục tài sản đã soft-delete)
 */
export const restoreAsset = catchAsync(async (req: Request, res: Response) => {
  const asset = await restoreAssetService(req.params.id, req.user?._id);

  res.json({
    message: "Khôi phục tài sản thành công",
    data: asset,
  });
});

/**
 * BULK RESTORE (khôi phục hàng loạt — DEV-062, 2026-09-17)
 */
export const bulkRestoreAssets = catchAsync(async (req: Request, res: Response) => {
  const result = await bulkRestoreAssetService(req.body.ids, req.user?._id, getAssetScope(res));

  res.json({
    message: `Đã khôi phục ${result.deletedIds.length}/${req.body.ids.length} tài sản`,
    data: result,
  });
});

/**
 * 🔗 GIAI ĐOẠN 4 — chạy tay cảnh báo bảo hành/bảo trì (không cần chờ cron
 * 8h sáng), hữu ích để test/demo.
 */
export const runAssetAlerts = catchAsync(
  async (req: Request, res: Response) => {
    const result = await runAssetAlertsService(getAssetScope(res));

    res.json({
      message: "Chạy kiểm tra cảnh báo Asset thành công",
      data: result,
    });
  },
);

/* =====================================================================
   GIAI ĐOẠN 5 — Import/export Excel hàng loạt
===================================================================== */

/**
 * EXPORT — `exportAssetsExcelPRO` tự lo TOÀN BỘ response (stream Excel
 * trực tiếp + `res.end()` bên trong) — KHÔNG gọi `res.json/status/send`
 * sau khi hàm chạy xong (giống hệt quy ước của `exportDocumentsExcel`).
 */
export const exportAssets = catchAsync(async (req: Request, res: Response) => {
  await exportAssetsExcelPRO(req.query, res, getAssetScope(res));
});

/**
 * TEMPLATE — file mẫu để tải về trước khi import.
 */
export const downloadAssetImportTemplate = catchAsync(
  async (req: Request, res: Response) => {
    await getImportAssetsExcelTemplate(res);
  },
);

/**
 * IMPORT — hỗ trợ dry-run: `?dryRun=true` để xem trước, không truyền
 * (hoặc `dryRun=false`) để import thật.
 */
export const importAssets = catchAsync(async (req: Request, res: Response) => {
  if (!req.file) {
    throw ApiError.badRequest("Vui lòng chọn file Excel");
  }

  const dryRun = String(req.query.dryRun).toLowerCase() === "true";

  const result = await importAssetsExcel(req.file.buffer, req.user?._id, {
    dryRun,
    fileName: decodeUploadFileName(req.file.originalname),
    assetType: getAssetScope(res),
  });

  res.json({
    message: dryRun
      ? "Xem trước import thành công (chưa lưu dữ liệu)"
      : "Import thành công",
    data: result,
  });
});

/* =====================================================================
   GIAI ĐOẠN 5 — QR code kiểm kê
===================================================================== */

/**
 * GET QR CODE — trả về ảnh PNG trực tiếp (Content-Type: image/png), không
 * phải JSON — để FE có thể nhúng thẳng vào thẻ `<img src="...">` hoặc in ra
 * tem dán mà không cần xử lý base64 thủ công.
 */
export const getAssetQRCode = catchAsync(
  async (req: Request, res: Response) => {
    const buffer = await generateAssetQRCodeService(req.params.id);

    res.setHeader("Content-Type", "image/png");
    res.send(buffer);
  },
);

/**
 * LOOKUP BY ASSET CODE — dùng ngay sau khi quét QR (đầu đọc mã vạch/QR đa
 * số hoạt động như bàn phím, gõ thẳng nội dung mã vào ô input trên FE).
 * Trả về thông tin đầy đủ để FE hiển thị cho nhân viên XÁC NHẬN trước khi
 * gọi tiếp check-in — xem giải thích ở `findAssetByCodeService`.
 */
export const lookupAssetByCode = catchAsync(
  async (req: Request, res: Response) => {
    const asset = await findAssetByCodeService(String(req.params.assetCode), getAssetScope(res));

    res.json({
      message: "Tìm thấy tài sản",
      data: asset,
    });
  },
);

/**
 * CHECK-IN — xác nhận đã kiểm kê thấy tài sản (không đổi status/department).
 */
export const checkInAsset = catchAsync(async (req: Request, res: Response) => {
  const asset = await checkInAssetService(req.params.id, req.user?._id);

  res.json({
    message: "Ghi nhận kiểm kê thành công",
    data: asset,
  });
});

/**
 * GIAI ĐOẠN 3 (đính kèm manual) — danh sách tài liệu liên quan tới 1 asset
 * (dùng cho: xem manual/hướng dẫn sử dụng, đề xuất sửa chữa, biên bản...
 * của thiết bị này). KHÔNG viết lại query logic — gọi thẳng
 * `getAllDocumentsService` đã có sẵn đầy đủ pagination/filter/sort, chỉ ép
 * cứng `relatedAsset = :id` từ URL param.
 *
 * FE cho phép lọc thêm qua query string như bình thường, vd:
 *   GET /api/it-assets|medical-assets/:id/documents?subType=MANUAL   (chỉ xem manual)
 *   GET /api/it-assets|medical-assets/:id/documents               (toàn bộ tài liệu liên quan)
 *
 * Đây chính là bước "nối QR tới thông tin thiết bị" đã đề cập ở roadmap:
 * QR code (xem `assetQRCode.service.ts`) CHỦ Ý chỉ encode `assetCode`
 * (không encode URL — lý do đã giải thích tại đó). Luồng đúng: FE quét QR
 * → gọi `GET /api/it-assets|medical-assets/lookup/:assetCode` (đã có) lấy `assetId` → gọi
 * endpoint này để lấy danh sách manual/tài liệu của đúng thiết bị đó.
 */
export const getAssetDocuments = catchAsync(
  async (req: Request, res: Response) => {
    // DEV-030: `getAllDocumentsService` đổi signature sang
    // `{query, callerDepartment, isAdmin}` để department-scoping cho non-admin
    // (xem `document.controller.ts::getAllDocuments`) — endpoint này gọi
    // CHUNG service đó nên PHẢI truyền đủ 2 field mới, nếu không sẽ là đường
    // vòng bỏ qua scoping vừa thêm (đọc Document xuyên khoa qua route Asset).
    const result = await getAllDocumentsService({
      query: {
        ...req.query,
        relatedAsset: req.params.id,
      },
      callerDepartment: req.user!.department,
      // 🔒 DEV-001A Phase B hoàn tất (DEV-047, 2026-09-12): chỉ còn đọc cờ
      // security identity `isSystemRole`, đã gỡ lưới đỡ literal "ADMIN".
      isAdmin: req.user!.role.isSystemRole === true,
    });

    res.json({
      message: "Danh sách tài liệu của tài sản",
      ...result,
    });
  },
);