import {
  buildDepartmentAliasIndex,
  classifyItemGroup,
  resolveDepartments,
  splitAmountEvenly,
  splitRawDepartments,
} from "../supplierStatementRules";

const index = buildDepartmentAliasIndex([
  { id: "ngth", code: "NGTH", aliases: ["Ngoại tổng hợp", "Chỉnh hình"] },
  { id: "ptchc", code: "PTCHC", aliases: ["Nhà xe", "HL T1", "HLT1", "Tổ chức (Kim)"] },
  { id: "kd", code: "KD", aliases: ["Dược", "Kho chính"] },
  { id: "knth", code: "KNTH", aliases: ["YHCT", "YCHT", "Thang máy YHCT"] },
  { id: "a", code: "A", aliases: ["Trùng tên"] },
  { id: "b", code: "B", aliases: ["trùng  TÊN"] },
]);

describe("splitAmountEvenly (DEV-130 mục 3.2)", () => {
  it("chia đến đồng, phần lẻ cộng vào khoa đầu tiên", () => {
    expect(splitAmountEvenly(100, 3)).toEqual([34, 33, 33]);
    expect(splitAmountEvenly(1_000_000, 4)).toEqual([250_000, 250_000, 250_000, 250_000]);
    expect(splitAmountEvenly(800_000, 2)).toEqual([400_000, 400_000]);
    expect(splitAmountEvenly(50_000, 1)).toEqual([50_000]);
    expect(splitAmountEvenly(0, 3)).toEqual([0, 0, 0]);
  });

  it("tổng các phần luôn bằng thành tiền gốc", () => {
    for (const [amount, parts] of [[999_999, 7], [1, 3], [10, 4], [123_457, 5]]) {
      expect(splitAmountEvenly(amount, parts).reduce((a, b) => a + b, 0)).toBe(amount);
    }
  });

  it("từ chối đầu vào sai", () => {
    expect(() => splitAmountEvenly(10.5, 2)).toThrow();
    expect(() => splitAmountEvenly(-1, 2)).toThrow();
    expect(() => splitAmountEvenly(10, 0)).toThrow();
  });
});

describe("resolveDepartments (DEV-130 mục 3.1, 3.2)", () => {
  it("tách theo dấu phẩy, bỏ khoảng trắng thừa, không phân biệt hoa/thường", () => {
    expect(splitRawDepartments("  Chỉnh hình ,  nhà   xe,, HL T1 ")).toEqual(["Chỉnh hình", "nhà xe", "HL T1"]);
    expect(resolveDepartments("DƯỢC", index).departmentIds).toEqual(["kd"]);
  });

  it("nhiều tên → các khoa KHÁC NHAU, 2 tên cùng 1 khoa tính 1 lần, giữ thứ tự xuất hiện", () => {
    expect(resolveDepartments("Chỉnh hình, nhà xe, HL T1", index).departmentIds).toEqual(["ngth", "ptchc"]);
    expect(resolveDepartments("HLT1, Dược, Thang máy YHCT", index).departmentIds).toEqual(["ptchc", "kd", "knth"]);
  });

  it('"YCHT" (viết nhầm) cùng khoa với "YHCT"', () => {
    expect(resolveDepartments("YCHT", index).departmentIds).toEqual(["knth"]);
    expect(resolveDepartments("YCHT, YHCT", index).departmentIds).toEqual(["knth"]);
  });

  it("một phần không nhận ra → báo phần đó (cả dòng sẽ chưa gán)", () => {
    const r = resolveDepartments("Dược, Phòng lạ", index);
    expect(r.unmatched).toEqual(["Phòng lạ"]);
    expect(r.departmentIds).toEqual(["kd"]);
  });

  it("tên đang thuộc 2 khoa → ambiguous, không tự chọn", () => {
    const r = resolveDepartments("trùng tên", index);
    expect(r.ambiguous).toEqual(["trùng tên"]);
    expect(r.departmentIds).toEqual([]);
  });

  it("tên trống → không khoa, không phần lạ", () => {
    expect(resolveDepartments("", index)).toEqual({ departmentIds: [], unmatched: [], ambiguous: [] });
  });
});

describe("classifyItemGroup (DEV-130 mục 3.5)", () => {
  const cases: Array<[string, string]> = [
    ["Hộp mực in 12A", "PRINT_SUPPLIES"],
    ["Rulô sấy máy in", "PRINT_SUPPLIES"],
    ["Trục từ", "PRINT_SUPPLIES"],
    ["Bo nguồn máy in", "PRINT_SUPPLIES"],
    ["Sửa chữa máy in", "REPAIR"],
    ["Sửa Bo nguồn máy in", "REPAIR"],
    ["Sửa chữa camera", "REPAIR"],
    ["Sửa mạng, làm gọn dây", "REPAIR"],
    ["Cable mạng", "NETWORK_ELECTRICAL"],
    ["Cable Vga 3m", "NETWORK_ELECTRICAL"],
    ["Công thi công", "NETWORK_ELECTRICAL"],
    ["Đầu UTP 6e", "NETWORK_ELECTRICAL"],
    ["Ổ cắm điện", "NETWORK_ELECTRICAL"],
    ["Dây nguồn", "NETWORK_ELECTRICAL"],
    ["Chuyển camera", "CAMERA_PHONE"],
    ["Cable điện thoại", "CAMERA_PHONE"],
    ["Mainboard H110", "PC_COMPONENTS"],
    ["Cạc màn hình Asus 6GB", "PC_COMPONENTS"],
    ["Ram 8Gb-3200", "PC_COMPONENTS"],
    ["SSD 256Gb", "PC_COMPONENTS"],
    ["Ổ cứng Seagate 1TB", "PC_COMPONENTS"],
    ["Nguồn CM 650W", "PC_COMPONENTS"],
    ["Màn hình LCD LG 22\"", "PERIPHERALS"],
    ["Chuột Logitech B100", "PERIPHERALS"],
    ["Switch 8p 1000", "PERIPHERALS"],
    ["Thẻ từ", "OTHER"],
    ["Ray trượt", "OTHER"],
  ];
  it.each(cases)("%s → %s", (description, group) => {
    expect(classifyItemGroup(description)).toBe(group);
  });

  it("không phân biệt dấu/hoa thường; từ ngắn phải khớp nguyên từ", () => {
    expect(classifyItemGroup("HOP MUC 12A")).toBe("PRINT_SUPPLIES");
    expect(classifyItemGroup("Trạm sạc")).toBe("OTHER"); // "ram" không khớp bên trong "trạm"
  });
});
