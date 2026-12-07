// services/documents/proposalTypeHints.ts
//
// DEV-139 — gợi ý "loại giấy" khi người dùng gõ giấy đề xuất trên bản giấy. Hàm THUẦN (không DB), chỉ NHẮC, không
// bao giờ tự đổi loại giấy. Dùng đúng bộ từ khoá của đối chiếu bảng kê (`classifyItemGroup`, `REFILL`) nên hai nơi
// nhất quán; quy tắc loại giấy là của DEV-133 mục 4.2bis (user chốt):
//   sạc/nạp mực                          → giấy đề xuất thay mực        (PROPOSE_INK)
//   linh kiện máy in / hộp mực mới       → giấy thay mực + biên bản xác nhận tình trạng (CONFIRM_STATUS)
//   "Sửa…"                               → giấy báo sửa chữa            (PROPOSE_REPAIR)
//   linh kiện máy tính / thiết bị ngoại vi → giấy sửa chữa "Máy vi tính" + biên bản kiểm tra hư hỏng (CHECK_DAMAGE)
//   còn lại (cable, nẹp, thi công, camera…) → giấy đề xuất dự trù        (PROPOSE_PROCUREMENT)
import { DocumentSubType } from "../../models/documents/document.model";
import { foldVietnamese } from "../../shared/utils/vietnameseText.util";
import { classifyItemGroup } from "./supplierStatementRules";

export type HintCode =
  /** Nội dung giống giấy thay mực (sạc/nạp mực) nhưng đang là loại khác. */
  | "LOOKS_LIKE_INK"
  /** Nội dung giống giấy báo sửa chữa ("Sửa…", kẹt giấy) nhưng đang là loại khác. */
  | "LOOKS_LIKE_REPAIR"
  /** Nội dung giống giấy dự trù (cable, nẹp, thi công, camera…) nhưng đang là giấy thay mực/sửa chữa. */
  | "LOOKS_LIKE_PROCUREMENT"
  /** Linh kiện máy in: thuộc giấy thay mực + biên bản xác nhận tình trạng. */
  | "PRINTER_PART"
  /** Linh kiện máy tính/ngoại vi: thuộc giấy sửa chữa + biên bản kiểm tra hư hỏng. */
  | "COMPUTER_PART";

export interface ProposalHint {
  code: HintCode;
  level: "info" | "warning";
  message: string;
  /** Loại giấy nên dùng (nếu hint khuyên đổi loại). Frontend chỉ HIỂN THỊ, người dùng tự quyết. */
  suggestedSubType?: DocumentSubType;
  /** Biên bản nên lập sau khi lưu giấy (nếu có). */
  suggestedReportSubType?: DocumentSubType;
  /** Số thứ tự (từ 1) các dòng gây ra gợi ý, để người dùng biết dòng nào. */
  rows: number[];
}

export interface HintRow {
  name: string;
  note?: string;
}

/** "sạc mực", "nạp mực", "đổ mực" — cùng mẫu với `lineKindOf` ở `supplierStatementReconcile.ts`. */
const REFILL = /\b(muc sac|sac muc|nap muc|do muc)\b/;

type RowKind = "REFILL" | "PRINTER_PART" | "REPAIR" | "COMPUTER_PART" | "PROCUREMENT" | "NONE";

/** Phân loại 1 dòng theo nội dung (tên thiết bị + ghi chú). Chữ trống → NONE. */
export const classifyRow = (row: HintRow): RowKind => {
  const joined = `${row.name ?? ""} ${row.note ?? ""}`.trim();
  if (!joined) return "NONE";
  const group = classifyItemGroup(joined);
  if (group === "PRINT_SUPPLIES") return REFILL.test(foldVietnamese(joined)) ? "REFILL" : "PRINTER_PART";
  if (group === "REPAIR") return "REPAIR";
  if (group === "PC_COMPONENTS" || group === "PERIPHERALS") return "COMPUTER_PART";
  if (group === "CAMERA_PHONE" || group === "NETWORK_ELECTRICAL") return "PROCUREMENT";
  return "NONE";
};

const rowsOf = (kinds: RowKind[], wanted: RowKind): number[] =>
  kinds.flatMap((kind, i) => (kind === wanted ? [i + 1] : []));

export const suggestProposalHints = (subType: DocumentSubType | string, rows: readonly HintRow[]): ProposalHint[] => {
  const kinds = rows.map(classifyRow);
  const hints: ProposalHint[] = [];

  const refill = rowsOf(kinds, "REFILL");
  const printerPart = rowsOf(kinds, "PRINTER_PART");
  const repair = rowsOf(kinds, "REPAIR");
  const computerPart = rowsOf(kinds, "COMPUTER_PART");
  const procurement = rowsOf(kinds, "PROCUREMENT");

  const isInk = subType === DocumentSubType.PROPOSE_INK;
  const isRepair = subType === DocumentSubType.PROPOSE_REPAIR;

  if (refill.length > 0 && !isInk) {
    hints.push({
      code: "LOOKS_LIKE_INK",
      level: "warning",
      message: "Nội dung giống giấy đề xuất thay mực (sạc/nạp mực). Nên chọn loại giấy “Đề xuất thay mực”.",
      suggestedSubType: DocumentSubType.PROPOSE_INK,
      rows: refill,
    });
  }

  if (repair.length > 0 && !isRepair) {
    hints.push({
      code: "LOOKS_LIKE_REPAIR",
      level: "warning",
      message: "Nội dung giống giấy báo sửa chữa (“Sửa…”, kẹt giấy). Nên chọn loại giấy “Báo sửa chữa”.",
      suggestedSubType: DocumentSubType.PROPOSE_REPAIR,
      rows: repair,
    });
  }

  if (printerPart.length > 0) {
    hints.push(
      isInk
        ? {
            code: "PRINTER_PART",
            level: "info",
            message:
              "Linh kiện máy in (drum, gạt, trục, bộ sấy, hộp mực mới…) ghi vào giấy thay mực. Tích ô “Lập luôn biên bản” bên dưới tờ giấy để lập biên bản xác nhận tình trạng cùng lúc (hoặc bấm “Lập biên bản” sau khi lưu).",
            suggestedReportSubType: DocumentSubType.CONFIRM_STATUS,
            rows: printerPart,
          }
        : {
            code: "PRINTER_PART",
            level: "warning",
            message:
              "Linh kiện máy in thuộc giấy đề xuất thay mực (“Máy in”, “Thay linh kiện – phòng …”) kèm biên bản xác nhận tình trạng. Nên chọn loại giấy “Đề xuất thay mực”.",
            suggestedSubType: DocumentSubType.PROPOSE_INK,
            suggestedReportSubType: DocumentSubType.CONFIRM_STATUS,
            rows: printerPart,
          },
    );
  }

  if (computerPart.length > 0) {
    hints.push(
      isRepair
        ? {
            code: "COMPUTER_PART",
            level: "info",
            message:
              "Linh kiện máy tính/thiết bị ngoại vi ghi trên giấy báo sửa chữa (“Máy vi tính”). Tích ô “Lập luôn biên bản” bên dưới tờ giấy để lập biên bản kiểm tra hư hỏng ghi các linh kiện cùng lúc (hoặc bấm “Lập biên bản” sau khi lưu).",
            suggestedReportSubType: DocumentSubType.CHECK_DAMAGE,
            rows: computerPart,
          }
        : {
            code: "COMPUTER_PART",
            level: "warning",
            message:
              "Linh kiện máy tính/thiết bị ngoại vi thuộc giấy báo sửa chữa (“Máy vi tính”, “Thay linh kiện – phòng …”) kèm biên bản kiểm tra hư hỏng. Nếu là mua mới thì giữ loại hiện tại.",
            suggestedSubType: DocumentSubType.PROPOSE_REPAIR,
            suggestedReportSubType: DocumentSubType.CHECK_DAMAGE,
            rows: computerPart,
          },
    );
  }

  if (procurement.length > 0 && (isInk || isRepair)) {
    hints.push({
      code: "LOOKS_LIKE_PROCUREMENT",
      level: "warning",
      message: "Nội dung (cable, nẹp, dây điện, thi công, camera…) giống giấy đề xuất dự trù. Nên chọn loại giấy “Đề xuất dự trù”.",
      suggestedSubType: DocumentSubType.PROPOSE_PROCUREMENT,
      rows: procurement,
    });
  }

  return hints;
};

/** Có dòng nào là linh kiện máy in không (dùng để quyết định có tra "giấy thay mực cùng ngày" không). */
export const hasPrinterPartRow = (rows: readonly HintRow[]): boolean => rows.some((r) => classifyRow(r) === "PRINTER_PART");
