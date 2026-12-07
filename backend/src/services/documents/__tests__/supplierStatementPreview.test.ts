import { Types } from "mongoose";
import { readSupplierStatementWorkbook } from "../supplierStatementReader";
import {
  buildStatementMetaInput,
  buildStatementPreview,
  collectLatestUnitPrices,
  priceKey,
} from "../supplierStatementPreview";
import { buildDepartmentAliasIndex } from "../supplierStatementRules";
import { parseStatementMeta } from "../statementMeta.validator";
import { LINH_KIEN, VPP, buildStatementWorkbook, d, type TestRow, type TestSheet } from "./supplierStatementTestFile";

/** id khoa dạng ObjectId thật để kết quả đi qua được parseStatementMeta. */
const ID = {
  knth: "6a0000000000000000000001",
  kd: "6a0000000000000000000002",
  ptckt: "6a0000000000000000000003",
  ptchc: "6a0000000000000000000004",
  ngth: "6a0000000000000000000005",
  khth: "6a0000000000000000000006",
};

const index = buildDepartmentAliasIndex([
  { id: ID.knth, code: "KNTH", aliases: ["Nội tổng hợp", "YHCT"] },
  { id: ID.kd, code: "KD", aliases: ["Dược", "Thu Phí Dược"] },
  { id: ID.ptckt, code: "PTCKT", aliases: ["Thu Phí"] },
  { id: ID.ptchc, code: "PTCHC", aliases: ["Nhà xe", "HL T1"] },
  { id: ID.ngth, code: "NGTH", aliases: ["Chỉnh hình"] },
  { id: ID.khth, code: "KHTH", aliases: ["Kế hoạch"] },
]);

const row = (over: Partial<TestRow> = {}): TestRow => ({
  date: d(2026, 5, 4), dept: "Kế hoạch", desc: "Hộp mực in 12A", unit: "hộp", qty: 1, price: 750_000, ...over,
});

/** File hợp lệ nhỏ: VPP 3 dòng (tổng 1.560.000) + linh kiện 1 dòng (1.490.000). */
const validSheets = (): TestSheet[] => [
  {
    name: VPP,
    rows: [row(), row({ dept: "Nội tổng hợp", desc: "Mực sạc", qty: 2, price: 120_000 }), row({ dept: "Dược", desc: "Drum 35A", price: 570_000 })],
    pdfTotal: 1_560_000,
  },
  { name: LINH_KIEN, rows: [row({ date: d(2026, 5, 5), desc: "SSD 128Gb", price: 1_490_000 })], pdfTotal: 1_490_000 },
];

const preview = async (sheets: TestSheet[], fileName = "Bang ke cong no Thang 05-2026.xlsx", prices?: Map<string, number>) =>
  buildStatementPreview(
    await readSupplierStatementWorkbook(await buildStatementWorkbook(sheets), fileName),
    fileName,
    index,
    { previousUnitPrices: prices },
  );

describe("đọc Excel + xem trước — file hợp lệ", () => {
  it("đọc 2 sheet, tháng/năm từ tiêu đề, tổng khớp PDF, mọi dòng có khoa", async () => {
    const p = await preview(validSheets());
    expect(p.month).toBe(5);
    expect(p.year).toBe(2026);
    expect(p.lines).toHaveLength(4);
    expect(p.sections.map((s) => [s.key, s.lineCount, s.totalComputed, s.totalOriginal, s.matched])).toEqual([
      ["VPP", 3, 1_560_000, 1_560_000, true],
      ["LINH_KIEN", 1, 1_490_000, 1_490_000, true],
    ]);
    expect(p.totalAmount).toBe(3_050_000);
    expect(p.errorCount).toBe(0);
    expect(p.canSave).toBe(true);
    expect(p.canConfirm).toBe(true);
    expect(p.lines[0].allocations).toEqual([{ department: ID.khth, amount: 750_000 }]);
    expect(p.lines[1].group).toBe("PRINT_SUPPLIES");
    expect(p.lines[3].group).toBe("PC_COMPONENTS");
  });

  it("ngày giữ đúng ngày thật dù múi giờ máy chủ là UTC+7", async () => {
    const p = await preview(validSheets());
    expect(p.lines[0].date?.toISOString()).toBe("2026-05-04T00:00:00.000Z");
  });

  it("kết quả đưa được vào parseStatementMeta (đúng khuôn lưu trữ)", async () => {
    const p = await preview(validSheets());
    const meta = parseStatementMeta(buildStatementMetaInput(p, { id: new Types.ObjectId().toString(), name: "Cường Thịnh" }));
    expect(meta.status).toBe("DRAFT");
    expect(meta.totalAmount).toBe(3_050_000);
    expect(meta.lines).toHaveLength(4);
  });

  it("tên phòng ghi nhiều khoa → chia đều, phần lẻ vào khoa đầu", async () => {
    const sheets = validSheets();
    sheets[0].rows = [row({ dept: "Chỉnh hình, nhà xe, HL T1", desc: "Sửa chữa camera", qty: 1, price: 800_001 })];
    sheets[0].pdfTotal = 800_001;
    sheets[1].rows = [];
    sheets[1].pdfTotal = 0;
    const p = await preview(sheets);
    expect(p.lines[0].allocations).toEqual([
      { department: ID.ngth, amount: 400_001 },
      { department: ID.ptchc, amount: 400_000 },
    ]);
    expect(p.canConfirm).toBe(true);
  });
});

describe("lỗi chặn lưu (DEV-130 mục 3.3)", () => {
  it("tổng các dòng ≠ Tổng cộng ghi trên PDF", async () => {
    const sheets = validSheets();
    sheets[0].pdfTotal = 1_000_000;
    const p = await preview(sheets);
    expect(p.canSave).toBe(false);
    expect(p.sections[0]).toMatchObject({ matched: false, difference: 560_000 });
    expect(p.issues.some((i) => i.level === "error" && i.message.includes("Lệch tổng"))).toBe(true);
    expect(() => buildStatementMetaInput(p, { id: new Types.ObjectId().toString(), name: "x" })).toThrow();
  });

  it("thiếu / sai ngày; số lượng, đơn giá không phải số hoặc âm", async () => {
    const sheets = validSheets();
    sheets[0].rows = [
      row({ date: null, amount: 100 }),
      row({ date: "không phải ngày", amount: 100 }),
      row({ qty: "hai", amount: 100 }),
      row({ price: -5, amount: 100 }),
    ];
    sheets[0].pdfTotal = 400;
    const p = await preview(sheets);
    const errs = p.lines.slice(0, 4).map((l) => l.errors.join(" | "));
    expect(errs[0]).toContain("Thiếu ngày");
    expect(errs[1]).toContain("sai dạng");
    expect(errs[2]).toContain("Số lượng không phải số");
    expect(errs[3]).toContain("Đơn giá không được âm");
    expect(p.canSave).toBe(false);
  });

  it("thiếu diễn giải", async () => {
    const sheets = validSheets();
    sheets[0].rows[0] = row({ desc: "" });
    const p = await preview(sheets);
    expect(p.lines[0].errors).toContain("Thiếu diễn giải");
  });

  it("thiếu sheet", async () => {
    const p = await preview([validSheets()[0]]);
    expect(p.canSave).toBe(false);
    expect(p.issues.some((i) => i.message.includes('Thiếu sheet "Bảng kê linh kiện"'))).toBe(true);
  });

  it("sai mẫu: thiếu cột, thiếu dòng Tổng cộng, thiếu/không đọc được tổng PDF", async () => {
    const wrongHeader = validSheets();
    wrongHeader[0].headers = ["Ngày CT", "Tên phòng", "Diễn giải", "Đvt", "Số lượng", "Giá", "Thành tiền"];
    expect((await preview(wrongHeader)).issues.some((i) => i.message.includes("sai mẫu: tiêu đề cột"))).toBe(true);

    const noTotal = validSheets();
    noTotal[0].omitTotalRow = true;
    // Không có dòng "Tổng cộng" → các dòng kế tiếp không được nhận nhầm là dữ liệu.
    expect((await preview(noTotal)).canSave).toBe(false);

    const noPdf = validSheets();
    noPdf[1].pdfTotal = null;
    const p = await preview(noPdf);
    expect(p.canSave).toBe(false);
    expect(p.issues.some((i) => i.message.includes("Tổng cộng ghi trên PDF"))).toBe(true);
  });

  it("không đọc được tháng/năm; 2 sheet khác tháng; không phải file Excel", async () => {
    const noTitle = validSheets();
    noTitle[0].title = null;
    noTitle[1].title = null;
    expect((await preview(noTitle)).issues.some((i) => i.message.includes("Không đọc được tháng/năm"))).toBe(true);

    const differ = validSheets();
    differ[1].title = "BẢNG KÊ CÔNG NỢ - THÁNG 06/2026";
    expect((await preview(differ)).issues.some((i) => i.message.includes("khác nhau"))).toBe(true);

    const raw = await readSupplierStatementWorkbook(Buffer.from("không phải excel"), "x.xlsx");
    expect(raw.issues[0].message).toContain("Không đọc được file");
  });
});

describe("cảnh báo (vẫn cho lưu)", () => {
  it("thành tiền ≠ SL × ĐG", async () => {
    const sheets = validSheets();
    sheets[0].rows[0] = row({ qty: 2, price: 750_000, amount: 750_000 });
    sheets[0].pdfTotal = 1_560_000;
    const p = await preview(sheets);
    expect(p.canSave).toBe(true);
    expect(p.lines[0].warnings.join(" ")).toContain("khác số lượng × đơn giá");
  });

  it("giá gộp: đơn giá 0 + thành tiền 0, hoặc thiếu đơn giá", async () => {
    const sheets = validSheets();
    sheets[0].rows = [row({ price: 950_000 }), row({ desc: "Nhông bộ sấy", price: 0, amount: 0 }), row({ desc: "Tháo camera", price: null, amount: 500_000 })];
    sheets[0].pdfTotal = 1_450_000;
    const p = await preview(sheets);
    expect(p.canSave).toBe(true);
    expect(p.lines[1].warnings.join(" ")).toContain("giá gộp");
    expect(p.lines[2].warnings.join(" ")).toContain("Thiếu đơn giá");
  });

  it("công thức Thành tiền chưa có kết quả: tính bằng SL × ĐG và cảnh báo", async () => {
    const sheets = validSheets();
    sheets[0].rows[0] = row({ amount: "noResult" });
    const p = await preview(sheets);
    expect(p.lines[0].amount).toBe(750_000);
    expect(p.lines[0].warnings.join(" ")).toContain("chưa có kết quả");
    expect(p.canSave).toBe(true);
  });

  it("số kiểu chữ Việt (\"1.200.000\", \"1,5\") đọc được", async () => {
    const sheets = validSheets();
    sheets[0].rows = [row({ qty: "1,5", price: "1.200.000", amount: "1.800.000" })];
    sheets[0].pdfTotal = 1_800_000;
    const p = await preview(sheets);
    expect(p.lines[0]).toMatchObject({ quantity: 1.5, unitPrice: 1_200_000, amount: 1_800_000 });
    expect(p.lines[0].errors).toEqual([]);
  });

  it("ngày ngoài tháng: giữ đúng ngày thật + cảnh báo", async () => {
    const sheets = validSheets();
    sheets[0].rows[0] = row({ date: d(2026, 4, 30) });
    const p = await preview(sheets);
    expect(p.lines[0].date?.toISOString()).toBe("2026-04-30T00:00:00.000Z");
    expect(p.lines[0].warnings.join(" ")).toContain("ngoài tháng 05/2026");
    expect(p.canSave).toBe(true);
  });

  it("tên file lệch tháng trong tiêu đề → cảnh báo cấp file, lấy theo tiêu đề", async () => {
    const p = await preview(validSheets(), "Bang ke cong no Thang 06-2026.xlsx");
    expect(p.month).toBe(5);
    expect(p.issues.some((i) => i.level === "warning" && i.message.includes("Tên file"))).toBe(true);
    expect(p.canSave).toBe(true);
  });

  it("đơn giá lệch lần trước (cùng tên mặt hàng, không phân biệt dấu/hoa thường)", async () => {
    const previous = collectLatestUnitPrices([{ description: "HỘP MỰC IN 12a", unitPrice: 700_000 }]);
    expect(previous.get(priceKey("Hộp mực in 12A"))).toBe(700_000);
    const p = await preview(validSheets(), undefined, previous);
    expect(p.lines[0].warnings.join(" ")).toContain("khác lần trước");
    expect(p.lines[1].warnings.join(" ")).not.toContain("lần trước");
  });
});

describe("chưa gán khoa", () => {
  it("tên phòng lạ → chưa gán + cảnh báo; chặn xác nhận nhưng không chặn lưu nháp", async () => {
    const sheets = validSheets();
    sheets[0].rows[0] = row({ dept: "Phòng lạ" });
    const p = await preview(sheets);
    expect(p.lines[0].allocations).toEqual([]);
    expect(p.lines[0].warnings.join(" ")).toContain('không nhận ra "Phòng lạ"');
    expect(p.unassignedCount).toBe(1);
    expect(p.canSave).toBe(true);
    expect(p.canConfirm).toBe(false);
    // lưu nháp được và qua validator (nháp cho phép dòng chưa gán)
    const meta = parseStatementMeta(buildStatementMetaInput(p, { id: new Types.ObjectId().toString(), name: "x" }));
    expect(meta.lines[0].allocations).toEqual([]);
  });

  it("một phần trong dòng nhiều khoa không nhận ra → cả dòng chưa gán", async () => {
    const sheets = validSheets();
    sheets[0].rows[0] = row({ dept: "Dược, Phòng lạ" });
    const p = await preview(sheets);
    expect(p.lines[0].allocations).toEqual([]);
  });

  it("thiếu tên phòng → chưa gán + cảnh báo", async () => {
    const sheets = validSheets();
    sheets[0].rows[0] = row({ dept: "" });
    const p = await preview(sheets);
    expect(p.lines[0].allocations).toEqual([]);
    expect(p.lines[0].warnings.join(" ")).toContain("Thiếu tên phòng");
  });
});
