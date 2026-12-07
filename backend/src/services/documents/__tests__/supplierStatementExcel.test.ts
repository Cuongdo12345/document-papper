import ExcelJS from "exceljs";
import { buildSupplierStatementTemplate } from "../supplierStatementTemplate";
import { readSupplierStatementWorkbook } from "../supplierStatementReader";
import { buildReconciliationWorkbook, type ReconciliationView } from "../supplierStatementReconciliation.service";

/**
 * DEV-138 — hai file Excel của bảng kê công nợ: (1) mẫu trống để chép bảng kê vào, (2) file đối chiếu cuối tháng.
 * Mẫu phải vẫn qua đúng bộ đọc (`supplierStatementReader`): dòng trống KHÔNG thành dòng lỗi, file đã điền đọc ra đúng.
 */
const load = async (buffer: Buffer) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);
  return wb;
};

const findRow = (ws: ExcelJS.Worksheet, label: string): number => {
  for (let r = 1; r <= ws.rowCount; r++) if (String(ws.getRow(r).getCell(1).value ?? "") === label) return r;
  throw new Error(`không thấy dòng "${label}"`);
};

describe("buildSupplierStatementTemplate — file mẫu bảng kê", () => {
  it("đủ 3 sheet; bộ đọc nhận đúng mẫu, 0 dòng dữ liệu (dòng trống không thành lỗi), chỉ thiếu tháng", async () => {
    const buffer = await buildSupplierStatementTemplate();
    const wb = await load(buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Bảng kê VPP và sửa chữa", "Bảng kê linh kiện", "Hướng dẫn"]);

    const raw = await readSupplierStatementWorkbook(buffer, "Mau bang ke cong no.xlsx");
    expect(raw.sections.map((s) => s.rows.length)).toEqual([0, 0]);
    const errors = raw.issues.filter((i) => i.level === "error").map((i) => i.message);
    expect(errors.some((m) => /sai mẫu/i.test(m))).toBe(false);
    expect(errors.some((m) => /tháng/i.test(m))).toBe(true);
    // Chưa điền "Tổng cộng ghi trên PDF" → báo thiếu (đúng: user phải tự gõ), không phải lỗi khác.
    expect(errors.filter((m) => /Tổng cộng ghi trên PDF/.test(m))).toHaveLength(2);
  });

  it("điền tháng + 1 dòng + tổng PDF vào mẫu → đọc ra đúng, không lỗi", async () => {
    const wb = await load(await buildSupplierStatementTemplate());
    for (const ws of wb.worksheets.slice(0, 2)) {
      ws.getCell("A4").value = "BẢNG KÊ CÔNG NỢ - THÁNG 05/2026";
      const pdfRow = findRow(ws, "Tổng cộng ghi trên PDF");
      ws.getCell(`G${pdfRow}`).value = ws === wb.worksheets[0] ? 240000 : 0;
    }
    const sheet = wb.worksheets[0];
    sheet.getCell("A9").value = new Date(Date.UTC(2026, 4, 4));
    sheet.getCell("B9").value = "Nội tổng hợp";
    sheet.getCell("C9").value = "Mực sạc";
    sheet.getCell("D9").value = "hộp";
    sheet.getCell("E9").value = 2;
    sheet.getCell("F9").value = 120000;
    sheet.getCell("G9").value = 240000;

    const raw = await readSupplierStatementWorkbook(Buffer.from(await wb.xlsx.writeBuffer()), "Bang ke cong no Thang 05-2026.xlsx");
    expect(raw.issues.filter((i) => i.level === "error")).toEqual([]);
    expect([raw.month, raw.year]).toEqual([5, 2026]);
    const vpp = raw.sections.find((s) => s.key === "VPP")!;
    expect(vpp.rows).toHaveLength(1);
    expect(vpp.rows[0]).toMatchObject({ rowNumber: 9, description: "Mực sạc", quantity: 2, unitPrice: 120000, amount: 240000, errors: [] });
    expect(vpp.totalOriginal).toBe(240000);
    expect(raw.sections.find((s) => s.key === "LINH_KIEN")!.totalOriginal).toBe(0);
  });

  it("dòng tổng cộng là công thức SUM đúng vùng dữ liệu; ô tổng PDF để trống cho user tự nhập; có ô báo Khớp/LỆCH", async () => {
    const wb = await load(await buildSupplierStatementTemplate());
    const ws = wb.worksheets[0];
    const total = findRow(ws, "Tổng cộng");
    expect((ws.getCell(`G${total}`).value as any).formula).toBe(`SUM(G9:G${total - 1})`);
    const pdf = findRow(ws, "Tổng cộng ghi trên PDF");
    expect(ws.getCell(`G${pdf}`).value).toBeNull();
    const verdict = ws.getCell(`H${pdf + 1}`).value as any;
    expect(verdict.formula).toContain("Khớp");
    expect(verdict.formula).toContain("LỆCH");
    expect(verdict.formula).toContain(`G${pdf}=""`); // chưa nhập tổng PDF thì KHÔNG báo "Khớp"
  });
});

/* ------------------------------------------------------------------ */

const baseView = (over: Partial<ReconciliationView> = {}): ReconciliationView =>
  ({
    statement: { id: "s1", documentCode: "BK-TEST-2026-0001", vendorName: "Công ty Cường Thịnh", year: 2026, month: 9, status: "CONFIRMED", totalAmount: 1_500_000 },
    reconciliation: { status: "OPEN", lockedBy: null, lockedAt: null, canEdit: true },
    windowDays: 3,
    summary: { statementAmount: 1_500_000, documentAmount: 1_000_000, difference: 500_000, partCount: 3, matchedPartCount: 1, mismatchedPartCount: 1, unmatchedPartCount: 1, unmatchedDocumentCount: 1, suggestedPartCount: 0 },
    departments: [
      { department: "d1", statementAmount: 1_000_000, documentAmount: 1_000_000, difference: 0, partCount: 2, unmatchedPartCount: 0, mismatchedGroupCount: 1, unmatchedDocumentCount: 0 },
      { department: "d2", statementAmount: 500_000, documentAmount: 0, difference: 500_000, partCount: 1, unmatchedPartCount: 1, mismatchedGroupCount: 0, unmatchedDocumentCount: 1 },
    ],
    groups: [
      {
        id: "G1", department: "d1", status: "MATCHED", statementAmount: 1_000_000, documentAmount: 1_000_000, difference: 0, documents: ["x1"],
        parts: [
          { key: "k1", lineId: "l1", rowKey: "VPP-9", department: "d1", date: new Date(Date.UTC(2026, 8, 1)), rawDepartment: "Nội", description: "Mực sạc", unit: "hộp", quantity: 2, unitPrice: 120000, lineAmount: 240000, amount: 240000, splitCount: 1, group: "PRINT_SUPPLIES", kind: "INK_REFILL", kindLabel: "Sạc mực", expectedSubType: "PROPOSE_INK", documents: ["x1"], origin: "GENERATED" },
          { key: "k2", lineId: "l2", rowKey: "VPP-10", department: "d1", date: new Date(Date.UTC(2026, 8, 1)), rawDepartment: "Nội", description: "Drum", unit: "cái", quantity: 1, unitPrice: 760000, lineAmount: 760000, amount: 760000, splitCount: 1, group: "PRINT_SUPPLIES", kind: "INK_PART", kindLabel: "Linh kiện máy in", expectedSubType: "CONFIRM_STATUS", documents: ["x1"], origin: "GENERATED" },
        ],
      },
      { id: "G2", department: "d2", status: "LINE_ONLY", statementAmount: 500_000, documentAmount: 0, difference: 500_000, documents: [], parts: [
        { key: "k3", lineId: "l3", rowKey: "VPP-11", department: "d2", date: new Date(Date.UTC(2026, 8, 20)), rawDepartment: "Dược", description: "CPU", unit: "cái", quantity: 1, unitPrice: 500000, lineAmount: 500000, amount: 500000, splitCount: 1, group: "OTHER", kind: "PROCUREMENT", kindLabel: "Dự trù", expectedSubType: "PROPOSE_PROCUREMENT", documents: [], origin: null },
      ] },
      { id: "G3", department: "d2", status: "DOCUMENT_ONLY", statementAmount: 0, documentAmount: 0, difference: 0, documents: ["x2"], parts: [] },
    ],
    documents: {
      // 20:00 UTC ngày 31/08 = 03:00 sáng ngày 01/09 giờ Việt Nam → phải hiện 01/09, không lùi 1 ngày.
      x1: { id: "x1", documentCode: "PR-D1-2026-0001", category: "PROPOSAL", subType: "PROPOSE_INK", title: "t", department: "d1", date: new Date("2026-08-31T20:00:00Z"), content: "", amount: 1_000_000, workflowStatus: null, referenceTo: [] },
      x2: { id: "x2", documentCode: "PR-D2-2026-0002", category: "PROPOSAL", subType: "PROPOSE_PROCUREMENT", title: "t", department: "d2", date: new Date("2026-09-10T05:00:00Z"), content: "", amount: 0, workflowStatus: null, referenceTo: [] },
    },
    departmentsInfo: { d1: { code: "NOI", name: "Khoa Nội", shortName: null }, d2: { code: "DUOC", name: "Khoa Dược", shortName: null } },
    users: {},
    ...over,
  }) as unknown as ReconciliationView;

describe("buildReconciliationWorkbook — file Excel đối chiếu", () => {
  it("3 sheet; vị trí cột giữ nguyên (e2e đọc theo vị trí): sheet Chi tiết cột 2 = trạng thái, 5 = dòng, 11 = giấy, 15 = cách ghép", async () => {
    const wb = await load(await buildReconciliationWorkbook(baseView()));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Tổng theo khoa", "Chi tiết", "Ghi chú"]);
    const det = wb.getWorksheet("Chi tiết")!;
    expect(det.getRow(1).values).toEqual([undefined, "Nhóm", "Trạng thái", "Khoa/phòng", "Ngày (bảng kê)", "Dòng", "Tên phòng", "Diễn giải", "Loại", "SL", "Tiền phần dòng", "Giấy / biên bản", "Ngày giấy", "Tiền giấy", "Chênh nhóm", "Cách ghép"]);
    expect(det.getRow(2).getCell(2).value).toBe("Khớp");
    expect(det.getRow(2).getCell(5).value).toBe("VPP-9");
    expect(det.getRow(2).getCell(11).value).toBe("PR-D1-2026-0001");
    expect(det.getRow(2).getCell(15).value).toBe("Tạo từ bảng kê");
  });

  it("dòng Tổng cộng: công thức SUM + có cả cột \"Nhóm lệch tiền\" (trước đây để trống)", async () => {
    const wb = await load(await buildReconciliationWorkbook(baseView()));
    const sum = wb.getWorksheet("Tổng theo khoa")!;
    const last = sum.getRow(sum.rowCount);
    expect(last.getCell(1).value).toBe("Tổng cộng");
    expect((last.getCell(2).value as any).formula).toBe("SUM(B2:B3)");
    expect(last.getCell(2).value).toMatchObject({ result: 1_500_000 });
    expect(last.getCell(4).value).toMatchObject({ result: 500_000 });
    expect(last.getCell(7).value).toMatchObject({ formula: "SUM(G2:G3)", result: 1 }); // nhóm lệch tiền: 1
    expect(last.getCell(8).value).toMatchObject({ result: 1 });
  });

  it("ngày là ngày thật theo giờ Việt Nam (giấy lập 03:00 sáng không lùi 1 ngày); nhiều ngày khác nhau → chuỗi", async () => {
    const wb = await load(await buildReconciliationWorkbook(baseView()));
    const det = wb.getWorksheet("Chi tiết")!;
    const asDay = (v: unknown) => (v as Date).toISOString().slice(0, 10);
    expect(asDay(det.getRow(2).getCell(4).value)).toBe("2026-09-01"); // ngày dòng bảng kê
    expect(asDay(det.getRow(2).getCell(12).value)).toBe("2026-09-01"); // ngày giấy: 20:00 UTC 31/08 = 01/09 giờ VN
    const docOnly = det.getRow(det.rowCount);
    expect(docOnly.getCell(2).value).toBe("Giấy không có dòng");
    expect(asDay(docOnly.getCell(12).value)).toBe("2026-09-10");
  });

  it("Tiền giấy / Chênh nhóm chỉ ghi ở dòng đầu của nhóm (cộng cả cột không bị đếm lặp)", async () => {
    const wb = await load(await buildReconciliationWorkbook(baseView()));
    const det = wb.getWorksheet("Chi tiết")!;
    expect(det.getRow(2).getCell(13).value).toBe(1_000_000);
    expect(det.getRow(3).getCell(13).value).toBeNull();
    expect(det.getRow(3).getCell(14).value).toBeNull();
    let docMoney = 0;
    det.eachRow((row, i) => i > 1 && (docMoney += Number(row.getCell(13).value) || 0));
    expect(docMoney).toBe(1_000_000);
  });

  it("sheet Ghi chú nói rõ nhà cung cấp, tháng, trạng thái chốt và số ngày lệch", async () => {
    const wb = await load(await buildReconciliationWorkbook(baseView({ reconciliation: { status: "LOCKED", lockedBy: "u1", lockedAt: new Date("2026-12-05T03:00:00Z"), canEdit: false } as any }), 5));
    const text: string[] = [];
    wb.getWorksheet("Ghi chú")!.eachRow((row) => row.eachCell((c) => text.push(String(c.value))));
    const all = text.join("\n");
    expect(all).toContain("Công ty Cường Thịnh");
    expect(all).toContain("tháng 09/2026");
    expect(all).toContain("Đã chốt ngày 05/12/2026");
    expect(all).toContain("5 ngày");
  });

  it("không có khoa nào → vẫn dựng được file, dòng Tổng cộng là số 0 (không công thức trỏ vùng rỗng)", async () => {
    const view = baseView({
      departments: [], groups: [], documents: {},
      summary: { statementAmount: 0, documentAmount: 0, difference: 0, partCount: 0, matchedPartCount: 0, mismatchedPartCount: 0, unmatchedPartCount: 0, unmatchedDocumentCount: 0, suggestedPartCount: 0 },
    });
    const wb = await load(await buildReconciliationWorkbook(view));
    const sum = wb.getWorksheet("Tổng theo khoa")!;
    expect(sum.rowCount).toBe(2);
    expect(sum.getRow(2).getCell(1).value).toBe("Tổng cộng");
    expect(sum.getRow(2).getCell(2).value).toBe(0);
  });
});
