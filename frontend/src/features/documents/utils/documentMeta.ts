
import { z } from "zod";
import type { DocumentMeta, DocumentSubType } from "@/types/document.types";

/**
 * `meta` KHÔNG có schema cứng ở backend (`z.record(z.string(), z.unknown())`).
 * Các helper dưới đây giúp FE nhập/hiển thị nhất quán theo 2 khuôn giấy thật
 * của bệnh viện (DEV-125/FE-48, 2026-12-02 — `ghi-chu/mau-giay-to-document.md`):
 *
 *   - "proposal" (khuôn A, giấy đề xuất) — PROPOSE_REPAIR / PROPOSE_INK / PROPOSE_PROCUREMENT:
 *       { reportingUnit?, items: [{deviceName, quantity, note?, unitPrice, totalPrice}], totalAmount }
 *       `note` in ra ở cột thứ 4 ("Tình trạng" hoặc "Ghi chú"); đơn giá không in lên giấy.
 *   - "report" (khuôn B, biên bản) — CHECK_DAMAGE / CONFIRM_STATUS:
 *       { location?, participants?, inspectedDevices?, inspectionResult, remedy?,
 *         items: [{description, quantity, unitPrice, totalPrice}], totalAmount }
 *       `items` ở biên bản là linh kiện/vật tư thay thế kèm chi phí (dashboard và Excel dùng).
 *   - "raw" — MANUAL: JSON thô.
 *
 * Dữ liệu cũ đã gặp trong DB dev (kiểm tra 2026-12-02): PROPOSE_REPAIR dạng `{issue}`
 * (1 bản, tạo từ web trước FE-48 — 46 bản khác đã là dạng `items` từ Excel),
 * PROPOSE_INK dạng `{printerModel, quantity, unitPrice}` (2 bản). Cả hai được đọc
 * thành dòng bảng khi mở form sửa.
 *
 * Bản PDF in theo mẫu giấy ở backend (`services/documents/documentForm.template.ts`);
 * đổi tên cột thứ 4 thì đổi cả `shared/constants/documentForms.ts` bên backend.
 */

export type MetaShape = "proposal" | "report" | "raw";

export function getMetaShape(subType: DocumentSubType): MetaShape {
  if (subType === "PROPOSE_REPAIR" || subType === "PROPOSE_INK" || subType === "PROPOSE_PROCUREMENT") return "proposal";
  if (subType === "CHECK_DAMAGE" || subType === "CONFIRM_STATUS") return "report";
  return "raw";
}

/** Tên cột thứ 4 của bảng thiết bị trên giấy đề xuất (khớp backend `PROPOSAL_FORMS[].fourthColumn`). */
export const PROPOSAL_FOURTH_COLUMN_LABEL: Partial<Record<DocumentSubType, string>> = {
  PROPOSE_REPAIR: "Tình trạng",
  PROPOSE_INK: "Tình trạng",
  PROPOSE_PROCUREMENT: "Ghi chú",
};

/** Ô số để trống (`valueAsNumber` cho ra NaN) được coi như 0 — đơn giá không bắt buộc. */
const optionalPrice = z.union([z.number().min(0, "Không âm"), z.nan()]).optional();

/**
 * Schema Zod DÙNG CHUNG cho phần "meta" của form Create (`DocumentCreatePage`)
 * và Edit (`DocumentEditModal`) — bắt buộc dùng `.merge()` với schema riêng
 * của từng trang (KHÔNG viết lại 2 schema tương tự nhau độc lập): `zodResolver`
 * + `react-hook-form` yêu cầu type khớp DANH NGHĨA giữa `UseFormReturn<T>` và
 * `Path<T>`/`ArrayPath<T>` dùng trong `DocumentMetaFields` (lỗi build thật đã gặp).
 */
export const metaFieldsSchema = z.object({
  // Khuôn A
  reportingUnit: z.string().optional(),
  // `items` dùng chung: khuôn A = thiết bị; khuôn B = linh kiện/vật tư thay thế.
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Bắt buộc"),
        quantity: z.number({ message: "Nhập số lượng" }).min(1, "Tối thiểu 1"),
        unitPrice: optionalPrice,
        note: z.string().optional(),
      }),
    )
    .optional(),
  // Khuôn B
  location: z.string().optional(),
  participants: z
    .array(
      z.object({
        salutation: z.string().optional(),
        fullName: z.string().optional(),
        position: z.string().optional(),
      }),
    )
    .optional(),
  inspectedDevices: z.array(z.object({ name: z.string().optional() })).optional(),
  inspectionResult: z.string().optional(),
  remedy: z.string().optional(),
  /** [DEV-135] "Họ và tên người sử dụng" (chỉ in ở biên bản của khoa/phòng). */
  deviceUser: z.string().optional(),
  // MANUAL
  rawMetaJson: z.string().optional(),
});

export type MetaItemFormValue = NonNullable<z.infer<typeof metaFieldsSchema>["items"]>[number];
export type MetaFormValues = z.infer<typeof metaFieldsSchema>;

/**
 * [FE-49] Câu hướng khắc phục hay dùng, lấy từ mẫu giấy thật của bệnh viện. Chỉ là GỢI Ý (bấm để điền vào ô,
 * vẫn sửa được), không phải giá trị mặc định tự lưu. Thêm câu mới ở đây khi bệnh viện có thêm mẫu.
 */
export const REMEDY_SUGGESTIONS: readonly string[] = ["Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị"];

/** Một người tham gia biên bản (danh xưng để trống: Ông/Bà do người dùng chọn, không suy từ tên). */
export interface ParticipantFormValue {
  salutation?: string;
  fullName?: string;
  position?: string;
}

/** "Thêm tôi": người đang đăng nhập làm người tham gia, chức danh gợi ý theo khoa/phòng của họ (sửa được). */
export function currentUserAsParticipant(user: { fullName: string; department?: { name: string } } | undefined): ParticipantFormValue {
  return {
    salutation: "",
    fullName: user?.fullName ?? "",
    position: user?.department?.name ? `nhân viên ${user.department.name}` : "",
  };
}

/**
 * [DEV-134/FE-54] Người kiểm tra mặc định của biên bản (user chốt 2026-12-06): "Ông Đỗ Mạnh Cường - nhân viên phòng
 * KHTH - VTTBYT". Điền sẵn ở form "Lập biên bản" và "Điền hàng loạt"; vẫn sửa/xoá được trước khi lưu.
 * Muốn đổi người mặc định thì sửa duy nhất ở đây.
 */
export const DEFAULT_REPORT_INSPECTOR: ParticipantFormValue = {
  salutation: "Ông",
  fullName: "Đỗ Mạnh Cường",
  position: "nhân viên phòng KHTH - VTTBYT",
};

/**
 * [DEV-134/FE-54, đổi 2026-12-07] Địa điểm lập biên bản tự điền theo khoa/phòng của giấy đề xuất, GIỮ NGUYÊN chữ hoa:
 * "Phòng TCKT" → "Phòng TCKT" ("tại Phòng TCKT gồm:" — user chốt viết hoa). Thiếu tên khoa → "" (không bịa).
 * Backend có hàm cùng tên ở `services/documents/documentForm.template.ts`: đổi quy tắc thì đổi cả hai.
 */
export function reportLocationFromDepartment(dept: { name?: string | null; shortName?: string | null } | null | undefined): string {
  return (dept?.shortName ?? "").trim() || (dept?.name ?? "").trim();
}

/** Tên đơn vị đứng GIỮA câu ("đại diện phòng Điều dưỡng"): chữ Phòng/Khoa/Bộ phận ở đầu viết thường. */
function unitMidSentence(unit: string): string {
  return unit.replace(/^(Phòng|Khoa|Bộ phận)(?=\s|$)/, (word) => word.toLowerCase());
}

/** Khoa/phòng như frontend nhận từ API (chi tiết tài liệu populate thêm shortName + người đại diện — DEV-134/135). */
export interface ReportDepartmentInfo {
  name?: string | null;
  code?: string | null;
  shortName?: string | null;
  representativeSalutation?: string | null;
  representativeName?: string | null;
}

/** Mã khoa/phòng in đầu trang là KHTH-VTTBYT (khớp backend `DEPARTMENT_CODES_PRINTED_AS_KHTH`). */
const KHTH_CODES = ["PKHTH-VTTBYT", "CNTT"];

/**
 * [DEV-135/FE-55] Có 2 loại biên bản, phân theo KHOA của biên bản: của khoa/phòng (có dòng người đại diện + người sử dụng)
 * và của Phòng KHTH-VTTBYT (kể cả CNTT; không có 2 dòng đó). Khớp backend `isDepartmentReport`.
 */
export function isDepartmentReport(dept: ReportDepartmentInfo | null | undefined): boolean {
  const code = (dept?.code ?? "").replace(/\s+/g, "").toUpperCase();
  return !KHTH_CODES.includes(code);
}

/**
 * [DEV-135/FE-55] Người đại diện khoa/phòng ("Bà Mai Nhã Uyên - đại diện phòng Điều dưỡng"); null khi là biên bản KHTH
 * hoặc khoa chưa nhập người đại diện (không bịa tên). Khớp backend `reportRepresentativeFromDepartment`.
 */
export function reportRepresentativeFromDepartment(dept: ReportDepartmentInfo | null | undefined): ParticipantFormValue | null {
  if (!dept || !isDepartmentReport(dept)) return null;
  const fullName = (dept.representativeName ?? "").trim();
  if (!fullName) return null;
  const place = unitMidSentence(reportLocationFromDepartment(dept));
  return { salutation: (dept.representativeSalutation ?? "").trim(), fullName, position: place ? `đại diện ${place}` : "đại diện" };
}

/**
 * [DEV-127/FE-50] Giấy đề xuất nào lập được biên bản loại nào — khớp `DOCUMENT_RULES` ở backend
 * (`documentRules.ts`: CHECK_DAMAGE ← PROPOSE_REPAIR, CONFIRM_STATUS ← PROPOSE_INK). Giấy mua sắm/dự trù không có biên bản.
 */
export const REPORT_SUBTYPE_FOR_PROPOSAL: Partial<Record<DocumentSubType, DocumentSubType>> = {
  PROPOSE_REPAIR: "CHECK_DAMAGE",
  PROPOSE_INK: "CONFIRM_STATUS",
};

/** Tiêu đề mặc định của biên bản (cùng chữ với biên bản nhập từ Excel ở backend `excel.service.ts`). */
export const REPORT_DEFAULT_TITLE: Partial<Record<DocumentSubType, string>> = {
  CHECK_DAMAGE: "Biên bản kiểm tra tình trạng hư hỏng",
  CONFIRM_STATUS: "Biên bản xác nhận tình trạng thiết bị",
};

/**
 * Giá trị điền sẵn của form "Lập biên bản" (sửa được hết trước khi lưu): thiết bị lấy từ giấy đề xuất, người kiểm tra
 * mặc định là `DEFAULT_REPORT_INSPECTOR`, địa điểm theo khoa/phòng của giấy đề xuất (DEV-134). Kết quả kiểm tra và hướng
 * khắc phục để trống — đó là dữ liệu thật của từng lần kiểm tra, không bịa.
 */
export function reportDefaultsFromProposal(
  proposalMeta: DocumentMeta | undefined,
  proposalDepartment: ReportDepartmentInfo | null | undefined,
): MetaFormValues {
  // Biên bản của khoa/phòng (DEV-135): người đại diện khoa (nếu đã nhập) đứng trước người kiểm tra.
  const representative = reportRepresentativeFromDepartment(proposalDepartment);
  return {
    location: reportLocationFromDepartment(proposalDepartment),
    participants: [...(representative ? [representative] : []), { ...DEFAULT_REPORT_INSPECTOR }],
    // DEV-141: mẫu biên bản của khoa không có dòng "Họ và tên người sử dụng" → không điền sẵn.
    deviceUser: "",
    inspectedDevices: getProposalRows(proposalMeta)
      .map((r) => ({ name: r.name.trim() }))
      .filter((d) => d.name),
    inspectionResult: "",
    remedy: "",
    items: [],
  };
}

/** Dòng trống mặc định của bảng thiết bị. */
export const EMPTY_ITEM: MetaItemFormValue = { name: "", quantity: 1, unitPrice: 0, note: "" };

const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown, fallback: number): number => {
  const n = Number(v);
  return v == null || v === "" || !Number.isFinite(n) ? fallback : n;
};
const price = (v: number | undefined): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

const isMoney = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * [DEV-150/FE-76, F3-01] Tiền đã lưu là số chuẩn (DEV-138): sửa giấy mà không đổi tên/số lượng/đơn giá của một hạng mục thì giữ
 * nguyên `totalPrice` đã lưu, KHÔNG tính lại `SL × đơn giá` (giấy lập từ bảng kê có thể lưu thành tiền khác tích số, vd
 * 3 × 66.667 = 200.000). Hạng mục mới hoặc có đổi số lượng/đơn giá thì tính lại như cũ.
 */
function keepStoredTotals(
  previousMeta: DocumentMeta | undefined,
  nameKey: "deviceName" | "description",
  rows: { name: string; quantity: number; unitPrice: number }[],
): { totals: number[]; allKept: boolean } {
  const previous = Array.isArray((previousMeta as { items?: unknown } | undefined)?.items)
    ? ((previousMeta as { items: Record<string, unknown>[] }).items ?? [])
    : [];
  const used = new Set<number>();
  let allKept = true;
  const totals = rows.map((row) => {
    const at = previous.findIndex(
      (p, i) =>
        !used.has(i) &&
        p?.[nameKey] === row.name &&
        Number(p?.quantity) === row.quantity &&
        price(p?.unitPrice as number | undefined) === row.unitPrice &&
        isMoney(p?.totalPrice),
    );
    if (at < 0) {
      allKept = false;
      return row.quantity * row.unitPrice;
    }
    used.add(at);
    return previous[at].totalPrice as number;
  });
  return { totals, allKept: allKept && rows.length === previous.length };
}

/** Tổng tiền giấy: giữ `totalAmount` đã lưu khi mọi hạng mục giữ nguyên, ngược lại cộng các dòng. */
function resolveTotalAmount(previousMeta: DocumentMeta | undefined, totals: number[], allKept: boolean): number {
  const stored = (previousMeta as { totalAmount?: unknown } | undefined)?.totalAmount;
  return allKept && isMoney(stored) ? stored : totals.reduce((sum, t) => sum + t, 0);
}

/** Một dòng bảng thiết bị của giấy đề xuất, đọc từ mọi dạng `meta` đã có. */
export interface ProposalRowView {
  name: string;
  quantity: number;
  note: string;
  unitPrice: number;
  totalPrice: number;
}

/** Đổi `meta` giấy đề xuất (dạng `items`, `{issue}` cũ, `{printerModel}` cũ) thành dòng bảng. */
export function getProposalRows(meta: DocumentMeta | undefined): ProposalRowView[] {
  const m = (meta ?? {}) as Record<string, unknown>;
  if (Array.isArray(m.items) && m.items.length > 0) {
    return (m.items as Record<string, unknown>[]).map((it) => {
      const quantity = num(it.quantity, 1);
      const unitPrice = num(it.unitPrice, 0);
      return {
        name: str(it.deviceName ?? it.description),
        quantity,
        note: str(it.note),
        unitPrice,
        totalPrice: num(it.totalPrice, quantity * unitPrice),
      };
    });
  }
  if (str(m.printerModel).trim()) {
    const quantity = num(m.quantity, 1);
    const unitPrice = num(m.unitPrice, 0);
    return [{ name: str(m.printerModel), quantity, note: "", unitPrice, totalPrice: quantity * unitPrice }];
  }
  if (str(m.issue).trim()) {
    // Tên thiết bị của bản ghi cũ không có trong `meta` (nằm ở tài sản liên quan) — người sửa phải điền.
    return [{ name: "", quantity: 1, note: str(m.issue), unitPrice: 0, totalPrice: 0 }];
  }
  return [];
}

/** Chuyển `Document.meta` (đọc từ backend) thành default values cho form Edit. */
export function metaToFormValues(subType: DocumentSubType, meta: DocumentMeta | undefined): MetaFormValues {
  const shape = getMetaShape(subType);
  const m = (meta ?? {}) as Record<string, unknown>;

  if (shape === "proposal") {
    const rows = getProposalRows(meta);
    return {
      reportingUnit: str(m.reportingUnit),
      items:
        rows.length > 0
          ? rows.map((r) => ({ name: r.name, quantity: r.quantity, unitPrice: r.unitPrice, note: r.note }))
          : [{ ...EMPTY_ITEM }],
    };
  }

  if (shape === "report") {
    const rawItems = Array.isArray(m.items) ? (m.items as Record<string, unknown>[]) : [];
    const participants = Array.isArray(m.participants) ? (m.participants as Record<string, unknown>[]) : [];
    const devices = Array.isArray(m.inspectedDevices) ? (m.inspectedDevices as unknown[]) : [];
    return {
      location: str(m.location),
      participants: participants.map((p) => ({
        salutation: str(p.salutation),
        fullName: str(p.fullName),
        position: str(p.position),
      })),
      inspectedDevices: devices.map((d) => ({ name: str(d) })),
      inspectionResult: str(m.inspectionResult),
      remedy: str(m.remedy),
      deviceUser: str(m.deviceUser),
      items: rawItems.map((it) => ({
        name: str(it.description ?? it.deviceName),
        quantity: num(it.quantity, 1),
        unitPrice: num(it.unitPrice, 0),
        note: "",
      })),
    };
  }

  // "raw" (MANUAL) — hiển thị nguyên `meta` dạng JSON để không mất dữ liệu đã có.
  return { rawMetaJson: JSON.stringify(meta ?? {}, null, 2) };
}

/** Các khoá form quản lý; khoá khác trong `meta` cũ (VD `repairResult` của biên bản) được giữ nguyên khi sửa. */
const MANAGED_KEYS: Record<Exclude<MetaShape, "raw">, string[]> = {
  // `issue`, `printerModel`, `quantity`, `unitPrice` (cấp ngoài) là dạng cũ — đã chuyển vào `items`.
  proposal: ["reportingUnit", "items", "totalAmount", "issue", "printerModel", "quantity", "unitPrice"],
  report: ["location", "participants", "inspectedDevices", "deviceUser", "inspectionResult", "remedy", "items", "totalAmount"],
};

function withoutKeys(meta: DocumentMeta | undefined, keys: string[]): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...((meta ?? {}) as Record<string, unknown>) };
  for (const k of keys) delete rest[k];
  return rest;
}

/** Bỏ khoá có giá trị rỗng để `meta` gọn (không lưu chuỗi rỗng/mảng rỗng). */
function compact(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => !(v === undefined || v === "" || (Array.isArray(v) && v.length === 0))),
  );
}

/**
 * Chuyển giá trị form thành `meta` gửi lên backend. Backend thay CẢ `meta` khi
 * cập nhật, nên truyền `previousMeta` (form Sửa) để giữ các khoá form không quản lý.
 */
export function formValuesToMeta(
  subType: DocumentSubType,
  values: MetaFormValues,
  previousMeta?: DocumentMeta,
): Record<string, unknown> {
  const shape = getMetaShape(subType);

  if (shape === "proposal") {
    const rows = (values.items ?? []).map((it) => ({ name: it.name.trim(), quantity: it.quantity, unitPrice: price(it.unitPrice) }));
    const kept = keepStoredTotals(previousMeta, "deviceName", rows);
    const items = (values.items ?? []).map((it, i) => {
      const note = it.note?.trim();
      return {
        deviceName: rows[i].name,
        quantity: it.quantity,
        unitPrice: rows[i].unitPrice,
        totalPrice: kept.totals[i],
        ...(note ? { note } : {}),
      };
    });
    return {
      ...withoutKeys(previousMeta, MANAGED_KEYS.proposal),
      ...compact({ reportingUnit: values.reportingUnit?.trim() }),
      items,
      totalAmount: resolveTotalAmount(previousMeta, kept.totals, kept.allKept),
    };
  }

  if (shape === "report") {
    const rows = (values.items ?? []).map((it) => ({ name: it.name.trim(), quantity: it.quantity, unitPrice: price(it.unitPrice) }));
    const kept = keepStoredTotals(previousMeta, "description", rows);
    const items = rows.map((r, i) => ({ description: r.name, quantity: r.quantity, unitPrice: r.unitPrice, totalPrice: kept.totals[i] }));
    const participants = (values.participants ?? [])
      .map((p) => compact({ salutation: p.salutation?.trim(), fullName: p.fullName?.trim(), position: p.position?.trim() }))
      .filter((p) => p.fullName);
    const inspectedDevices = (values.inspectedDevices ?? []).map((d) => d.name?.trim() ?? "").filter(Boolean);
    return {
      ...withoutKeys(previousMeta, MANAGED_KEYS.report),
      ...compact({
        location: values.location?.trim(),
        participants,
        inspectedDevices,
        deviceUser: values.deviceUser?.trim(),
        remedy: values.remedy?.trim(),
      }),
      inspectionResult: values.inspectionResult?.trim() ?? "",
      items,
      totalAmount: resolveTotalAmount(previousMeta, kept.totals, kept.allKept),
    };
  }

  try {
    return values.rawMetaJson ? JSON.parse(values.rawMetaJson) : {};
  } catch {
    return { raw: values.rawMetaJson };
  }
}
