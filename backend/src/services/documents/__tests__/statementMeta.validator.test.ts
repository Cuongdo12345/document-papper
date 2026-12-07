// DEV-130 (đợt 2) — kiểm khuôn `meta` của bảng kê công nợ (DEV-130 mục 4.1, quy tắc tiền mục 3.2–3.3).
import { Types } from "mongoose";
import { parseStatementMeta } from "../statementMeta.validator";

const deptA = new Types.ObjectId().toString();
const deptB = new Types.ObjectId().toString();
const vendor = new Types.ObjectId().toString();

const line = (overrides: Record<string, unknown> = {}) => ({
  section: "VPP",
  rowNumber: 5,
  date: "2026-05-04",
  rawDepartment: "BNCT",
  allocations: [{ department: deptA, amount: 300000 }],
  description: "Đổ mực máy in Canon 2900",
  unit: "Cái",
  quantity: 2,
  unitPrice: 150000,
  amount: 300000,
  note: "",
  group: "PRINT_SUPPLIES",
  warnings: [],
  ...overrides,
});

/** Bảng kê hợp lệ: VPP 2 dòng (1 dòng chia 2 khoa, phần lẻ vào khoa đầu) + linh kiện 1 dòng. */
const validMeta = (overrides: Record<string, unknown> = {}) => {
  const lines = [
    line(),
    line({
      rowNumber: 6,
      rawDepartment: "Dược, Thu Phí",
      allocations: [
        { department: deptA, amount: 50001 },
        { department: deptB, amount: 50000 },
      ],
      quantity: 1,
      unitPrice: 100001,
      amount: 100001,
      group: "REPAIR",
    }),
    line({ section: "LINH_KIEN", rowNumber: 4, amount: 900000, unitPrice: 900000, quantity: 1, allocations: [{ department: deptB, amount: 900000 }], group: "PC_COMPONENTS" }),
  ];
  return {
    vendor,
    vendorName: "Cường Thịnh",
    year: 2026,
    month: 5,
    status: "DRAFT",
    sourceFileName: "Bang ke cong no Thang 05-2026.xlsx",
    sections: [
      { key: "VPP", sheetName: "Bảng kê VPP và sửa chữa", lineCount: 2, totalComputed: 400001, totalOriginal: 400001 },
      { key: "LINH_KIEN", sheetName: "Bảng kê linh kiện", lineCount: 1, totalComputed: 900000, totalOriginal: 900000 },
    ],
    totalAmount: 1300001,
    lines,
    ...overrides,
  };
};

const expect400 = (input: unknown, message: RegExp) => {
  try {
    parseStatementMeta(input);
  } catch (err: any) {
    expect(err.status).toBe(400);
    expect(err.message).toMatch(message);
    return;
  }
  throw new Error("parseStatementMeta không báo lỗi");
};

describe("parseStatementMeta", () => {
  it("bảng kê hợp lệ → trả meta đã chuẩn hoá (ObjectId, Date, mặc định)", () => {
    const meta = parseStatementMeta(validMeta());
    expect(meta.vendor).toBeInstanceOf(Types.ObjectId);
    expect(meta.lines[0].allocations[0].department).toBeInstanceOf(Types.ObjectId);
    expect(meta.lines[0].date).toBeInstanceOf(Date);
    expect(meta.lines).toHaveLength(3);
  });

  it("dòng chưa gán khoa (allocations rỗng) vẫn lưu được khi còn NHÁP", () => {
    const m = validMeta();
    (m.lines[0] as any).allocations = [];
    expect(() => parseStatementMeta(m)).not.toThrow();
  });

  it("sai khuôn → 400 chỉ rõ chỗ sai", () => {
    expect400({ ...validMeta(), month: 13 }, /month/);
    expect400({ ...validMeta(), vendor: "khong-phai-id" }, /vendor/);
    expect400({ ...validMeta(), status: "APPROVED" }, /status/);
    const m = validMeta();
    (m.lines[1] as any).group = "LA_LA";
    expect400(m, /lines\.1\.group/);
  });

  it("tiền không phải số nguyên đồng hoặc âm → 400", () => {
    const m = validMeta();
    (m.lines[0] as any).amount = 300000.5;
    expect400(m, /nguyên đồng/);
    const n = validMeta();
    (n.lines[0] as any).quantity = -1;
    expect400(n, /âm/);
  });

  it("tiền chia cho các khoa ≠ thành tiền → 400", () => {
    const m = validMeta();
    (m.lines[1] as any).allocations[1].amount = 49999;
    expect400(m, /tổng tiền chia/);
  });

  it("chia 2 lần cho cùng một khoa → 400", () => {
    const m = validMeta();
    (m.lines[1] as any).allocations[1].department = deptA;
    expect400(m, /cùng một khoa/);
  });

  it("số dòng / tổng tính của phần không khớp các dòng → 400", () => {
    const m = validMeta();
    (m.sections[0] as any).lineCount = 3;
    expect400(m, /khai 3 dòng/);
    const n = validMeta();
    (n.sections[1] as any).totalComputed = 1;
    (n.sections[1] as any).totalOriginal = 1;
    expect400(n, /tổng tính của phần LINH_KIEN/);
  });

  it("tổng các dòng ≠ tổng ghi trên PDF → 400 (lỗi chặn lưu, mục 3.3)", () => {
    const m = validMeta();
    (m.sections[0] as any).totalOriginal = 400000;
    expect400(m, /lệch tổng ở phần VPP/);
  });

  it("tổng cộng ≠ tổng các dòng → 400", () => {
    expect400({ ...validMeta(), totalAmount: 1 }, /tổng cộng/);
  });

  it("dòng thuộc phần không khai báo / phần khai 2 lần → 400", () => {
    const m = validMeta({ sections: [validMeta().sections[0]], totalAmount: 1300001 });
    expect400(m, /phần không có/);
    const n = validMeta();
    (n as any).sections = [n.sections[0], { ...n.sections[0] }];
    expect400(n, /khai báo 2 lần/);
  });

  it("XÁC NHẬN: thiếu người/thời điểm xác nhận → 400; còn dòng chưa gán khoa → 400; đủ → qua", () => {
    expect400(validMeta({ status: "CONFIRMED" }), /người và thời điểm/);

    const confirmed = { status: "CONFIRMED", confirmedBy: new Types.ObjectId().toString(), confirmedAt: "2026-06-01T08:00:00Z" };
    const m = validMeta(confirmed);
    (m.lines[2] as any).allocations = [];
    expect400(m, /dòng 3 chưa gán khoa/);

    expect(parseStatementMeta(validMeta(confirmed)).status).toBe("CONFIRMED");
  });
});
