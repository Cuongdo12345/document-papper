/**
 * Xuất Excel tài liệu — bố cục + LOGIC TÍNH TIỀN (qua HTTP thật, đọc lại chính file .xlsx trả về):
 *  - mỗi nhóm tiền (sạc mực / dự trù / sửa chữa ghi trên giấy / biên bản) là 1 dòng tổng riêng, TỔNG = cộng 4 nhóm;
 *  - "Kiểm tra" + "Tiền kiểm tra" chỉ ghi ở dòng đầu của mỗi giấy (không lặp theo từng hạng mục);
 *  - tiền ưu tiên `totalPrice` đã lưu, hạng mục thiếu số lượng/đơn giá không làm NaN cả bảng tổng;
 *  - ngày xuất là ngày thật theo giờ VN; lọc tháng không bỏ sót giây cuối tháng; filter chỉ ôm vùng dữ liệu.
 *
 * Không có route/permission mới (`DOCUMENT_EXCEL_EXPORT` đã có, đã kiểm 401 ở export-documents-reports-scope).
 */
import request from "supertest";
import ExcelJS from "exceljs";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments, seedUser } from "./seedTestData";
import { Document } from "../../models/documents/document.model";

const PASSWORD = "Password123";

const binaryParser = (res: any, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on("data", (c: Buffer) => chunks.push(c));
  res.on("end", () => cb(null, Buffer.concat(chunks)));
};

describe("E2E — Export tài liệu: bố cục và logic tính tiền", () => {
  let app: import("express").Express;
  let adminToken: string;
  let deptA: string;
  let adminId: string;
  let seq = 0;

  const createDoc = (fields: Record<string, unknown>) =>
    Document.create({ documentCode: `LAYOUT-${++seq}`, createdBy: adminId, meta: { items: [] }, ...fields });
  const item = (deviceName: string, quantity: number, unitPrice: number, extra: Record<string, unknown> = {}) => ({
    description: deviceName,
    deviceName,
    quantity,
    unitPrice,
    totalPrice: quantity * unitPrice,
    ...extra,
  });

  const exportSheet = async (query: string) => {
    const res = await request(app)
      .get(`/api/export/export-documents-excel${query}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .buffer(true)
      .parse(binaryParser);
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    const body = res.body as Buffer;
    await wb.xlsx.load(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer);
    return wb.getWorksheet("Export")!;
  };

  const dataRows = (ws: ExcelJS.Worksheet) => {
    const rows: ExcelJS.Row[] = [];
    ws.eachRow((row, n) => {
      if (n > 1 && typeof row.getCell(1).value === "string" && String(row.getCell(1).value).startsWith("LAYOUT-")) rows.push(row);
    });
    return rows;
  };
  const summary = (ws: ExcelJS.Worksheet) => {
    const out: Record<string, { value: number; formula: string }> = {};
    ws.eachRow((row) => {
      const label = row.getCell(1).value;
      const v = row.getCell(9).value as any;
      if (typeof label === "string" && /^t[ổo]ng/i.test(label) && v && typeof v === "object" && "formula" in v) {
        out[label === "TỔNG CỘNG" ? "TOTAL" : label] = { value: v.result ?? 0, formula: v.formula } /* ExcelJS bỏ `result` khi bằng 0 lúc đọc lại */;
      }
    });
    return out;
  };

  beforeAll(async () => {
    await startE2EDatabase();
    app = (await import("../../app")).default;
    const roleIds = await seedRbac();
    ({ deptA } = await seedDepartments());
    const admin = await seedUser({ username: "layout_admin", password: PASSWORD, fullName: "Admin", roleId: roleIds.ADMIN, departmentId: deptA });
    adminId = admin._id.toString();
    adminToken = (await request(app).post("/api/auths/login").send({ username: "layout_admin", password: PASSWORD })).body.data.accessToken;

    // Giấy mực in 2 hạng mục (2×1000 + 1×500 = 2500) + biên bản xác nhận 1×700 → "Kiểm tra" phải ghi 1 lần.
    const ink = await createDoc({
      category: "PROPOSAL", subType: "PROPOSE_INK", department: deptA, title: "Mực 2 hạng mục",
      createdAt: new Date(2026, 8, 12, 3, 0, 0), // 03:00 sáng 12/09 giờ VN
      meta: { items: [item("Mực HP", 2, 1000), item("Mực Canon", 1, 500)] },
    });
    await createDoc({ category: "REPORT", subType: "CONFIRM_STATUS", department: deptA, title: "BB mực", referenceTo: [ink._id], meta: { items: [item("Drum", 1, 700)] } });

    // Giấy sửa chữa CÓ giá ghi ngay trên giấy (3000) + biên bản kiểm tra 2×500 = 1000.
    const repair = await createDoc({
      category: "PROPOSAL", subType: "PROPOSE_REPAIR", department: deptA, title: "Sửa máy in",
      createdAt: new Date(2026, 8, 13, 9, 0, 0), meta: { items: [item("Máy in", 1, 3000)] },
    });
    await createDoc({ category: "REPORT", subType: "CHECK_DAMAGE", department: deptA, title: "BB hư hỏng", referenceTo: [repair._id], meta: { items: [item("Linh kiện", 2, 500)] } });

    // Dự trù 3 × 66.667 nhưng tiền lưu 200.000 (chia đều) → phải lấy 200.000, không phải 200.001.
    await createDoc({
      category: "PROPOSAL", subType: "PROPOSE_PROCUREMENT", department: deptA, title: "Camera",
      createdAt: new Date(2026, 8, 14, 9, 0, 0),
      meta: { items: [{ deviceName: "Chuyển camera", quantity: 3, unitPrice: 66667, totalPrice: 200000 }] },
    });

    // Hạng mục thiếu số lượng/đơn giá → 0, KHÔNG được làm NaN cả dòng tổng.
    await createDoc({
      category: "PROPOSAL", subType: "PROPOSE_INK", department: deptA, title: "Thiếu số",
      createdAt: new Date(2026, 8, 15, 9, 0, 0), meta: { items: [{ deviceName: "Không có số" }] },
    });

    // Ranh giới tháng: giây cuối tháng 9 (còn trong tháng 9), 00:00 ngày 1/10 (đã sang tháng 10).
    await createDoc({
      category: "PROPOSAL", subType: "PROPOSE_PROCUREMENT", department: deptA, title: "Giây cuối tháng 9",
      createdAt: new Date(2026, 8, 30, 23, 59, 59, 500), meta: { items: [item("Cuối tháng", 1, 10)] },
    });
    await createDoc({
      category: "PROPOSAL", subType: "PROPOSE_PROCUREMENT", department: deptA, title: "Đầu tháng 10",
      createdAt: new Date(2026, 9, 1, 0, 0, 0), meta: { items: [item("Đầu tháng 10", 1, 99)] },
    });
  }, 60_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("dòng tổng: mỗi nhóm 1 dòng, công thức khớp giá trị, TỔNG CỘNG = cộng 4 nhóm (có cả sửa chữa ghi trên giấy)", async () => {
    const ws = await exportSheet(`?department=${deptA}&month=9&year=2026`);
    const s = summary(ws);

    // 2500 (mực: 2 hạng mục) + 0 (thiếu số) | dự trù 200000 + 10 (giây cuối tháng) | sửa chữa 3000 | biên bản 700 + 1000
    expect(s["Tổng sạc mực (giấy đề xuất mực in)"].value).toBe(2500);
    expect(s["Tổng dự trù (giấy đề xuất mua sắm)"].value).toBe(200_010);
    expect(s["Tổng sửa chữa (tiền ghi trên giấy đề xuất sửa chữa)"].value).toBe(3000);
    expect(s["Tổng sửa chữa, thay thế (tiền ghi trên biên bản)"].value).toBe(1700);
    expect(s.TOTAL.value).toBe(2500 + 200_010 + 3000 + 1700);
    expect(Number.isNaN(s.TOTAL.value)).toBe(false);

    expect(s["Tổng sạc mực (giấy đề xuất mực in)"].formula).toContain('SUMIFS(I2:I');
    expect(s["Tổng sạc mực (giấy đề xuất mực in)"].formula).toContain('"Đề xuất mực in"');
    expect(s["Tổng sửa chữa, thay thế (tiền ghi trên biên bản)"].formula).toMatch(/^SUM\(L2:L\d+\)$/);
    expect(s.TOTAL.formula).toMatch(/^SUM\(I\d+:I\d+\)$/);
  });

  it("\"Kiểm tra\" / \"Tiền kiểm tra\" chỉ ở dòng đầu của giấy; cộng cột L đúng bằng tổng biên bản (không đếm lặp)", async () => {
    const ws = await exportSheet(`?department=${deptA}&month=9&year=2026`);
    const inkRows = dataRows(ws).filter((r) => r.getCell(4).value === "Mực 2 hạng mục");

    expect(inkRows).toHaveLength(2);
    expect(inkRows[0].getCell(11).value).toBe("Drum | SL:1 | 700");
    expect(inkRows[0].getCell(12).value).toBe(700);
    expect(inkRows[1].getCell(11).value || "").toBe("");
    expect(inkRows[1].getCell(12).value ?? null).toBeNull();
    // Hạng mục nào cũng giữ thông tin giấy (để lọc theo khoa/loại giấy vẫn đúng).
    expect(inkRows[1].getCell(1).value).toBe(inkRows[0].getCell(1).value);
    expect(inkRows[1].getCell(2).value).toBe("Đề xuất mực in");

    const sumL = dataRows(ws).reduce((sum, r) => sum + (Number(r.getCell(12).value) || 0), 0);
    expect(sumL).toBe(1700);
  });

  it("tiền hạng mục lấy totalPrice đã lưu (200.000, không phải 3 × 66.667 = 200.001); thiếu số → 0", async () => {
    const ws = await exportSheet(`?department=${deptA}&month=9&year=2026`);
    const camera = dataRows(ws).find((r) => r.getCell(4).value === "Camera")!;
    expect(camera.getCell(9).value).toBe(200_000);

    const missing = dataRows(ws).find((r) => r.getCell(4).value === "Thiếu số")!;
    expect([missing.getCell(7).value, missing.getCell(8).value, missing.getCell(9).value]).toEqual([0, 0, 0]);
  });

  it("Loại giấy ghi tiếng Việt, ngày là ngày thật theo giờ VN, tiền định dạng số", async () => {
    const ws = await exportSheet(`?department=${deptA}&month=9&year=2026`);
    const inkRow = dataRows(ws).find((r) => r.getCell(4).value === "Mực 2 hạng mục")!;

    expect(inkRow.getCell(2).value).toBe("Đề xuất mực in");
    const date = inkRow.getCell(5).value as Date;
    expect(date).toBeInstanceOf(Date);
    // Lập 03:00 sáng 12/09 giờ VN (= 20:00 UTC ngày 11) vẫn phải hiện 12/09.
    expect([date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate()]).toEqual([2026, 9, 12]);
    expect(inkRow.getCell(5).numFmt).toBe("dd/mm/yyyy");
    expect(inkRow.getCell(9).numFmt).toBe("#,##0");
  });

  it("lọc tháng 9 gồm giây cuối tháng (23:59:59.500) và loại 00:00 ngày 1/10; lọc tháng 10 ngược lại", async () => {
    const sep = dataRows(await exportSheet(`?department=${deptA}&month=9&year=2026`)).map((r) => r.getCell(4).value);
    expect(sep).toContain("Giây cuối tháng 9");
    expect(sep).not.toContain("Đầu tháng 10");

    const oct = dataRows(await exportSheet(`?department=${deptA}&month=10&year=2026`)).map((r) => r.getCell(4).value);
    expect(oct).toEqual(["Đầu tháng 10"]);
  });

  it("tiêu đề có kiểu (nền xanh, chữ trắng), cố định dòng đầu; bộ lọc chỉ ôm vùng dữ liệu, không ôm dòng tổng", async () => {
    const ws = await exportSheet(`?department=${deptA}&month=9&year=2026`);

    expect((ws.getRow(1).getCell(1).fill as any).fgColor.argb).toBe("FF1F4E78");
    expect((ws.getRow(1).getCell(1).font as any).color.argb).toBe("FFFFFFFF");
    expect(ws.getRow(1).getCell(9).value).toBe("Thành tiền (VND)");
    expect(ws.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });

    const rows = dataRows(ws);
    const lastData = rows[rows.length - 1].number;
    expect(ws.autoFilter).toBe(`A1:L${lastData}`);
  });

  it("không có dữ liệu → vẫn là file hợp lệ, các dòng tổng bằng 0 (không NaN)", async () => {
    const ws = await exportSheet(`?department=${deptA}&month=1&year=2001`);
    const s = summary(ws);

    expect(dataRows(ws)).toHaveLength(0);
    expect(s.TOTAL.value).toBe(0);
  });
});
