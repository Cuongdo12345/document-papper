/**
 * DEV-145 (2026-12-11) — E2E (MongoDB in-memory): gán chữ ký thư viện vào CÁC GIẤY ĐỀ XUẤT ĐÃ CÓ
 * (`signatureBackfill.service`). Luật: chỉ gán khi khoa có đúng 1 chữ ký cho ô; nhiều chữ ký → bỏ qua; không ghi đè ô đã có;
 * xem trước không ghi; chạy lại không đổi; gỡ đúng ô gán hàng loạt; không đổi `updatedAt`; ghi nhật ký.
 */
import crypto from "crypto";
import { Types } from "mongoose";
import { startE2EDatabase, stopE2EDatabase } from "./setup";
import Department from "../../models/departments/department.model";
import UserAudit from "../../models/users/userAudit.model";
import { Document, DocumentCategory, DocumentSubType } from "../../models/documents/document.model";
import { Signature } from "../../models/signatures/signature.model";
import { backfillDocumentSignatures, undoSignatureBackfill } from "../../services/signatures/signatureBackfill.service";
import { loadPaperSignatureImages } from "../../services/signatures/signatures.service";
import { SignatureRole } from "../../shared/constants/signatureSlots";
import { seedRbac, seedUser } from "./seedTestData";

describe("E2E — Gán chữ ký hàng loạt cho giấy đề xuất đã có (DEV-145)", () => {
  let actor: Types.ObjectId;
  const dept: Record<string, Types.ObjectId> = {};
  const sig: Record<string, Types.ObjectId> = {};
  let counter = 0;

  const addSig = async (department: Types.ObjectId, role: SignatureRole, signerName: string, isActive = true) => {
    const image = Buffer.from(`png-${signerName}-${counter++}`);
    return Signature.create({
      department,
      role,
      signerName,
      image: { data: image, contentType: "image/png" },
      imageSha256: crypto.createHash("sha256").update(image).digest("hex"),
      width: 100,
      height: 40,
      imageBytes: image.length,
      isActive,
    });
  };

  const addDoc = (department: Types.ObjectId, extra: Record<string, unknown> = {}) =>
    Document.create({
      documentCode: `DX-${++counter}`,
      category: DocumentCategory.PROPOSAL,
      subType: DocumentSubType.PROPOSE_INK,
      title: `Đề xuất ${counter}`,
      department,
      meta: { items: [] },
      ...extra,
    });

  const signaturesOf = async (id: Types.ObjectId) => ((await Document.findById(id).lean())?.meta as any)?.signatures ?? {};

  beforeAll(async () => {
    await startE2EDatabase();
    const roleIds = await seedRbac();
    actor = (await seedUser({ username: "backfill_admin", password: "Password123", fullName: "Người chạy", roleId: roleIds.ADMIN }))._id as Types.ObjectId;

    dept.one = (await Department.create({ code: "K-ONE", name: "Khoa một chữ ký" }))._id;
    dept.two = (await Department.create({ code: "K-TWO", name: "Khoa hai trưởng khoa" }))._id;
    dept.none = (await Department.create({ code: "K-NONE", name: "Khoa chưa có chữ ký" }))._id;
    dept.khth = (await Department.create({ code: "PKHTH - VTTBYT", name: "Phòng KHTH-VTTBYT" }))._id;
    dept.cntt = (await Department.create({ code: "CNTT", name: "Phòng CNTT" }))._id;

    sig.khth = (await addSig(dept.cntt, SignatureRole.KHTH, "Người KHTH"))._id;
    sig.oneHead = (await addSig(dept.one, SignatureRole.HEAD, "Trưởng khoa một"))._id;
    sig.onePrep = (await addSig(dept.one, SignatureRole.PREPARER, "Người lập một"))._id;
    await addSig(dept.one, SignatureRole.PREPARER, "Người lập đã ẩn", false); // đã ẩn: không tính là ứng viên
    sig.twoHeadA = (await addSig(dept.two, SignatureRole.HEAD, "Trưởng khoa A"))._id;
    sig.twoHeadB = (await addSig(dept.two, SignatureRole.HEAD, "Trưởng khoa B"))._id;
    sig.twoPrep = (await addSig(dept.two, SignatureRole.PREPARER, "Người lập hai"))._id;
    sig.khthPrep = (await addSig(dept.khth, SignatureRole.PREPARER, "Người lập KHTH"))._id;
    await addSig(dept.khth, SignatureRole.HEAD, "Trưởng phòng KHTH (không có ô trên mẫu KHTH)");
  });

  afterAll(async () => {
    await stopE2EDatabase();
  });

  it("xem trước: báo đúng số liệu nhưng KHÔNG ghi gì (giấy, nhật ký)", async () => {
    const d1 = await addDoc(dept.one);
    const before = await UserAudit.countDocuments({ action: "SIGNATURE_ATTACH" });

    const report = await backfillDocumentSignatures({ apply: false, actorUserId: actor });

    expect(report.apply).toBe(false);
    expect(report.changedDocuments).toBeGreaterThan(0);
    expect(await signaturesOf(d1._id)).toEqual({});
    expect(await UserAudit.countDocuments({ action: "SIGNATURE_ATTACH" })).toBe(before);
  });

  it("ghi thật: chỉ gán ô có đúng 1 ứng viên; nhiều chữ ký/không có chữ ký thì bỏ qua và báo lại", async () => {
    const dOne = await addDoc(dept.one);
    const dTwo = await addDoc(dept.two);
    const dNone = await addDoc(dept.none);
    const dKhth = await addDoc(dept.khth);

    const report = await backfillDocumentSignatures({ apply: true, actorUserId: actor });
    expect(report.apply).toBe(true);

    // Khoa 1 chữ ký mỗi ô: đủ 3 ô (khth lấy từ phòng in kiểu KHTH, head/preparer của khoa; chữ ký đã ẩn không làm "nhiều ứng viên").
    const one = await signaturesOf(dOne._id);
    expect(String(one.khth.signatureId)).toBe(String(sig.khth));
    expect(String(one.head.signatureId)).toBe(String(sig.oneHead));
    expect(String(one.preparer.signatureId)).toBe(String(sig.onePrep));
    expect(one.head).toMatchObject({ source: "backfill", attachedBy: String(actor) });

    // Khoa 2 trưởng khoa: bỏ qua ô head, vẫn gán khth + preparer.
    const two = await signaturesOf(dTwo._id);
    expect(two.head).toBeUndefined();
    expect(String(two.preparer.signatureId)).toBe(String(sig.twoPrep));
    expect(String(two.khth.signatureId)).toBe(String(sig.khth));
    const twoRow = report.departments.find((d) => d.departmentCode === "K-TWO")!;
    expect(twoRow.ambiguous.head).toMatchObject({ signers: expect.arrayContaining(["Trưởng khoa A", "Trưởng khoa B"]) });
    expect(twoRow.ambiguous.head!.documents).toBeGreaterThanOrEqual(1);

    // Khoa chưa có chữ ký: chỉ ô khth (dùng chung), không có head/preparer.
    const none = await signaturesOf(dNone._id);
    expect(Object.keys(none)).toEqual(["khth"]);
    expect(report.departments.find((d) => d.departmentCode === "K-NONE")!.noSignature.preparer).toBeGreaterThanOrEqual(1);

    // Khoa in kiểu KHTH: mẫu chỉ có khth + preparer (không có ô head dù thư viện có chữ ký head của phòng này).
    const khth = await signaturesOf(dKhth._id);
    expect(Object.keys(khth).sort()).toEqual(["khth", "preparer"]);
    expect(String(khth.preparer.signatureId)).toBe(String(sig.khthPrep));
  });

  it("không ghi đè ô đã có chữ ký (kể cả người dùng chọn tay), không đổi updatedAt, ghi nhật ký từng ô", async () => {
    const manual = { signatureId: String(sig.twoHeadA), attachedBy: "someone", attachedAt: "2026-01-01T00:00:00.000Z" };
    const d = await addDoc(dept.one, { meta: { items: [], signatures: { head: manual } } });
    const updatedAtBefore = (await Document.findById(d._id).lean())!.updatedAt;
    const auditBefore = await UserAudit.countDocuments({ action: "SIGNATURE_ATTACH" });

    const report = await backfillDocumentSignatures({ apply: true, actorUserId: actor });

    const stored = await signaturesOf(d._id);
    expect(stored.head).toEqual(manual); // giữ nguyên
    expect(stored.preparer.source).toBe("backfill");
    expect((await Document.findById(d._id).lean())!.updatedAt).toEqual(updatedAtBefore);
    expect(report.alreadyHadSignature).toBeGreaterThanOrEqual(1);

    const audits = await UserAudit.find({ action: "SIGNATURE_ATTACH" }).sort({ createdAt: -1 }).lean();
    expect(audits.length).toBeGreaterThan(auditBefore);
    expect(String(audits[0].performedBy)).toBe(String(actor));
    expect(audits[0].note).toMatch(/\(gán hàng loạt cho giấy cũ\)$/);
    expect(audits.some((a) => a.note?.includes(`giấy ${(d as any).documentCode}`))).toBe(true);
  });

  it("chạy lại không đổi gì (idempotent)", async () => {
    const again = await backfillDocumentSignatures({ apply: true, actorUserId: actor });
    expect(again.changedDocuments).toBe(0);
    expect(again.attachedBySlot).toEqual({});
  });

  const addReport = (department: Types.ObjectId, subType: DocumentSubType, extra: Record<string, unknown> = {}) =>
    Document.create({
      documentCode: `BB-${++counter}`,
      category: DocumentCategory.REPORT,
      subType,
      title: "Biên bản",
      department,
      meta: { items: [] },
      ...extra,
    });

  it("biên bản (DEV-146): người sử dụng = chữ ký người lập của khoa, người kiểm tra = chữ ký KHTH, không có ô trưởng khoa", async () => {
    const one = await addReport(dept.one, DocumentSubType.CONFIRM_STATUS);
    const two = await addReport(dept.two, DocumentSubType.CHECK_DAMAGE);
    const none = await addReport(dept.none, DocumentSubType.CONFIRM_STATUS);
    const khthCheck = await addReport(dept.khth, DocumentSubType.CHECK_DAMAGE);
    const khthConfirm = await addReport(dept.khth, DocumentSubType.CONFIRM_STATUS); // mẫu KHTH "xác nhận": ô đầu để trống

    const report = await backfillDocumentSignatures({ apply: true, actorUserId: actor });
    expect(report.attachedBySlot.khth).toBeGreaterThanOrEqual(5);

    const sOne = await signaturesOf(one._id);
    expect(Object.keys(sOne).sort()).toEqual(["khth", "preparer"]);
    expect(String(sOne.preparer.signatureId)).toBe(String(sig.onePrep));
    expect(String(sOne.khth.signatureId)).toBe(String(sig.khth));
    expect(sOne.preparer.source).toBe("backfill");

    // Khoa có 2 trưởng khoa nhưng chỉ 1 người lập: biên bản vẫn gán đủ (ô trưởng khoa không có trên biên bản).
    const sTwo = await signaturesOf(two._id);
    expect(String(sTwo.preparer.signatureId)).toBe(String(sig.twoPrep));
    expect(sTwo.head).toBeUndefined();

    // Khoa chưa có chữ ký người lập: chỉ ô người kiểm tra.
    expect(Object.keys(await signaturesOf(none._id))).toEqual(["khth"]);

    // Phòng KHTH: biên bản kiểm tra hư hỏng có 2 ô, biên bản xác nhận chỉ còn ô người kiểm tra.
    expect(Object.keys(await signaturesOf(khthCheck._id)).sort()).toEqual(["khth", "preparer"]);
    expect(String((await signaturesOf(khthCheck._id)).preparer.signatureId)).toBe(String(sig.khthPrep));
    expect(Object.keys(await signaturesOf(khthConfirm._id))).toEqual(["khth"]);

    // In được: ảnh nạp đủ cho biên bản.
    const images = await loadPaperSignatureImages((await Document.findById(one._id).lean())!.meta);
    expect(Object.keys(images).sort()).toEqual(["khth", "preparer"]);
  });

  it("giấy đã xoá / loại không có mẫu giấy / chỉ định --slots: chỉ đúng phạm vi", async () => {
    const deleted = await addDoc(dept.two, { isActive: false });
    const manual = await addDoc(dept.one, { subType: DocumentSubType.MANUAL }); // không có mẫu giấy -> không có ô ký
    const report = await addReport(dept.one, DocumentSubType.CHECK_DAMAGE);
    const fresh = await addDoc(dept.one);

    const r = await backfillDocumentSignatures({ apply: true, actorUserId: actor, slots: ["preparer"] });

    expect(await signaturesOf(deleted._id)).toEqual({});
    expect(await signaturesOf(manual._id)).toEqual({});
    expect(Object.keys(await signaturesOf(report._id))).toEqual(["preparer"]);
    expect(Object.keys(await signaturesOf(fresh._id))).toEqual(["preparer"]);
    expect(r.attachedBySlot).toEqual({ preparer: expect.any(Number) });
  });

  it("ảnh gán hàng loạt in được lên bản giấy/PDF như chữ ký chọn tay", async () => {
    const d = await addDoc(dept.one);
    await backfillDocumentSignatures({ apply: true, actorUserId: actor });
    const images = await loadPaperSignatureImages((await Document.findById(d._id).lean())!.meta);
    expect(Object.keys(images).sort()).toEqual(["head", "khth", "preparer"]);
    expect(images.head!.signerName).toBe("Trưởng khoa một");
    expect(images.head!.dataUri).toMatch(/^data:image\/png;base64,/);
  });

  it("gỡ: xem trước không ghi; ghi thật chỉ gỡ ô gán hàng loạt, giữ ô chọn tay", async () => {
    const manual = { signatureId: String(sig.oneHead), attachedBy: "user", attachedAt: "2026-02-02T00:00:00.000Z" };
    const d = await addDoc(dept.one, { meta: { items: [], signatures: { head: manual } } });
    await backfillDocumentSignatures({ apply: true, actorUserId: actor });
    expect((await signaturesOf(d._id)).preparer.source).toBe("backfill");

    const preview = await undoSignatureBackfill({ apply: false, actorUserId: actor });
    expect(preview.documents).toBeGreaterThan(0);
    expect((await signaturesOf(d._id)).preparer).toBeDefined();

    const done = await undoSignatureBackfill({ apply: true, actorUserId: actor });
    expect(done.documents).toBeGreaterThan(0);
    expect(await signaturesOf(d._id)).toEqual({ head: manual });
    expect(await Document.countDocuments({ "meta.signatures.preparer.source": "backfill" })).toBe(0);

    const last = await UserAudit.findOne({ action: "SIGNATURE_ATTACH" }).sort({ createdAt: -1 }).lean();
    expect(last!.note).toMatch(/\(gỡ đợt gán hàng loạt\)$/);

    // Sau khi gỡ có thể gán lại.
    expect((await backfillDocumentSignatures({ apply: true, actorUserId: actor })).changedDocuments).toBeGreaterThan(0);
  });
});
