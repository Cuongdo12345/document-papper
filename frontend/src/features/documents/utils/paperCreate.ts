import type { DocumentSubType } from "@/types/document.types";
import { emptyRow, type PaperEditState } from "@/features/documents/utils/paperEdit";

/**
 * [DEV-139/FE-56] Phần thuần của màn "tạo giấy đề xuất bằng bản giấy": loại giấy và lời giải thích chọn loại (theo
 * DEV-133 mục 4.2bis, người dùng đã chốt), ngày giấy, trạng thái trống và `meta` tạm để hỏi backend nhắc loại giấy.
 */

/** 3 loại giấy đề xuất gõ được trên bản giấy (biên bản lập từ giấy đề xuất, xem `CreateReportModal`). */
export const PAPER_PROPOSAL_SUB_TYPES = ["PROPOSE_INK", "PROPOSE_REPAIR", "PROPOSE_PROCUREMENT"] as const satisfies readonly DocumentSubType[];
export type PaperProposalSubType = (typeof PAPER_PROPOSAL_SUB_TYPES)[number];

/** Tên loại giấy ở ô chọn: khớp tiêu đề trên tờ giấy (backend `PROPOSAL_FORMS[].title`). */
export const PAPER_SUB_TYPE_LABEL: Record<PaperProposalSubType, string> = {
  PROPOSE_INK: "Giấy đề xuất thay mực",
  PROPOSE_REPAIR: "Giấy báo sửa chữa thiết bị",
  PROPOSE_PROCUREMENT: "Giấy đề xuất dự trù",
};

/** Khi nào dùng loại giấy nào (DEV-133 mục 4.2bis). Chỉ để người nhập tự đối chiếu, không ràng buộc gì. */
export const PAPER_SUB_TYPE_GUIDE: Record<PaperProposalSubType, string> = {
  PROPOSE_INK:
    "Dùng cho sạc/nạp mực (ghi “Máy in”, “Mực sạc – phòng …”). Thay linh kiện máy in hoặc hộp mực mới (drum, gạt, trục, bộ sấy…) cũng ghi ở giấy này, kèm biên bản xác nhận tình trạng.",
  PROPOSE_REPAIR:
    "Dùng cho việc “Sửa…” (kẹt giấy, điện thoại, mạng…). Thay linh kiện máy tính hoặc thiết bị ngoại vi (RAM, ổ cứng, màn hình, chuột…) ghi “Máy vi tính” ở giấy này, kèm biên bản kiểm tra hư hỏng.",
  PROPOSE_PROCUREMENT: "Dùng cho phần còn lại: cable, nẹp, dây điện, thi công, chuyển/tháo camera, máy chấm công, mua thêm thiết bị.",
};

/** Biên bản đi kèm của từng loại giấy (khớp `REPORT_SUBTYPE_FOR_PROPOSAL`); dự trù không có. */
export const PAPER_REPORT_NOTE: Record<PaperProposalSubType, string | null> = {
  PROPOSE_INK: "Biên bản đi kèm: xác nhận tình trạng (khi có linh kiện máy in). Lập luôn ở ô bên dưới tờ giấy, hoặc lập sau khi lưu giấy.",
  PROPOSE_REPAIR: "Biên bản đi kèm: kiểm tra hư hỏng (khi thay linh kiện máy tính). Lập luôn ở ô bên dưới tờ giấy, hoặc lập sau khi lưu giấy.",
  PROPOSE_PROCUREMENT: null,
};

/** Tên biên bản đi kèm để ghi ở ô "Lập luôn …" (khớp `REPORT_DEFAULT_TITLE` viết thường chữ đầu). */
export const PAPER_REPORT_LABEL: Record<PaperProposalSubType, string | null> = {
  PROPOSE_INK: "biên bản xác nhận tình trạng thiết bị",
  PROPOSE_REPAIR: "biên bản kiểm tra tình trạng hư hỏng",
  PROPOSE_PROCUREMENT: null,
};

/** Tiêu đề tài liệu mặc định theo loại giấy (người nhập sửa được). */
export const defaultPaperTitle = (subType: PaperProposalSubType): string => PAPER_SUB_TYPE_LABEL[subType];

export const isPaperProposalSubType = (v: string): v is PaperProposalSubType => (PAPER_PROPOSAL_SUB_TYPES as readonly string[]).includes(v);

/** Ngày hôm nay theo giờ Việt Nam, dạng `YYYY-MM-DD` (cùng cách tính ngày với backend `toVnDateKey`). */
export const vnToday = (now: Date = new Date()): string => new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

/** Tờ giấy đề xuất trắng: một dòng thiết bị để gõ, các ô còn lại trống. */
export function blankProposalEditState(): PaperEditState {
  return { location: "", participants: [], devices: [], inspectionResult: "", remedy: "", deviceUser: "", reportingUnit: "", rows: [emptyRow()] };
}

/**
 * `meta` TẠM (không kiểm tra, không lưu) để hỏi backend dựng bản giấy và nhắc loại giấy khi người dùng đang gõ dở:
 * bỏ dòng trống, số lượng sai thì coi là 1. Lưu thật dùng `paperEditToMeta` (có kiểm tra, báo lỗi từng dòng).
 */
export function paperEditToDraftMeta(state: PaperEditState): Record<string, unknown> {
  const items = state.rows
    .filter((r) => r.name.trim() || r.note.trim())
    .map((r) => {
      const quantity = Number(r.quantity);
      return {
        deviceName: r.name.trim(),
        quantity: Number.isFinite(quantity) && quantity >= 1 ? quantity : 1,
        ...(r.note.trim() ? { note: r.note.trim() } : {}),
      };
    });
  return items.length > 0 ? { items } : {};
}
