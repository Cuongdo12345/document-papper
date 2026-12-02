import { Request, Response } from "express";
import { catchAsync } from "../../shared/utils/catchAsync";
import { getSystemDesignService } from "../../services/systemDesign/systemDesign.service";
import { getDataFlowDocService } from "../../services/systemDesign/dataFlowDoc.service";
import ApiError from "../../shared/errors/ApiError";

/**
 * DEV-073 (2026-09-21) — `GET /api/system-design`, gate `SYSTEM_DESIGN_VIEW`
 * (route). Trả bản đồ module/model/quan hệ đọc TRỰC TIẾP từ Mongoose schema
 * đang chạy — không có input, không có side-effect, không đọc DB thật
 * (chỉ đọc metadata schema đã compile sẵn trong process).
 */
export const getSystemDesign = catchAsync(async (_req: Request, res: Response) => {
  const data = getSystemDesignService();

  res.json({
    success: true,
    data,
  });
});

/**
 * DEV-124 (2026-11-29) — `GET /api/system-design/data-flows`, gate
 * `SYSTEM_DESIGN_VIEW` (route). Trả nguyên văn `docs/DATA_FLOW_DIAGRAMS.md`;
 * 404 khi bản chạy không có thư mục `docs/` (cùng giới hạn với project-docs).
 */
export const getDataFlowDoc = catchAsync(async (_req: Request, res: Response) => {
  const data = getDataFlowDocService();
  if (!data) {
    throw ApiError.notFound("Không tìm thấy tài liệu luồng dữ liệu (docs/DATA_FLOW_DIAGRAMS.md)");
  }

  res.json({
    success: true,
    data,
  });
});
