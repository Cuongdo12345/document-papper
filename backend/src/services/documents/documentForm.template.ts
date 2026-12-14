// services/documents/documentForm.template.ts
//
// [DEV-125/126] Dựng bản giấy theo đúng mẫu giấy thật của bệnh viện (khuôn A:
// giấy đề xuất; khuôn B: biên bản). Hàm thuần, không đọc DB, không gọi pdfmake.
// Có 2 tầng, để PDF và trang web dùng CHUNG một nguồn câu chữ:
//   1. `buildPaperModel` → `PaperModel`: dữ liệu trung tính (đầu trang, tiêu đề,
//      các khối nội dung, khối ký). API `GET /documents/:id/paper` trả nguyên
//      mô hình này, frontend chỉ việc vẽ.
//   2. `buildFormContent`: đổi `PaperModel` thành nội dung pdfmake cho PDF.
// Câu chữ cố định nằm ở `shared/constants/documentForms.ts`.
//
// Dữ liệu `meta` có nhiều dạng do lịch sử (kiểm tra trên DB dev 2026-12-02):
//   - Giấy đề xuất: `items[{deviceName, quantity, note, unitPrice?, totalPrice?}]`
//     (đa số), `{issue}` (PROPOSE_REPAIR cũ tạo từ web), `{printerModel, quantity}`
//     (PROPOSE_INK cũ). Cả 3 đều được đổi về dòng bảng bằng `getProposalRows`.
//   - Biên bản: `{inspectionResult, items[{description,...}], totalAmount}` (từ
//     Excel) và thêm từ DEV-125: `location`, `participants`, `inspectedDevices`,
//     `remedy`. Thiếu trường nào thì in dòng chấm để điền tay.
import {
  BLANK_FILL,
  KHTH_UNIT_HEADER,
  ORG_FORM_LOCATION,
  ORG_FORM_NAME,
  REPORT_UNIT_HEADER,
  DEPARTMENT_REPORT_SIGNERS,
  PROPOSAL_FORMS,
  PROPOSAL_RECIPIENTS,
  REPORT_COPIES_NOTE,
  REPORT_FORMS,
  isPrintedAsKhth,
  isProposalFormSubType,
  isReportFormSubType,
  proposalSigners,
  reportSignerSlots,
} from "../../shared/constants/documentForms";
import { DocumentSubType } from "../../models/documents/document.model";
import type { SignatureSlot } from "../../shared/constants/signatureSlots";
import type { PaperSignatureImage, PaperSignatureImages } from "../signatures/signatures.service";

export interface FormDepartment {
  name?: string;
  code?: string;
  shortName?: string;
  /** [DEV-135] Người đại diện khoa/phòng (Ông/Bà + họ tên), in thành dòng "- Bà X - đại diện phòng Y" trên biên bản. */
  representativeSalutation?: string;
  representativeName?: string;
}

export interface FormDocumentInput {
  subType: string;
  createdAt?: Date | string | null;
  meta?: Record<string, any> | null;
  department?: FormDepartment | null;
  /** Tên tài sản liên quan: dùng làm tên thiết bị cho giấy sửa chữa dạng cũ `{issue}`. */
  relatedAssetName?: string | null;
  /** `meta` của giấy đề xuất mà biên bản tham chiếu: lấy tên thiết bị khi biên bản chưa ghi. */
  referencedProposalMeta?: Record<string, any> | null;
  /** [DEV-145] Ảnh chữ ký đã gắn vào giấy đề xuất (`meta.signatures`), do nơi gọi nạp từ DB — hàm này vẫn thuần. */
  signatureImages?: PaperSignatureImages | null;
}

export interface ProposalRow {
  name: string;
  quantity: number | null;
  note: string;
}

export interface FormParticipant {
  salutation?: string;
  fullName?: string;
  position?: string;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

function toQuantity(v: unknown): number | null {
  const n = Number(v);
  return v == null || v === "" || !Number.isFinite(n) ? null : n;
}

/** Đổi `meta` giấy đề xuất (mọi dạng đã gặp) thành các dòng bảng. */
export function getProposalRows(meta: Record<string, any> | null | undefined, relatedAssetName?: string | null): ProposalRow[] {
  const m = meta ?? {};
  if (Array.isArray(m.items) && m.items.length > 0) {
    return m.items.map((it: Record<string, any>) => ({
      name: text(it?.deviceName ?? it?.description),
      quantity: toQuantity(it?.quantity),
      note: text(it?.note),
    }));
  }
  if (text(m.printerModel)) {
    return [{ name: text(m.printerModel), quantity: toQuantity(m.quantity), note: "" }];
  }
  if (text(m.issue)) {
    return [{ name: text(relatedAssetName), quantity: 1, note: text(m.issue) }];
  }
  return [];
}

/** Tên thiết bị của biên bản: ưu tiên `inspectedDevices`, không có thì lấy từ giấy đề xuất được tham chiếu. */
export function getInspectedDevices(
  meta: Record<string, any> | null | undefined,
  referencedProposalMeta?: Record<string, any> | null,
): string[] {
  const own = Array.isArray(meta?.inspectedDevices) ? meta!.inspectedDevices.map(text).filter(Boolean) : [];
  if (own.length > 0) return own;
  return getProposalRows(referencedProposalMeta).map((r) => r.name).filter(Boolean);
}

export function getParticipants(meta: Record<string, any> | null | undefined): FormParticipant[] {
  if (!Array.isArray(meta?.participants)) return [];
  return meta!.participants.filter((p: FormParticipant) => text(p?.fullName));
}

/** Ngày/tháng/năm theo giờ Việt Nam (server có thể chạy UTC). */
export function formatVnDateParts(d: Date | string | null | undefined): { day: string; month: string; year: string } | null {
  if (!d) return null;
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: get("day"), month: get("month"), year: get("year") };
}

/** Tên đơn vị dùng trên giấy: tên viết tắt nếu có, không thì tên đầy đủ. */
export function unitDisplayName(dept: FormDepartment | null | undefined): string {
  return text(dept?.shortName) || text(dept?.name) || BLANK_FILL;
}

/**
 * [DEV-134, đổi 2026-12-07] Địa điểm lập biên bản tự điền theo khoa/phòng của giấy đề xuất, GIỮ NGUYÊN chữ hoa:
 * "Phòng TCKT" → "Phòng TCKT" ("tại Phòng TCKT gồm:" — user chốt viết hoa). Không có tên khoa → "" (không bịa).
 * Frontend có hàm cùng tên ở `features/documents/utils/documentMeta.ts`: đổi quy tắc thì đổi cả hai.
 */
export function reportLocationFromDepartment(dept: FormDepartment | null | undefined): string {
  return text(dept?.shortName) || text(dept?.name);
}

/** Tên đơn vị đứng GIỮA câu ("đại diện phòng Điều dưỡng"): chữ Phòng/Khoa/Bộ phận ở đầu viết thường. */
function unitMidSentence(unit: string): string {
  return unit.replace(/^(Phòng|Khoa|Bộ phận)(?=\s|$)/, (word) => word.toLowerCase());
}

/**
 * [DEV-135] Có 2 loại biên bản, phân theo KHOA của biên bản (đã chốt với user 2026-12-06):
 *  - biên bản của khoa/phòng: có dòng người đại diện khoa/phòng + dòng "Họ và tên người sử dụng";
 *  - biên bản của Phòng KHTH-VTTBYT (kể cả CNTT, cùng cách giấy đề xuất): chỉ có người KHTH, không có 2 dòng trên.
 * Không biết khoa (null) thì coi như biên bản của khoa/phòng.
 */
export function isDepartmentReport(dept: FormDepartment | null | undefined): boolean {
  return !isPrintedAsKhth(dept?.code);
}

/** [DEV-141] Chức danh có dạng "đại diện …" = dòng người đại diện khoa/phòng. */
const isRepresentativePosition = (position: string): boolean => /^đại diện(\s|$)/i.test(position.trim());

/** [DEV-135] Dòng người đại diện mặc định của khoa/phòng; null khi là biên bản KHTH hoặc khoa chưa nhập người đại diện. */
export function reportRepresentativeFromDepartment(
  dept: FormDepartment | null | undefined,
): { salutation: string; fullName: string; position: string } | null {
  if (!dept || !isDepartmentReport(dept)) return null;
  const fullName = text(dept.representativeName);
  if (!fullName) return null;
  const place = unitMidSentence(reportLocationFromDepartment(dept));
  return { salutation: text(dept.representativeSalutation), fullName, position: place ? `đại diện ${place}` : "đại diện" };
}

/* ===============================
   TẦNG 1 — MÔ HÌNH BẢN GIẤY (dùng chung PDF và web)
=============================== */

/**
 * DEV-128 — chú thích "ô điền" của một dòng: web dùng để cho gõ thẳng lên bản giấy mà KHÔNG phải giữ câu chữ của mẫu.
 * `text` của dòng vẫn là câu in đầy đủ (PDF chỉ đọc `text`); `prefix` + giá trị + `suffix` là cách tách câu đó quanh ô điền.
 * `value` là giá trị đang in ("" khi còn dòng chấm). `index` là thứ tự dòng trong danh sách (người, thiết bị).
 */
export type PaperEdit =
  | { field: "location"; prefix: string; suffix: string; value: string }
  | { field: "participant"; index: number; prefix: string; suffix: string; value: { salutation: string; fullName: string; position: string } }
  | { field: "device"; index: number; prefix: string; value: string }
  | { field: "inspectionResult"; prefix: string; value: string }
  | { field: "remedy"; prefix: string; value: string }
  | { field: "deviceUser"; prefix: string; value: string }
  | { field: "reportingUnit"; prefix: string; suffix: string; value: string };

/** Một khối nội dung giữa tiêu đề và khối ký. */
export type PaperBlock =
  /** Dòng/đoạn văn. `indent`: 0 sát lề, 1 thụt đoạn, 2 thụt mục con, 3 thụt sâu (nơi nhận). `edit`: nếu dòng có ô điền. */
  | { type: "line"; text: string; indent: 0 | 1 | 2 | 3; spaceBefore?: boolean; edit?: PaperEdit }
  | { type: "table"; headers: string[]; rows: string[][]; /** Bảng thiết bị gõ trực tiếp được (cột 2-4 của từng dòng). */ editable?: boolean };

export interface PaperModel {
  kind: "proposal" | "report";
  /** Góc trên trái: tên bệnh viện + đơn vị (in đậm, gạch chân). */
  headerLeft: { org: string; unit: string };
  /** Góc trên phải: quốc hiệu, tiêu ngữ và (giấy đề xuất) nơi/ngày lập. */
  headerRight: { national: string; motto: string; placeDate?: string };
  title: string;
  subtitle?: string;
  /** [DEV-141] Gạch ngắn dưới tiêu đề phụ (biên bản): vị trí từ–đến theo TỈ LỆ bề ngang chữ (0–1). Web và PDF cùng dùng. */
  subtitleRule?: { from: number; to: number };
  blocks: PaperBlock[];
  /** Nhãn khối ký từ trái sang phải; chuỗi rỗng = ô trống để căn ô kế tiếp sang phải. */
  signers: string[];
  /** Giấy đề xuất ký chữ đậm, biên bản chữ thường (đúng mẫu giấy). */
  signersBold: boolean;
  /**
   * [DEV-145] Song song với `signers`: ô ký nào chọn được chữ ký trong thư viện (`null` = không có, VD ô trống của biên bản).
   * Giấy đề xuất (khth/head/preparer) và biên bản (preparer = "Người sử dụng", khth = "Người kiểm tra", DEV-146) đều có.
   */
  signerSlots?: (SignatureSlot | null)[];
  /** [DEV-145] Song song với `signers`: ảnh chữ ký đã gắn ở ô đó (`null` = chưa gắn, in chỗ trống để ký tay). */
  signatures?: (PaperSignatureImage | null)[];
}

const NATIONAL_TITLE = "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM";
const NATIONAL_MOTTO = "Độc lập - Tự do - Hạnh phúc";

/** [DEV-145] Ô ký của giấy đề xuất, cùng thứ tự với `proposalSigners()`: 3 ô của khoa/phòng, 2 ô khi đầu trang là KHTH-VTTBYT. */
const PROPOSAL_SLOTS: SignatureSlot[] = ["khth", "head", "preparer"];
const PROPOSAL_SLOTS_KHTH: SignatureSlot[] = ["khth", "preparer"];

/** Ký tự đánh dấu chỗ đơn vị trong câu dẫn (không bao giờ xuất hiện trên giấy). */
const UNIT_MARK = "\u0001";

function buildProposalModel(input: FormDocumentInput, subType: keyof typeof PROPOSAL_FORMS): PaperModel {
  const spec = PROPOSAL_FORMS[subType];
  const meta = input.meta ?? {};
  const asKhth = isPrintedAsKhth(input.department?.code);
  const unitHeader = asKhth ? KHTH_UNIT_HEADER : unitDisplayName(input.department).toUpperCase();
  const reportingUnit = text(meta.reportingUnit) || unitDisplayName(input.department);
  // Tách câu dẫn quanh tên đơn vị (ô điền) bằng ký tự đánh dấu, không lặp lại câu chữ của mẫu.
  const [leadPrefix, leadSuffix] = spec.leadSentence(UNIT_MARK).split(UNIT_MARK);
  const date = formatVnDateParts(input.createdAt);
  const placeDate = date
    ? `${ORG_FORM_LOCATION}, ngày ${date.day} tháng ${date.month} năm ${date.year}`
    : `${ORG_FORM_LOCATION}, ngày …… tháng …… năm ……`;

  const rows = getProposalRows(meta, input.relatedAssetName);
  const tableRows = (rows.length > 0 ? rows : [{ name: "", quantity: null, note: "" }]).map((r, i) => [
    String(i + 1),
    r.name,
    r.quantity == null ? "" : String(r.quantity),
    r.note,
  ]);

  return {
    kind: "proposal",
    headerLeft: { org: ORG_FORM_NAME, unit: unitHeader },
    headerRight: { national: NATIONAL_TITLE, motto: NATIONAL_MOTTO, placeDate },
    title: spec.title,
    blocks: [
      { type: "line", text: "Kính gửi:", indent: 1 },
      ...PROPOSAL_RECIPIENTS.map((r): PaperBlock => ({ type: "line", text: `- ${r}`, indent: 3 })),
      {
        type: "line",
        text: spec.leadSentence(reportingUnit),
        indent: 1,
        spaceBefore: true,
        edit: { field: "reportingUnit", prefix: leadPrefix, suffix: leadSuffix ?? "", value: reportingUnit },
      },
      { type: "table", headers: ["STT", "Tên thiết bị", "Số lượng", spec.fourthColumn], rows: tableRows, editable: true },
    ],
    signers: proposalSigners(asKhth),
    signersBold: true,
    signerSlots: asKhth ? PROPOSAL_SLOTS_KHTH : PROPOSAL_SLOTS,
    signatures: (asKhth ? PROPOSAL_SLOTS_KHTH : PROPOSAL_SLOTS).map((slot) => input.signatureImages?.[slot] ?? null),
  };
}

function buildReportModel(input: FormDocumentInput, subType: keyof typeof REPORT_FORMS): PaperModel {
  // [DEV-141] Biên bản của khoa/phòng chỉ có MỘT mẫu chữ: "Kiểm tra tình trạng hư hỏng của trang thiết bị" + "gồm:" (mẫu các khoa
  // gửi 2026-12-07), kể cả khi biên bản là loại "xác nhận tình trạng". Chỉ biên bản của Phòng KHTH-VTTBYT giữ mẫu theo từng loại.
  const spec = REPORT_FORMS[isDepartmentReport(input.department) ? DocumentSubType.CHECK_DAMAGE : subType];
  const meta = input.meta ?? {};
  const date = formatVnDateParts(input.createdAt);
  const dateText = date ? `ngày ${date.day} tháng ${date.month} năm ${date.year}` : "ngày …… tháng …… năm ……";
  const location = text(meta.location) || BLANK_FILL;

  const participantValues = getParticipants(meta).map((p) => ({ salutation: text(p.salutation), fullName: text(p.fullName), position: text(p.position) }));
  // [DEV-141] Biên bản của khoa/phòng LUÔN có dòng "- Ông/Bà … - đại diện khoa …" (đúng mẫu): chưa có người đại diện (khoa chưa
  // nhập tên) thì in dòng chấm + chức danh để gõ/viết tay, không bỏ dòng.
  const noParticipants = participantValues.length === 0;
  if (isDepartmentReport(input.department) && !participantValues.some((p) => isRepresentativePosition(p.position))) {
    const place = unitMidSentence(reportLocationFromDepartment(input.department));
    participantValues.unshift({ salutation: "", fullName: "", position: place ? `đại diện ${place}` : "đại diện" });
  }
  // Chưa có ai: 2 dòng chấm (đại diện + người kiểm tra với biên bản khoa; 2 người với biên bản KHTH).
  if (noParticipants) while (participantValues.length < 2) participantValues.push({ salutation: "", fullName: "", position: "" });
  const participantLines = participantValues.map((p) => {
    const who = [p.salutation, p.fullName].filter(Boolean).join(" ") || BLANK_FILL;
    return p.position ? `- ${who} - ${p.position}` : `- ${who}`;
  });
  participantLines[participantLines.length - 1] += ` ${spec.inspectionPhrase}`;
  const inspectionSuffix = ` ${spec.inspectionPhrase}`;

  const devices = getInspectedDevices(meta, input.referencedProposalMeta);
  const deviceLines = devices.length > 0 ? devices : [BLANK_FILL];
  const deviceValues = devices.length > 0 ? devices : [""];
  const locationText = text(meta.location);
  const dateLead = `Hôm nay, ${dateText}, tại `;
  const reportSigners = isDepartmentReport(input.department) ? DEPARTMENT_REPORT_SIGNERS : spec.signers;

  return {
    kind: "report",
    headerLeft: { org: ORG_FORM_NAME, unit: REPORT_UNIT_HEADER },
    headerRight: { national: NATIONAL_TITLE, motto: NATIONAL_MOTTO },
    title: "BIÊN BẢN",
    subtitle: spec.subtitle,
    subtitleRule: subtitleRuleFor(spec.subtitle),
    blocks: [
      {
        type: "line",
        text: `Hôm nay, ${dateText}, tại ${location} ${spec.attendeesLead}`,
        indent: 1,
        edit: { field: "location", prefix: dateLead, suffix: ` ${spec.attendeesLead}`, value: locationText },
      },
      ...participantLines.map(
        (line, i): PaperBlock => ({
          type: "line",
          text: line,
          indent: 2,
          edit: {
            field: "participant",
            index: i,
            prefix: "- ",
            suffix: i === participantLines.length - 1 ? inspectionSuffix : "",
            value: participantValues[i],
          },
        }),
      ),
      { type: "line", text: "Tên thiết bị:", indent: 1, spaceBefore: true },
      ...deviceLines.map(
        (d, i): PaperBlock => ({
          type: "line",
          text: `- ${d}`,
          indent: 2,
          edit: { field: "device", index: i, prefix: "- ", value: deviceValues[i] },
        }),
      ),
      // [DEV-141] Mẫu biên bản của khoa/phòng không có dòng "Họ và tên người sử dụng" (người dùng gửi mẫu Khoa Nội TM-LH
      // 2026-12-07): chỉ in khi biên bản ĐÃ có `deviceUser` (dữ liệu cũ), mặc định không in.
      ...(isDepartmentReport(input.department) && text(meta.deviceUser)
        ? [
            {
              type: "line",
              text: `Họ và tên người sử dụng: ${text(meta.deviceUser)}`,
              indent: 1,
              spaceBefore: true,
              edit: { field: "deviceUser", prefix: "Họ và tên người sử dụng: ", value: text(meta.deviceUser) },
            } as PaperBlock,
          ]
        : []),
      {
        type: "line",
        text: `Kết quả kiểm tra: ${text(meta.inspectionResult) || BLANK_FILL}`,
        indent: 1,
        spaceBefore: true,
        edit: { field: "inspectionResult", prefix: "Kết quả kiểm tra: ", value: text(meta.inspectionResult) },
      },
      {
        type: "line",
        text: `Hướng khắc phục: ${text(meta.remedy) || BLANK_FILL}`,
        indent: 1,
        edit: { field: "remedy", prefix: "Hướng khắc phục: ", value: text(meta.remedy) },
      },
      { type: "line", text: REPORT_COPIES_NOTE, indent: 1 },
    ],
    signers: reportSigners,
    signersBold: false,
    // [DEV-146] "Người sử dụng" = chữ ký người lập của khoa, "Người kiểm tra" = chữ ký Phòng KHTH-VTTBYT.
    signerSlots: reportSignerSlots(reportSigners),
    signatures: reportSignerSlots(reportSigners).map((slot) => (slot ? (input.signatureImages?.[slot] ?? null) : null)),
  };
}

/** Mô hình bản giấy; `null` khi loại tài liệu không có mẫu giấy (MANUAL). */
export function buildPaperModel(input: FormDocumentInput): PaperModel | null {
  if (isProposalFormSubType(input.subType)) return buildProposalModel(input, input.subType);
  if (isReportFormSubType(input.subType)) return buildReportModel(input, input.subType);
  return null;
}

/* ===============================
   TẦNG 2 — ĐỔI MÔ HÌNH SANG NỘI DUNG PDFMAKE
=============================== */

const PDF_INDENT: Record<0 | 1 | 2 | 3, number> = { 0: 0, 1: 24, 2: 40, 3: 170 };

function pdfHeader(model: PaperModel): any {
  const { headerLeft, headerRight } = model;
  return {
    columns: [
      {
        width: "37%",
        stack: [
          { text: headerLeft.org, alignment: "center" },
          { text: headerLeft.unit, alignment: "center", bold: true, decoration: "underline" },
        ],
      },
      {
        width: "63%",
        stack: [
          { text: headerRight.national, alignment: "center", bold: true },
          { text: headerRight.motto, alignment: "center", bold: true, decoration: "underline" },
          ...(headerRight.placeDate
            ? [{ text: headerRight.placeDate, alignment: "center", italics: true, margin: [0, 6, 0, 0] }]
            : []),
        ],
      },
    ],
    fontSize: 13, // quốc hiệu/tiêu ngữ in cỡ 13 để "CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM" vừa 1 dòng khi thân giấy cỡ 14
    margin: [0, 0, 0, 24],
  };
}

function pdfBlock(block: PaperBlock): any {
  if (block.type === "table") {
    return {
      table: {
        headerRows: 1,
        widths: [30, "*", 60, 110],
        body: [
          block.headers.map((h) => ({ text: h, alignment: "center" })),
          ...block.rows.map((row) => row.map((cell, i) => ({ text: cell, alignment: i === 0 || i === 2 ? "center" : "left" }))),
        ],
      },
    };
  }
  const pad = PDF_INDENT[block.indent];
  const margin = [block.indent === 3 ? pad : 0, block.spaceBefore ? 8 : 2, 0, 2];
  return block.indent === 3 || block.indent === 0
    ? { text: block.text, margin }
    : { text: block.text, leadingIndent: pad, margin };
}

/**
 * [DEV-141] Tiêu đề phụ của biên bản có một gạch ngắn bên dưới, lệch phải một chút so với tâm chữ, không phải gạch cả dòng.
 * Hình học đo trên mẫu gốc của user (Word, tiêu đề "Kiểm tra tình trạng hư hỏng của trang thiết bị"): gạch rộng ~23% chữ,
 * tâm lệch phải ~3,5% bề ngang chữ (nằm dưới cụm "hư hỏng của", từ 42% đến 65%). Gạch là vật có kích thước cố định nên các tiêu
 * đề ngắn hơn ("Xác nhận tình trạng của thiết bị") giữ NGUYÊN kích thước tuyệt đối đó, quanh tâm chữ.
 */
const SUBTITLE_RULE_WIDTH_PT = 63.7;
const SUBTITLE_RULE_CENTER_SHIFT_PT = 9.7;
/** Bề ngang chữ in đậm Tinos 14pt (pt), đo bằng fontkit trên `Tinos-Bold.ttf` — có test đối chiếu (`documentFormPdfRender.test.ts`). */
export const SUBTITLE_WIDTH_PT: Record<string, number> = {
  "Kiểm tra tình trạng hư hỏng của trang thiết bị": 277.13,
  "Xác nhận tình trạng của thiết bị": 191.36,
};
const subtitleWidthPt = (subtitle: string): number => SUBTITLE_WIDTH_PT[subtitle] ?? subtitle.length * 6;

function subtitleRuleFor(subtitle: string): { from: number; to: number } {
  const w = subtitleWidthPt(subtitle);
  const center = w / 2 + SUBTITLE_RULE_CENTER_SHIFT_PT;
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return { from: round(Math.max(0, center - SUBTITLE_RULE_WIDTH_PT / 2) / w), to: round(Math.min(w, center + SUBTITLE_RULE_WIDTH_PT / 2) / w) };
}

function pdfSubtitle(subtitle: string, rule: { from: number; to: number } | undefined): any {
  if (!rule) return { text: subtitle, alignment: "center", bold: true, margin: [0, 2, 0, 18] };
  // Cột `auto` rộng đúng bằng chữ (cùng số đo `subtitleWidthPt`) nên gạch rơi đúng dưới cụm chữ như mẫu.
  const w = subtitleWidthPt(subtitle);
  return {
    columns: [
      { width: "*", text: "" },
      {
        width: "auto",
        stack: [
          { text: subtitle, bold: true },
          { canvas: [{ type: "line", x1: w * rule.from, y1: 1, x2: w * rule.to, y2: 1, lineWidth: 0.8 }] },
        ],
      },
      { width: "*", text: "" },
    ],
    margin: [0, 2, 0, 18],
  };
}

/** Nội dung trang 1 theo mẫu giấy cho PDF; `null` khi loại tài liệu không có mẫu giấy (MANUAL). */
export function buildFormContent(input: FormDocumentInput): any[] | null {
  const model = buildPaperModel(input);
  if (!model) return null;
  const isProposal = model.kind === "proposal";
  return [
    pdfHeader(model),
    { text: model.title, alignment: "center", bold: true, fontSize: 14, margin: [0, 0, 0, model.subtitle ? 0 : 18] },
    ...(model.subtitle ? [pdfSubtitle(model.subtitle, model.subtitleRule)] : []),
    ...model.blocks.map((b, i) => {
      const node = pdfBlock(b);
      // "Kính gửi:" thụt vào 70pt như mẫu giấy gốc (các dòng nơi nhận đã thụt 170pt).
      if (isProposal && i === 0 && b.type === "line") return { text: b.text, margin: [70, 0, 0, 2] };
      return node;
    }),
    {
      columns: model.signers.map((s, i) => {
        const label = { text: s, alignment: "center", bold: model.signersBold };
        const signature = model.signatures?.[i];
        // [DEV-145] Ảnh chữ ký (gồm cả tên in dưới nét ký) đặt ngay dưới nhãn ô ký; chưa gắn thì ô vẫn để trống như cũ.
        return signature
          ? { width: "*", stack: [label, { image: signature.dataUri, fit: [150, 90], alignment: "center", margin: [0, 4, 0, 0] }] }
          : { width: "*", ...label };
      }),
      margin: [0, 36, 0, 0],
    },
  ];
}
