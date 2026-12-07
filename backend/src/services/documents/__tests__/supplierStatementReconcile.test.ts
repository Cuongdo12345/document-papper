// DEV-133 đợt 6 — phần ghép thuần của đối chiếu bảng kê ↔ giấy tờ.
import {
  documentDayNumber,
  lineDayNumber,
  lineKindOf,
  nameSimilarity,
  reconcileStatement,
  scoreCandidate,
  type ReconcileDocument,
  type ReconcilePart,
} from "../supplierStatementReconcile";

const DAY = lineDayNumber(new Date(Date.UTC(2026, 9, 6))); // 06/10/2026

const part = (over: Partial<ReconcilePart> & { key: string }): ReconcilePart => ({
  lineId: over.key,
  department: "KD",
  day: DAY,
  description: "Mực sạc",
  quantity: 2,
  amount: 240_000,
  kind: "INK_REFILL",
  ...over,
});

const doc = (over: Partial<ReconcileDocument> & { id: string }): ReconcileDocument => ({
  department: "KD",
  subType: "PROPOSE_INK",
  day: DAY,
  amount: 240_000,
  names: ["Máy in", "Sạc mực"],
  quantities: [2],
  referenceTo: [],
  ...over,
});

const run = (parts: ReconcilePart[], docs: ReconcileDocument[], opts: { suggest?: boolean; month?: string[] } = {}) =>
  reconcileStatement({
    parts,
    documents: docs,
    monthDocumentIds: new Set(opts.month ?? docs.map((d) => d.id)),
    windowDays: 3,
    suggest: opts.suggest ?? true,
  });

describe("lineKindOf — quy tắc 4.2bis", () => {
  it.each([
    ["VPP", "PRINT_SUPPLIES", "Mực sạc", "INK_REFILL"],
    ["VPP", "PRINT_SUPPLIES", "Nạp mực máy in", "INK_REFILL"],
    ["VPP", "PRINT_SUPPLIES", "Drum 35A", "INK_PART"],
    ["LINH_KIEN", "PRINT_SUPPLIES", "Hộp mực 12A", "INK_PART"],
    ["LINH_KIEN", "PC_COMPONENTS", "RAM 8GB", "REPAIR_PART"],
    ["LINH_KIEN", "PERIPHERALS", "Chuột B100", "REPAIR_PART"],
    ["VPP", "REPAIR", "Sửa kẹt giấy máy in", "REPAIR_SERVICE"],
    ["VPP", "NETWORK_ELECTRICAL", "Nẹp 2F", "PROCUREMENT"],
    ["VPP", "OTHER", "Máy chấm công", "PROCUREMENT"],
  ])("%s / %s / %s → %s", (section, group, desc, kind) => {
    expect(lineKindOf(section, group, desc)).toBe(kind);
  });
});

describe("ngày", () => {
  it("giấy tạo 23:30 giờ VN ngày 05 vẫn là ngày 05 (không trôi sang ngày khác)", () => {
    const vnLate = new Date(Date.UTC(2026, 9, 5, 16, 30)); // 23:30 05/10 giờ VN
    expect(documentDayNumber(vnLate)).toBe(DAY - 1);
    expect(documentDayNumber(new Date(Date.UTC(2026, 9, 6)))).toBe(DAY); // giấy tạo từ bảng kê: 00:00 UTC
  });
});

describe("scoreCandidate", () => {
  it("khác khoa / sai loại / quá cửa sổ ngày → không ghép", () => {
    const p = part({ key: "a" });
    expect(scoreCandidate(p, doc({ id: "1", department: "PTCKT" }), 240_000, 3)).toBeNull();
    expect(scoreCandidate(p, doc({ id: "1", subType: "PROPOSE_REPAIR" }), 240_000, 3)).toBeNull();
    expect(scoreCandidate(p, doc({ id: "1", day: DAY + 4 }), 240_000, 3)).toBeNull();
    expect(scoreCandidate(p, doc({ id: "1", day: DAY + 3 }), 240_000, 3)).not.toBeNull();
  });

  it("giấy đã đủ tiền → không ghép thêm; tiền bằng + ngày gần điểm cao hơn", () => {
    const p = part({ key: "a" });
    expect(scoreCandidate(p, doc({ id: "1" }), 0, 3)).toBeNull();
    // Dòng 0 đồng (giá gộp vào dòng khác) vẫn ghép được vào giấy đã đủ tiền.
    expect(scoreCandidate(part({ key: "z", amount: 0 }), doc({ id: "1" }), 0, 3)).not.toBeNull();
    const exact = scoreCandidate(p, doc({ id: "1" }), 240_000, 3)!;
    const far = scoreCandidate(p, doc({ id: "2", day: DAY + 2 }), 240_000, 3)!;
    const bigger = scoreCandidate(p, doc({ id: "3", amount: 500_000 }), 500_000, 3)!;
    expect(exact).toBeGreaterThan(far);
    expect(exact).toBeGreaterThan(bigger);
  });

  it("so tên không phụ thuộc dấu, thứ tự từ ('Mực sạc' ↔ 'Sạc mực')", () => {
    expect(nameSimilarity("Mực sạc", ["Sạc mực khám 1"])).toBe(1);
    expect(nameSimilarity("Drum 35A", ["Máy in"])).toBe(0);
  });
});

describe("reconcileStatement", () => {
  it("1 dòng ↔ 1 giấy cùng tiền → Khớp (gợi ý)", () => {
    const r = run([part({ key: "a" })], [doc({ id: "1" })]);
    expect(r.assignments.get("a")).toEqual({ documents: ["1"], origin: "SUGGESTED" });
    expect(r.groups).toEqual([
      expect.objectContaining({ status: "MATCHED", partKeys: ["a"], documentIds: ["1"], statementAmount: 240_000, documentAmount: 240_000, difference: 0 }),
    ]);
  });

  it("nhiều dòng ↔ 1 giấy (giấy sạc mực 3 phòng) → 1 nhóm, khớp tổng", () => {
    const parts = [part({ key: "a", amount: 120_000 }), part({ key: "b", amount: 120_000 }), part({ key: "c", amount: 120_000 })];
    const r = run(parts, [doc({ id: "1", amount: 360_000 })]);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ status: "MATCHED", statementAmount: 360_000, documentAmount: 360_000 });
  });

  it("giấy đủ tiền thì dòng thứ 2 không bị nhồi vào: 'Dòng không có giấy'", () => {
    const r = run([part({ key: "a" }), part({ key: "b", day: DAY + 1 })], [doc({ id: "1" })]);
    expect(r.groups.map((g) => g.status).sort()).toEqual(["LINE_ONLY", "MATCHED"]);
    expect(r.assignments.get("b")).toEqual({ documents: [], origin: null });
  });

  it("lệch tiền → 'Khớp lệch tiền' với chênh = bảng kê − giấy", () => {
    const r = run([part({ key: "a", amount: 260_000 })], [doc({ id: "1", amount: 240_000 })]);
    expect(r.groups[0]).toMatchObject({ status: "AMOUNT_MISMATCH", difference: 20_000 });
  });

  it("giấy trong tháng không ghép với dòng nào → 'Giấy không có dòng'; giấy ngoài tháng không báo", () => {
    const r = run([], [doc({ id: "1" }), doc({ id: "2", day: DAY + 40 })], { month: ["1"] });
    expect(r.groups).toEqual([expect.objectContaining({ status: "DOCUMENT_ONLY", documentIds: ["1"], difference: -240_000 })]);
  });

  it("linh kiện máy in → biên bản xác nhận, kéo theo giấy đề xuất mà biên bản tham chiếu", () => {
    const parts = [part({ key: "refill" }), part({ key: "drum", description: "Drum 35A", quantity: 1, amount: 220_000, kind: "INK_PART" })];
    const docs = [doc({ id: "P" }), doc({ id: "R", subType: "CONFIRM_STATUS", amount: 220_000, names: ["Drum 35A"], quantities: [1], referenceTo: ["P"] })];
    const r = run(parts, docs);
    expect(r.assignments.get("drum")!.documents).toEqual(["R", "P"]);
    expect(r.assignments.get("refill")!.documents).toEqual(["P"]);
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ status: "MATCHED", statementAmount: 460_000, documentAmount: 460_000 });
  });

  it("giấy sửa chữa giá 0: chỉ xét có/không, không báo lệch tiền", () => {
    const r = run(
      [part({ key: "a", description: "Sửa kẹt giấy", kind: "REPAIR_SERVICE", amount: 250_000, quantity: 1 })],
      [doc({ id: "1", subType: "PROPOSE_REPAIR", amount: 0, names: ["Máy in"] })],
    );
    expect(r.groups[0].status).toBe("MATCHED");
    expect(r.groups[0].difference).toBe(250_000);
  });

  it("liên kết đã lưu giữ nguyên; MANUAL [] = xác nhận không có giấy (không gợi ý); giấy đã xoá bị bỏ khỏi liên kết", () => {
    const parts = [
      part({ key: "a", persisted: { origin: "GENERATED", documents: ["1"] } }),
      part({ key: "b", persisted: { origin: "MANUAL", documents: [] } }),
      part({ key: "c", persisted: { origin: "MANUAL", documents: ["gone"] } }),
    ];
    const r = run(parts, [doc({ id: "1" }), doc({ id: "2" })]);
    expect(r.assignments.get("a")).toEqual({ documents: ["1"], origin: "GENERATED" });
    expect(r.assignments.get("b")).toEqual({ documents: [], origin: "MANUAL" });
    expect(r.assignments.get("c")).toEqual({ documents: [], origin: "MANUAL" });
    expect(r.groups.find((g) => g.documentIds.includes("2"))!.status).toBe("DOCUMENT_ONLY");
  });

  it("đã chốt (suggest: false): không gợi ý thêm", () => {
    const r = run([part({ key: "a" })], [doc({ id: "1" })], { suggest: false });
    expect(r.assignments.get("a")).toEqual({ documents: [], origin: null });
    expect(r.groups.map((g) => g.status).sort()).toEqual(["DOCUMENT_ONLY", "LINE_ONLY"]);
  });

  it("chọn giấy tiền bằng trước giấy tiền lớn hơn khi cùng ngày", () => {
    const r = run([part({ key: "a" })], [doc({ id: "big", amount: 900_000 }), doc({ id: "exact" })]);
    expect(r.assignments.get("a")!.documents).toEqual(["exact"]);
  });
});
