/**
 * DEV-130 (đợt 2, 2026-12-04) — E2E: script seed dữ liệu nền bảng kê công nợ
 * (`seedSupplierStatementData`, CLI `scripts/seed-supplier-statement.ts`) trên MongoDB in-memory
 * giả lập DB CŨ: catalog chưa có 4 quyền `SUPPLIER_STATEMENT_*` (DEV-133 đợt 6 thêm RECONCILE), có khoa chưa từng có trường `aliases`,
 * có khoa đang giữ sẵn 1 tên mà bảng seed muốn gán cho khoa khác.
 * Kiểm: xem trước không ghi gì; --apply ghi đúng; chạy lại không đổi gì; không cướp tên của khoa khác;
 * quyền chỉ vào đúng ADMIN/IT/PHONG_VAT_TU_TTB.
 */
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import { seedRbac, seedDepartments } from "./seedTestData";
import Department from "../../models/departments/department.model";
import { Permission } from "../../models/rbac/permission.model";
import { Role } from "../../models/rbac/role.model";
import { Vendor } from "../../models/vendors/vendor.model";
import { seedSupplierStatementData } from "../../services/documents/supplierStatementSeed";

// DEV-133 đợt 6: thêm SUPPLIER_STATEMENT_RECONCILE (đối chiếu) vào cùng bộ seed.
const NEW_PERMS = [
  "SUPPLIER_STATEMENT_VIEW",
  "SUPPLIER_STATEMENT_IMPORT",
  "SUPPLIER_STATEMENT_UPDATE",
  "SUPPLIER_STATEMENT_RECONCILE",
];

describe("E2E — Seed dữ liệu nền bảng kê công nợ (DEV-130 đợt 2)", () => {
  let deptA: string;

  const roleHas = async (roleName: string) => {
    const role = await Role.findOne({ name: roleName }).populate("permissions", "name").lean();
    const names = new Set(((role?.permissions as any[]) ?? []).map((p) => p.name));
    return NEW_PERMS.filter((n) => names.has(n));
  };

  beforeAll(async () => {
    await startE2EDatabase();
    await seedRbac();
    ({ deptA } = await seedDepartments());

    // Giả lập DB cũ: catalog + role chưa có 3 quyền mới (seedRbac dựng theo code hiện tại nên đã có).
    const stale = await Permission.find({ name: { $in: NEW_PERMS } }).select("_id").lean();
    expect(stale).toHaveLength(NEW_PERMS.length);
    await Permission.deleteMany({ name: { $in: NEW_PERMS } });
    await Role.updateMany({}, { $pull: { permissions: { $in: stale.map((p) => p._id) } } });

    // Khoa thật theo mã DB dev (chỉ vài khoa — các mã còn lại phải được báo "không tìm thấy").
    await Department.create([
      { code: "KD", name: "Khoa Dược" },
      { code: "PTCKT", name: "Phòng Tài chính Kế toán", aliases: ["BHYT"] }, // có sẵn 1 tên trùng bảng seed
      { code: "KNTM - LH", name: "Khoa Nội tim mạch – Lão học" },
    ]);
    // Khoa cũ chưa từng có trường `aliases` (ghi thẳng collection, bỏ qua default của Mongoose).
    await Department.collection.insertOne({ code: "OLD", name: "Khoa cũ", isActive: true, createdAt: new Date() });
    await Department.collection.updateMany({ code: { $in: ["KHOA-A", "KHOA-B"] } }, { $unset: { aliases: "" } });
    // Khoa A đang giữ "Dược" → bảng seed muốn gán "Dược" cho KD: phải bỏ qua + báo lại.
    await Department.collection.updateOne({ code: "KHOA-A" }, { $set: { aliases: ["dược"] } });
  }, 90_000);

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("xem trước (apply: false): báo đúng việc sẽ làm, KHÔNG ghi gì", async () => {
    const r = await seedSupplierStatementData({ apply: false });

    expect(r.permissionsCreated.sort()).toEqual([...NEW_PERMS].sort());
    expect(r.roles.map((x) => [x.name, x.found, x.added.length])).toEqual([
      ["ADMIN", true, NEW_PERMS.length],
      ["IT", true, NEW_PERMS.length],
      ["PHONG_VAT_TU_TTB", true, NEW_PERMS.length],
    ]);
    expect(r.aliasesBackfilled).toBe(2); // OLD + KHOA-B (KHOA-A đã có mảng)
    const kd = r.departments.find((d) => d.code === "KD")!;
    expect(kd.found).toBe(true);
    expect(kd.added).toContain("Đông Y");
    expect(kd.added).not.toContain("Dược");
    expect(kd.conflicts).toEqual([{ alias: "Dược", heldBy: "KHOA-A" }]);
    expect(r.departments.find((d) => d.code === "PTCKT")!.alreadyHad).toEqual(["BHYT"]);
    expect(r.departments.find((d) => d.code === "KNTH")!.found).toBe(false);
    expect(r.vendor.status).toBe("created");

    // Không ghi gì.
    expect(await Permission.countDocuments({ name: { $in: NEW_PERMS } })).toBe(0);
    expect(await roleHas("IT")).toEqual([]);
    expect(await Department.collection.countDocuments({ aliases: { $exists: false } })).toBe(2);
    expect((await Department.findOne({ code: "KD" }).lean())?.aliases).toEqual([]);
    expect(await Vendor.countDocuments({})).toBe(0);
  });

  it("--apply: tạo quyền, gán đúng 3 role, backfill [], thêm tên gọi khác, tạo nhà cung cấp", async () => {
    const r = await seedSupplierStatementData({ apply: true });
    expect(r.permissionsCreated).toHaveLength(NEW_PERMS.length);

    const perms = await Permission.find({ name: { $in: NEW_PERMS } }).lean();
    expect(perms).toHaveLength(NEW_PERMS.length);
    expect(perms.every((p) => p.resource === "SUPPLIER_STATEMENT")).toBe(true);

    for (const role of ["ADMIN", "IT", "PHONG_VAT_TU_TTB"]) expect((await roleHas(role)).sort()).toEqual([...NEW_PERMS].sort());
    for (const role of ["USER", "TRUONG_KHOA", "DIEU_DUONG_TRUONG", "BAN_GIAM_DOC"]) expect(await roleHas(role)).toEqual([]);

    expect(await Department.collection.countDocuments({ aliases: { $exists: false } })).toBe(0);
    expect((await Department.collection.findOne({ code: "OLD" }))?.aliases).toEqual([]);

    const kd = (await Department.findOne({ code: "KD" }).lean())!;
    expect(kd.aliases).toEqual(["Đông Y", "Dược lẻ", "Kho chính", "Kho lẻ", "HC Dược", "Dược Kho chính", "Kế toán Dược"]);
    expect((await Department.findById(deptA).lean())?.aliases).toEqual(["dược"]); // không bị cướp

    const ptckt = (await Department.findOne({ code: "PTCKT" }).lean())!;
    expect(ptckt.aliases?.[0]).toBe("BHYT"); // giữ tên có sẵn, chỉ cộng thêm
    expect(ptckt.aliases).toEqual(expect.arrayContaining(["Kế toán", "TCKT", "Thu phí", "BHXH"]));

    const vendors = await Vendor.find({}).lean();
    expect(vendors).toHaveLength(1);
    expect(vendors[0]).toMatchObject({ name: "Công ty TNHH TMDV Công Nghệ Kỹ Thuật Cường Thịnh", address: "117B/17 Hoàng Văn Thụ, Nha Trang" });
  });

  it("chạy --apply lần 2: không đổi gì (an toàn chạy nhiều lần)", async () => {
    const kdBefore = (await Department.findOne({ code: "KD" }).lean())?.aliases;
    const r = await seedSupplierStatementData({ apply: true });

    expect(r.permissionsCreated).toEqual([]);
    expect(r.roles.every((x) => x.added.length === 0)).toBe(true);
    expect(r.aliasesBackfilled).toBe(0);
    expect(r.departments.every((d) => d.added.length === 0)).toBe(true);
    expect(r.vendor.status).toBe("exists");

    expect(await Permission.countDocuments({ name: { $in: NEW_PERMS } })).toBe(NEW_PERMS.length);
    expect((await Department.findOne({ code: "KD" }).lean())?.aliases).toEqual(kdBefore);
    expect(await Vendor.countDocuments({})).toBe(1);
  });

  it("nhà cung cấp đã được nhập tay (tên khác chút) → nhận ra, không tạo trùng", async () => {
    await Vendor.deleteMany({});
    await Vendor.create({ name: "Cty Cường Thịnh (nhập tay)" });
    const r = await seedSupplierStatementData({ apply: true });
    expect(r.vendor).toEqual({ status: "exists", names: ["Cty Cường Thịnh (nhập tay)"] });
    expect(await Vendor.countDocuments({})).toBe(1);
  });
});
