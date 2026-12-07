import { describe, expect, it } from "vitest";
import type { PaperModel } from "@/types/document.types";
import { initPaperEditState, isPaperEditDirty, paperEditToMeta } from "../paperEdit";

const reportPaper: PaperModel = {
  kind: "report",
  headerLeft: { org: "BV", unit: "PHÒNG KHTH-VTTBYT" },
  headerRight: { national: "CHXHCN", motto: "ĐL" },
  title: "BIÊN BẢN",
  blocks: [
    { type: "line", text: "Hôm nay, ngày 01 tháng 01 năm 2026, tại …… gồm:", indent: 1, edit: { field: "location", prefix: "Hôm nay, ngày 01 tháng 01 năm 2026, tại ", suffix: " gồm:", value: "" } },
    { type: "line", text: "- ……", indent: 2, edit: { field: "participant", index: 0, prefix: "- ", suffix: "", value: { salutation: "", fullName: "", position: "" } } },
    { type: "line", text: "- …… tiến hành", indent: 2, edit: { field: "participant", index: 1, prefix: "- ", suffix: " tiến hành", value: { salutation: "", fullName: "", position: "" } } },
    { type: "line", text: "Tên thiết bị:", indent: 1 },
    { type: "line", text: "- Máy in Canon", indent: 2, edit: { field: "device", index: 0, prefix: "- ", value: "Máy in Canon" } },
    { type: "line", text: "Kết quả kiểm tra: Hết mực", indent: 1, edit: { field: "inspectionResult", prefix: "Kết quả kiểm tra: ", value: "Hết mực" } },
    { type: "line", text: "Hướng khắc phục: ……", indent: 1, edit: { field: "remedy", prefix: "Hướng khắc phục: ", value: "" } },
  ],
  signers: ["", "NGƯỜI KIỂM TRA"],
  signersBold: false,
};

const proposalPaper: PaperModel = {
  kind: "proposal",
  headerLeft: { org: "BV", unit: "PHÒNG TCKT" },
  headerRight: { national: "CHXHCN", motto: "ĐL" },
  title: "GIẤY ĐỀ XUẤT THAY MỰC",
  blocks: [
    { type: "line", text: "Phòng TCKT báo …", indent: 1, edit: { field: "reportingUnit", prefix: "", suffix: " báo phòng KHTH-VTTBYT …", value: "Phòng TCKT" } },
    { type: "table", headers: ["STT", "Tên thiết bị", "Số lượng", "Tình trạng"], editable: true, rows: [["1", "Máy in", "2", "Hết mực"], ["2", "Máy scan", "1", ""]] },
  ],
  signers: ["a", "b", "c"],
  signersBold: true,
};

describe("paperEdit — trạng thái ban đầu lấy đúng chữ đang in (DEV-128/FE-51)", () => {
  it("biên bản: địa điểm, người, thiết bị (kể cả lấy từ giấy đề xuất), kết quả, hướng khắc phục", () => {
    const s = initPaperEditState(reportPaper);
    expect(s.location).toBe("");
    expect(s.participants).toHaveLength(2);
    expect(s.devices.map((d) => d.name)).toEqual(["Máy in Canon"]);
    expect(s.inspectionResult).toBe("Hết mực");
    expect(s.remedy).toBe("");
  });

  it("giấy đề xuất: đơn vị báo và các dòng bảng với vị trí gốc", () => {
    const s = initPaperEditState(proposalPaper);
    expect(s.reportingUnit).toBe("Phòng TCKT");
    expect(s.rows.map((r) => [r.srcIndex, r.name, r.quantity, r.note])).toEqual([
      [0, "Máy in", "2", "Hết mực"],
      [1, "Máy scan", "1", ""],
    ]);
  });

  it("chưa sửa gì thì không bẩn; gõ vào một ô thì bẩn", () => {
    const initial = initPaperEditState(reportPaper);
    expect(isPaperEditDirty(initial, { ...initial })).toBe(false);
    expect(isPaperEditDirty(initial, { ...initial, location: "phòng X" })).toBe(true);
  });
});

describe("paperEditToMeta — biên bản", () => {
  const doc = {
    subType: "CHECK_DAMAGE" as const,
    meta: {
      inspectionResult: "Hết mực",
      repairResult: "UNREPAIRABLE",
      items: [{ description: "Drum 35A", quantity: 1, unitPrice: 220000, totalPrice: 220000 }],
      totalAmount: 220000,
    },
  };

  it("🔒 giữ linh kiện/chi phí và repairResult (bản giấy không in), chỉ đổi các ô đã gõ; người không tên bị bỏ", () => {
    const s = initPaperEditState(reportPaper);
    s.location = "phòng TCKT";
    s.participants[0] = { ...s.participants[0], salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên KHTH" };
    s.remedy = "Liên hệ công ty";
    const r = paperEditToMeta(doc, reportPaper, s);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.meta).toMatchObject({
      location: "phòng TCKT",
      participants: [{ salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên KHTH" }],
      inspectionResult: "Hết mực",
      remedy: "Liên hệ công ty",
      repairResult: "UNREPAIRABLE",
      totalAmount: 220000,
    });
    expect((r.meta.items as unknown[])).toHaveLength(1);
  });

  it("thiết bị đang lấy từ giấy đề xuất mà không sửa thì KHÔNG ghi vào biên bản; sửa tên thì ghi", () => {
    const untouched = paperEditToMeta(doc, reportPaper, initPaperEditState(reportPaper));
    expect(untouched.ok && "inspectedDevices" in untouched.meta).toBe(false);

    const s = initPaperEditState(reportPaper);
    s.devices[0] = { ...s.devices[0], name: "Máy in Canon LBP" };
    const edited = paperEditToMeta(doc, reportPaper, s);
    expect(edited.ok && edited.meta.inspectedDevices).toEqual(["Máy in Canon LBP"]);
  });

  it("biên bản đã có danh sách thiết bị riêng thì luôn giữ", () => {
    const own = { ...doc, meta: { ...doc.meta, inspectedDevices: ["Máy in Canon"] } };
    const r = paperEditToMeta(own, reportPaper, initPaperEditState(reportPaper));
    expect(r.ok && r.meta.inspectedDevices).toEqual(["Máy in Canon"]);
  });

  it("người có chức danh nhưng thiếu họ tên → báo lỗi (không mất chữ âm thầm); dòng trống hoàn toàn thì bỏ qua", () => {
    const s = initPaperEditState(reportPaper);
    s.participants[0] = { ...s.participants[0], position: "nhân viên KHTH" };
    expect(paperEditToMeta(doc, reportPaper, s)).toEqual({ ok: false, errors: ["Người 1: nhập họ tên"] });
  });

  it("xoá hết thiết bị thì không lưu inspectedDevices rỗng", () => {
    const s = initPaperEditState(reportPaper);
    s.devices = [];
    const r = paperEditToMeta(doc, reportPaper, s);
    expect(r.ok && "inspectedDevices" in r.meta).toBe(false);
  });
});

describe("paperEditToMeta — giấy đề xuất", () => {
  const doc = {
    subType: "PROPOSE_INK" as const,
    meta: {
      reportingUnit: "Phòng TCKT",
      items: [
        { deviceName: "Máy in", quantity: 2, unitPrice: 50000, totalPrice: 100000, note: "Hết mực" },
        { deviceName: "Máy scan", quantity: 1, unitPrice: 30000, totalPrice: 30000 },
      ],
      totalAmount: 130000,
    },
  };

  it("🔒 sửa ghi chú không làm mất đơn giá; dòng mới có đơn giá 0; tổng tiền tính lại", () => {
    const s = initPaperEditState(proposalPaper);
    s.rows[1] = { ...s.rows[1], note: "Kẹt giấy" };
    s.rows.push({ key: 99, srcIndex: null, name: "Chuột", quantity: "3", note: "" });
    const r = paperEditToMeta(doc, proposalPaper, s);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.meta.items).toEqual([
      { deviceName: "Máy in", quantity: 2, unitPrice: 50000, totalPrice: 100000, note: "Hết mực" },
      { deviceName: "Máy scan", quantity: 1, unitPrice: 30000, totalPrice: 30000, note: "Kẹt giấy" },
      { deviceName: "Chuột", quantity: 3, unitPrice: 0, totalPrice: 0 },
    ]);
    expect(r.meta.totalAmount).toBe(130000);
    expect(r.meta.reportingUnit).toBe("Phòng TCKT");
  });

  it("đơn vị đang in là tên khoa dự phòng (meta chưa có) mà không sửa thì không ghi vào meta; sửa thì ghi", () => {
    const noUnit = { ...doc, meta: { items: doc.meta.items } };
    const keep = paperEditToMeta(noUnit, proposalPaper, initPaperEditState(proposalPaper));
    expect(keep.ok && "reportingUnit" in keep.meta).toBe(false);

    const s = initPaperEditState(proposalPaper);
    s.reportingUnit = "Phòng Kế toán";
    const changed = paperEditToMeta(noUnit, proposalPaper, s);
    expect(changed.ok && changed.meta.reportingUnit).toBe("Phòng Kế toán");
  });

  it("xoá dòng đầu thì đơn giá của dòng sau vẫn đúng (theo vị trí gốc, không theo thứ tự mới)", () => {
    const s = initPaperEditState(proposalPaper);
    s.rows = s.rows.filter((r) => r.srcIndex !== 0);
    const r = paperEditToMeta(doc, proposalPaper, s);
    expect(r.ok && r.meta.items).toEqual([{ deviceName: "Máy scan", quantity: 1, unitPrice: 30000, totalPrice: 30000 }]);
  });

  it("dòng bỏ trống hoàn toàn thì bỏ qua; có ghi chú mà thiếu tên, số lượng sai, hoặc không còn thiết bị → báo lỗi", () => {
    const s = initPaperEditState(proposalPaper);
    s.rows.push({ key: 100, srcIndex: null, name: "", quantity: "1", note: "" });
    expect(paperEditToMeta(doc, proposalPaper, s).ok).toBe(true);

    const noName = initPaperEditState(proposalPaper);
    noName.rows.push({ key: 101, srcIndex: null, name: "", quantity: "1", note: "hỏng" });
    expect(paperEditToMeta(doc, proposalPaper, noName)).toEqual({ ok: false, errors: ["Dòng 3: nhập tên thiết bị"] });

    const badQty = initPaperEditState(proposalPaper);
    badQty.rows[0] = { ...badQty.rows[0], quantity: "0" };
    expect(paperEditToMeta(doc, proposalPaper, badQty)).toEqual({ ok: false, errors: ["Dòng 1: số lượng phải từ 1 trở lên"] });

    const none = initPaperEditState(proposalPaper);
    none.rows = [];
    expect(paperEditToMeta(doc, proposalPaper, none)).toEqual({ ok: false, errors: ["Cần ít nhất 1 thiết bị"] });
  });
});

describe("paperEdit — Họ và tên người sử dụng (DEV-135/FE-55)", () => {
  const withUserLine: PaperModel = {
    ...reportPaper,
    blocks: [
      ...reportPaper.blocks,
      { type: "line", text: "Họ và tên người sử dụng: ……", indent: 1, edit: { field: "deviceUser", prefix: "Họ và tên người sử dụng: ", value: "" } },
    ],
  };
  const doc = { subType: "CHECK_DAMAGE" as const, meta: { inspectionResult: "Hết mực", deviceUser: "Người cũ" } };

  it("biên bản của khoa: đọc ô người sử dụng từ bản giấy, gõ vào thì lưu; sửa là 'đã thay đổi'", () => {
    const s = initPaperEditState(withUserLine);
    expect(s.deviceUser).toBe("");
    const initial = initPaperEditState(withUserLine);
    s.deviceUser = "Mai Nhã Uyên";
    expect(isPaperEditDirty(initial, s)).toBe(true);
    const r = paperEditToMeta(doc, withUserLine, s);
    expect(r.ok && r.meta.deviceUser).toBe("Mai Nhã Uyên");
  });

  it("🔒 biên bản của Phòng KHTH-VTTBYT (bản giấy không có dòng này): giữ nguyên deviceUser đang lưu, không xoá", () => {
    const r = paperEditToMeta(doc, reportPaper, initPaperEditState(reportPaper));
    expect(r.ok && r.meta.deviceUser).toBe("Người cũ");
  });
});
