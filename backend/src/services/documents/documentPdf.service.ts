// services/documents/documentPdf.service.ts
//
// Roadmap B5 (2026-09-18) — Xuất báo cáo PDF chính thức cho Document, kèm
// bảng phê duyệt (lấy từ WorkflowInstance.steps) và "ký nội bộ" xác thực
// tính toàn vẹn dữ liệu tại thời điểm xuất (xem
// `shared/utils/pdfSignature.util.ts` cho giới hạn pháp lý — KHÔNG PHẢI chữ
// ký số CA). Phạm vi: TẤT CẢ category/subType (user đã xác nhận qua
// AskUserQuestion, không chỉ 3 subType PROPOSAL như Excel export) — `meta`
// không có schema cố định với REPORT/MANUAL nên dùng fallback bảng
// key-value thô cho các subType không có shape biết trước.
//
// [DEV-125, 2026-12-02] 5 loại có mẫu giấy thật (3 giấy đề xuất, 2 biên bản):
// trang 1 in đúng mẫu giấy (`documentForm.template.ts`), trang 2 là phụ lục
// gồm mã giấy, chi phí, bảng phê duyệt và mã xác thực QR như trước. MANUAL
// (không có mẫu giấy) giữ bố cục cũ.
import path from "path";
import pdfMake from "pdfmake";
import QRCode from "qrcode";
import mongoose from "mongoose";
import { Document } from "../../models/documents/document.model";
import { isReportFormSubType } from "../../shared/constants/documentForms";
import { buildFormContent } from "./documentForm.template";
import { loadDocumentForPaper, loadReportsForProposal, toFormInput } from "./documentPaper.service";
import { loadPaperSignatureImages } from "../signatures/signatures.service";
import WorkflowInstance from "../../models/documents/workflowInstance.model";
import DocumentPdfExport from "../../models/documents/documentPdfExport.model";
import ApiError from "../../shared/errors/ApiError";
import { hashPayload, signPayload, verifySignature } from "../../shared/utils/pdfSignature.util";

/* ===============================
   PDFMAKE SETUP (1 lần/tiến trình)
=============================== */
const ROBOTO_DIR = path.join(path.dirname(require.resolve("pdfmake/package.json")), "fonts", "Roboto");
const TINOS_DIR = path.join(__dirname, "..", "..", "assets", "fonts", "Tinos");
pdfMake.addFonts({
  Roboto: {
    normal: path.join(ROBOTO_DIR, "Roboto-Regular.ttf"),
    bold: path.join(ROBOTO_DIR, "Roboto-Medium.ttf"),
    italics: path.join(ROBOTO_DIR, "Roboto-Italic.ttf"),
    bolditalics: path.join(ROBOTO_DIR, "Roboto-MediumItalic.ttf"),
  },
  // [2026-12-04] Tinos (OFL 1.1, cùng kích thước chữ với Times New Roman, đủ dấu tiếng Việt, có đậm/nghiêng thật)
  // cho trang giấy theo mẫu bệnh viện. File nằm ở `src/assets/fonts/Tinos` — `copy-static-assets.js` tự copy sang dist.
  Tinos: {
    normal: path.join(TINOS_DIR, "Tinos-Regular.ttf"),
    bold: path.join(TINOS_DIR, "Tinos-Bold.ttf"),
    italics: path.join(TINOS_DIR, "Tinos-Italic.ttf"),
    bolditalics: path.join(TINOS_DIR, "Tinos-BoldItalic.ttf"),
  },
});
// Đã verify trực tiếp (smoke test PDF thật, không suy đoán): Roboto bundled
// theo pdfmake render ĐÚNG dấu tiếng Việt — không cần nhúng font riêng.
pdfMake.setUrlAccessPolicy(() => false); // Không cần tải resource ngoài — chặn hẳn, giảm bề mặt SSRF.
pdfMake.setLocalAccessPolicy((p: string) => p.startsWith(ROBOTO_DIR) || p.startsWith(TINOS_DIR)); // Chỉ cho đọc đúng font đã khai báo, không mở quyền đọc file cục bộ tuỳ ý.

const ORG_DISPLAY_NAME = process.env.ORG_DISPLAY_NAME || "ĐƠN VỊ Y TẾ";

/* ===============================
   HELPERS
=============================== */
function formatCurrencyVN(n: unknown): string {
  const num = Number(n ?? 0);
  return Number.isFinite(num) ? `${num.toLocaleString("vi-VN")} đ` : "—";
}

function formatDateVN(d: unknown): string {
  if (!d) return "—";
  const date = new Date(d as string);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("vi-VN");
}

const WORKFLOW_STATUS_LABEL: Record<string, string> = {
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Từ chối",
  cancelled: "Đã huỷ",
  completed: "Hoàn tất",
};

const STEP_STATUS_LABEL: Record<string, string> = {
  pending: "Chờ duyệt",
  approved: "Đã duyệt",
  rejected: "Từ chối",
  cancelled: "Đã huỷ",
};

/** Bảng chi phí (đơn giá, thành tiền) — chỉ khác tên cột đầu + có/không cột "Ghi chú". */
function buildItemsTable(items: Record<string, any>[], nameKey: string, nameHeader: string, showNote: boolean): any {
  const header = [nameHeader, "SL", "Đơn giá", "Thành tiền", ...(showNote ? ["Ghi chú"] : [])];
  const body = items.map((it) => [
    String(it[nameKey] ?? "—"),
    String(it.quantity ?? "—"),
    formatCurrencyVN(it.unitPrice),
    formatCurrencyVN(it.totalPrice),
    ...(showNote ? [String(it.note ?? "—")] : []),
  ]);
  return {
    table: {
      headerRows: 1,
      widths: showNote ? ["*", "auto", "auto", "auto", "*"] : ["*", "auto", "auto", "auto"],
      body: [header, ...body],
    },
    layout: "lightHorizontalLines",
    fontSize: 9,
    margin: [0, 4, 0, 8],
  };
}

/**
 * [DEV-125] Phần chi phí ở trang phụ lục — mẫu giấy không có cột tiền nhưng
 * dashboard/Excel vẫn dùng `items[].unitPrice`, nên vẫn in ra ở phụ lục để
 * không mất thông tin. Không có giá nào > 0 thì bỏ hẳn phần này.
 */
function buildCostContent(subType: string, meta: Record<string, any>): any[] {
  const items = Array.isArray(meta?.items) ? (meta.items as Record<string, any>[]) : [];
  const hasPrice = items.some((it) => Number(it?.unitPrice) > 0 || Number(it?.totalPrice) > 0);
  if (!hasPrice) return [];
  const isReport = isReportFormSubType(subType);
  const content: any[] = [
    { text: isReport ? "Linh kiện, vật tư thay thế và chi phí" : "Chi phí dự kiến", bold: true, fontSize: 11, margin: [0, 10, 0, 4] },
    buildItemsTable(items, isReport ? "description" : "deviceName", isReport ? "Hạng mục" : "Thiết bị/Vật tư", !isReport),
  ];
  if (typeof meta.totalAmount === "number") {
    content.push({ text: `Tổng cộng: ${formatCurrencyVN(meta.totalAmount)}`, alignment: "right", bold: true, fontSize: 10 });
  }
  return content;
}

/** Nội dung tài liệu không có mẫu giấy (MANUAL, dữ liệu bất thường): dump JSON thô, giống fallback FE (`DocumentMetaView.tsx`). */
function buildRawMetaContent(meta: Record<string, any>): any[] {
  const m = meta ?? {};
  return [
    {
      text: JSON.stringify(m, null, 2),
      fontSize: 8,
      font: "Roboto",
      preserveLeadingSpaces: true,
      margin: [0, 2, 0, 4],
    },
  ];
}

type WorkflowStepView = {
  name?: string;
  role?: string;
  status?: string;
  approvedBy?: { fullName?: string; username?: string } | null;
  approvedAt?: Date | null;
  comment?: string | null;
};

function buildApprovalTable(steps: WorkflowStepView[]): any {
  const header = ["Bước", "Vai trò", "Người xử lý", "Trạng thái", "Ngày xử lý", "Ghi chú"];
  const body = steps.map((s) => [
    String(s.name ?? "—"),
    String(s.role ?? "—"),
    s.approvedBy ? (s.approvedBy.fullName ?? s.approvedBy.username ?? "—") : "—",
    STEP_STATUS_LABEL[s.status ?? ""] ?? s.status ?? "—",
    formatDateVN(s.approvedAt),
    String(s.comment ?? "—"),
  ]);
  return {
    table: { headerRows: 1, widths: ["auto", "auto", "*", "auto", "auto", "*"], body: [header, ...body] },
    layout: "lightHorizontalLines",
    fontSize: 9,
  };
}

/* ===============================
   EXPORT PDF
=============================== */
export const exportDocumentPdfService = async (
  documentId: any,
  actorUserId: any,
  options: { includeReports?: boolean } = {},
): Promise<{ buffer: Buffer; fileName: string }> => {
  // [DEV-126] Nạp dữ liệu qua hàm dùng chung với bản xem trước trên web.
  const { doc, referencedProposalMeta, signatureImages } = await loadDocumentForPaper(documentId);

  let steps: WorkflowStepView[] = [];
  if (doc.workflowInstanceId) {
    const wf = await WorkflowInstance.findById(doc.workflowInstanceId).populate("steps.approvedBy", "username fullName");
    if (wf) steps = wf.steps as unknown as WorkflowStepView[];
  }

  // [DEV-143] Giấy đề xuất đã có biên bản thì PDF in kèm tờ biên bản ngay sau tờ giấy.
  // `includeReports: false` (nút "Chỉ tờ giấy") → xuất riêng tờ giấy, như trước DEV-143.
  const attachedReports = options.includeReports === false ? [] : await loadReportsForProposal(doc);

  // Payload canonical để hash+ký — CHỈ field thực sự hiển thị trong PDF (đủ
  // để "xác thực đúng nội dung đã xuất", không cần thêm field ẩn khác của
  // Document). Thứ tự key CỐ ĐỊNH (object literal) — không cần thư viện
  // canonical-JSON vì không cần khớp lại hash cũ qua thời gian (verify chỉ
  // kiểm tra chữ ký khớp ĐÚNG hash đã LƯU tại thời điểm xuất, không tính lại
  // từ DB hiện tại — xem `verifyDocumentPdfExportService`).
  const payload = JSON.stringify({
    documentId: String(doc._id),
    documentCode: doc.documentCode,
    title: doc.title,
    category: doc.category,
    subType: doc.subType,
    meta: doc.meta,
    workflowStatus: doc.workflowStatus,
    steps: steps.map((s) => ({
      name: s.name,
      role: s.role,
      status: s.status,
      approvedBy: s.approvedBy ? String((s.approvedBy as any)._id ?? "") : null,
      approvedAt: s.approvedAt ? new Date(s.approvedAt).toISOString() : null,
      comment: s.comment ?? null,
    })),
    // Chỉ thêm khi có biên bản kèm theo — giấy không có biên bản giữ nguyên payload như trước.
    ...(attachedReports.length > 0
      ? {
          attachedReports: attachedReports.map((r) => ({
            documentId: String(r._id),
            documentCode: r.documentCode,
            subType: r.subType,
            meta: r.meta,
          })),
        }
      : {}),
  });
  const contentHash = hashPayload(payload);
  const { signature, algorithm } = signPayload(contentHash);

  const exportRecord = await DocumentPdfExport.create({
    document: doc._id,
    exportedBy: actorUserId,
    contentHash,
    signature,
    algorithm,
  });

  const qrDataUrl = await QRCode.toDataURL(`PDFEXPORT:${exportRecord._id}`, { margin: 1, width: 120 });

  const department = doc.department as any;
  const createdBy = doc.createdBy as any;
  const now = new Date();
  const meta = (doc.meta ?? {}) as Record<string, any>;

  // [DEV-125] Trang 1 theo mẫu giấy thật (null = loại không có mẫu giấy, VD MANUAL).
  const formContent = buildFormContent(toFormInput(doc, referencedProposalMeta, signatureImages));

  const systemInfo: any[] = [
    { text: doc.title, bold: true, fontSize: formContent ? 11 : 14, margin: [0, 0, 0, 4] },
    { text: `Mã: ${doc.documentCode ?? "—"}  ·  Loại: ${doc.category} / ${doc.subType}`, fontSize: 9, color: "#555555" },
    {
      columns: [
        { text: [{ text: "Người tạo: ", bold: true }, createdBy?.fullName ?? "—"], fontSize: 9 },
        { text: [{ text: "Ngày tạo: ", bold: true }, formatDateVN(doc.createdAt)], fontSize: 9 },
        { text: [{ text: "Trạng thái: ", bold: true }, WORKFLOW_STATUS_LABEL[doc.workflowStatus] ?? doc.workflowStatus], fontSize: 9 },
      ],
      margin: [0, 6, 0, 12],
    },
  ];

  // [DEV-143] Mỗi biên bản một tờ riêng (sang trang mới), tên thiết bị lấy từ chính giấy đề xuất đang xuất.
  // [DEV-146] Biên bản có thể gắn chữ ký (người sử dụng, người kiểm tra): nạp ảnh riêng cho từng biên bản.
  const reportPages: any[] = (
    await Promise.all(
      attachedReports.map(async (report) => {
        const content = buildFormContent(toFormInput(report, meta, await loadPaperSignatureImages(report.meta)));
        return content ? [{ stack: content, pageBreak: "before" }] : [];
      }),
    )
  ).flat();
  const reportLines: any[] = attachedReports.map((r) => `${r.documentCode ?? "—"} (${WORKFLOW_STATUS_LABEL[r.workflowStatus] ?? r.workflowStatus})`);

  const leadContent: any[] = formContent
    ? [
        ...formContent,
        ...reportPages,
        {
          text: "PHỤ LỤC: THÔNG TIN QUẢN LÝ TRÊN HỆ THỐNG",
          bold: true,
          fontSize: 12,
          pageBreak: "before",
          margin: [0, 0, 0, 2],
        },
        {
          text: "Phần này không thuộc mẫu giấy, dùng để tra cứu và xác thực bản in.",
          fontSize: 8,
          italics: true,
          color: "#777777",
          margin: [0, 0, 0, 10],
        },
        { text: `Khoa/Phòng: ${department?.name ?? "—"}`, fontSize: 9, margin: [0, 0, 0, 4] },
        ...systemInfo,
        ...(reportLines.length > 0 ? [{ text: `Biên bản kèm theo (in ở trang trước): ${reportLines.join("; ")}`, fontSize: 9, margin: [0, 0, 0, 8] }] : []),
        ...buildCostContent(doc.subType, meta),
      ]
    : [
        { text: ORG_DISPLAY_NAME, bold: true, fontSize: 13 },
        { text: `Khoa/Phòng: ${department?.name ?? "—"}`, fontSize: 10, margin: [0, 0, 0, 10] },
        { canvas: [{ type: "line", x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 0.5 }], margin: [0, 0, 0, 10] },
        ...systemInfo,
        { text: "Nội dung", bold: true, fontSize: 11, margin: [0, 0, 0, 4] },
        ...buildRawMetaContent(meta),
      ];

  const docDefinition: any = {
    pageSize: "A4",
    pageMargins: formContent ? [60, 50, 45, 50] : [40, 50, 40, 60],
    // Trang giấy theo mẫu: Tinos cỡ 14 (user chốt 2026-12-04). Loại không có mẫu giấy (MANUAL) giữ Roboto cỡ 10.
    defaultStyle: { font: formContent ? "Tinos" : "Roboto", fontSize: formContent ? 14 : 10, lineHeight: formContent ? 1.2 : 1 },
    content: [
      ...leadContent,

      { text: "Phê duyệt", bold: true, fontSize: 11, margin: [0, 10, 0, 4] },
      steps.length > 0
        ? buildApprovalTable(steps)
        : { text: "Tài liệu chưa được submit vào workflow nào.", fontSize: 9, color: "#777777" },

      { canvas: [{ type: "line", x1: 0, y1: 0, x2: formContent ? 490 : 515, y2: 0, lineWidth: 0.5 }], margin: [0, 16, 0, 8] },
      {
        columns: [
          {
            width: "*",
            stack: [
              { text: "Xác thực nội bộ hệ thống", bold: true, fontSize: 9 },
              { text: `Mã xác thực: ${exportRecord._id}`, fontSize: 8, color: "#555555" },
              { text: `Xuất lúc: ${formatDateVN(now)}`, fontSize: 8, color: "#555555" },
              {
                text:
                  "Đây là xác thực NỘI BỘ nhằm đảm bảo tính toàn vẹn dữ liệu tại thời điểm xuất PDF này (hệ thống tự ký bằng khoá riêng, không do người duyệt tự tay ký). KHÔNG PHẢI chữ ký số theo quy định pháp luật Việt Nam (không do tổ chức cung cấp dịch vụ chứng thực chữ ký số — CA — cấp). Vui lòng đóng dấu/ký tay bổ sung nếu cần lưu hồ sơ chính thức.",
                fontSize: 7,
                italics: true,
                color: "#777777",
                margin: [0, 4, 0, 0],
              },
            ],
          },
          { width: 90, image: qrDataUrl, fit: [80, 80], alignment: "right" },
        ],
      },
    ],
  };

  const buffer: Buffer = await pdfMake.createPdf(docDefinition).getBuffer();
  const fileName = `${doc.documentCode || doc._id}.pdf`;

  return { buffer, fileName };
};

/* ===============================
   VERIFY
=============================== */
export const verifyDocumentPdfExportService = async (exportId: any) => {
  if (!mongoose.Types.ObjectId.isValid(exportId)) {
    throw ApiError.badRequest("Mã xác thực không hợp lệ");
  }

  const record = await DocumentPdfExport.findById(exportId);
  if (!record) throw ApiError.notFound("Không tìm thấy bản ghi xuất PDF");

  const valid = verifySignature(record.contentHash, record.signature);

  return {
    valid,
    documentId: record.document,
    exportedBy: record.exportedBy,
    exportedAt: record.createdAt,
    algorithm: record.algorithm,
    disclaimer:
      "Xác thực NỘI BỘ hệ thống — KHÔNG PHẢI chữ ký số theo quy định pháp luật Việt Nam (không do CA cấp).",
  };
};
