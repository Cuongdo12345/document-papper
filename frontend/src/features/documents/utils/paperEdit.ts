import type { Document, PaperModel } from "@/types/document.types";
import { formValuesToMeta, metaToFormValues, type MetaFormValues } from "@/features/documents/utils/documentMeta";

/**
 * [DEV-128/FE-51] Sửa trực tiếp trên bản giấy. Trạng thái chỉnh sửa lấy từ CHÚ THÍCH Ô ĐIỀN (`edit`) của `PaperModel`
 * (nên khớp đúng chữ đang in, kể cả tên thiết bị lấy từ giấy đề xuất), và được đổi về `meta` qua đúng
 * `formValuesToMeta` của form Sửa (giữ đơn giá, linh kiện/chi phí, `repairResult`… mà bản giấy không in).
 */

export interface PaperEditParticipant {
  key: number;
  salutation: string;
  fullName: string;
  position: string;
}

export interface PaperEditDevice {
  key: number;
  name: string;
}

export interface PaperEditRow {
  key: number;
  /** Vị trí dòng trong `meta.items` lúc mở (để giữ đơn giá); `null` = dòng mới thêm. */
  srcIndex: number | null;
  name: string;
  /** Giữ dạng chuỗi để gõ dở không bị ép số. */
  quantity: string;
  note: string;
}

export interface PaperEditState {
  location: string;
  participants: PaperEditParticipant[];
  devices: PaperEditDevice[];
  inspectionResult: string;
  remedy: string;
  /** [DEV-135] "Họ và tên người sử dụng" (chỉ có ở biên bản của khoa/phòng). */
  deviceUser: string;
  reportingUnit: string;
  rows: PaperEditRow[];
}

let nextKey = 1;
const newKey = () => nextKey++;

export const emptyParticipant = (): PaperEditParticipant => ({ key: newKey(), salutation: "", fullName: "", position: "" });
export const emptyDevice = (): PaperEditDevice => ({ key: newKey(), name: "" });
export const emptyRow = (): PaperEditRow => ({ key: newKey(), srcIndex: null, name: "", quantity: "1", note: "" });

/** Trạng thái ban đầu = đúng những gì đang in trên bản giấy. */
export function initPaperEditState(paper: PaperModel): PaperEditState {
  const state: PaperEditState = {
    location: "",
    participants: [],
    devices: [],
    inspectionResult: "",
    remedy: "",
    deviceUser: "",
    reportingUnit: "",
    rows: [],
  };
  for (const block of paper.blocks) {
    if (block.type === "table") {
      if (block.editable) {
        state.rows = block.rows.map((r, i) => ({ key: newKey(), srcIndex: i, name: r[1] ?? "", quantity: r[2] ?? "", note: r[3] ?? "" }));
      }
      continue;
    }
    const e = block.edit;
    if (!e) continue;
    switch (e.field) {
      case "location":
        state.location = e.value;
        break;
      case "participant":
        state.participants[e.index] = { key: newKey(), ...e.value };
        break;
      case "device":
        state.devices[e.index] = { key: newKey(), name: e.value };
        break;
      case "inspectionResult":
        state.inspectionResult = e.value;
        break;
      case "remedy":
        state.remedy = e.value;
        break;
      case "deviceUser":
        state.deviceUser = e.value;
        break;
      case "reportingUnit":
        state.reportingUnit = e.value;
        break;
    }
  }
  return state;
}

/** Dạng so sánh để biết đã sửa gì chưa (bỏ `key`). */
function snapshot(s: PaperEditState): string {
  return JSON.stringify({
    l: s.location,
    p: s.participants.map((p) => [p.salutation, p.fullName, p.position]),
    d: s.devices.map((d) => d.name),
    i: s.inspectionResult,
    r: s.remedy,
    v: s.deviceUser,
    u: s.reportingUnit,
    t: s.rows.map((r) => [r.srcIndex, r.name, r.quantity, r.note]),
  });
}

export function isPaperEditDirty(initial: PaperEditState, current: PaperEditState): boolean {
  return snapshot(initial) !== snapshot(current);
}

export type PaperEditResult = { ok: true; meta: Record<string, unknown> } | { ok: false; errors: string[] };

/** Đổi trạng thái chỉnh sửa thành `meta` để lưu; trả lỗi (tiếng Việt) nếu dữ liệu chưa hợp lệ. */
export function paperEditToMeta(document: Pick<Document, "subType" | "meta">, paper: PaperModel, state: PaperEditState): PaperEditResult {
  const base = metaToFormValues(document.subType, document.meta);

  if (paper.kind === "proposal") {
    const errors: string[] = [];
    const items: NonNullable<MetaFormValues["items"]> = [];
    state.rows.forEach((row, index) => {
      const blank = !row.name.trim() && !row.note.trim() && (!row.quantity.trim() || row.quantity.trim() === "1");
      if (blank) return;
      if (!row.name.trim()) {
        errors.push(`Dòng ${index + 1}: nhập tên thiết bị`);
        return;
      }
      const quantity = row.quantity.trim() === "" ? 1 : Number(row.quantity);
      if (!Number.isFinite(quantity) || quantity < 1) {
        errors.push(`Dòng ${index + 1}: số lượng phải từ 1 trở lên`);
        return;
      }
      const unitPrice = row.srcIndex == null ? 0 : base.items?.[row.srcIndex]?.unitPrice ?? 0;
      items.push({ name: row.name.trim(), quantity, unitPrice, note: row.note });
    });
    if (errors.length === 0 && items.length === 0) errors.push("Cần ít nhất 1 thiết bị");
    if (errors.length > 0) return { ok: false, errors };
    // Đơn vị đang in có thể là tên khoa dự phòng (meta chưa lưu). Không sửa ô này thì giữ nguyên meta cũ,
    // để đổi tên viết tắt của khoa sau này vẫn có hiệu lực với giấy này (không "đóng băng" tên khoa).
    const printedUnit = paper.blocks.find((b) => b.type === "line" && b.edit?.field === "reportingUnit");
    const unitUntouched = printedUnit?.type === "line" && printedUnit.edit?.field === "reportingUnit" && printedUnit.edit.value === state.reportingUnit;
    return {
      ok: true,
      meta: formValuesToMeta(
        document.subType,
        { ...base, reportingUnit: unitUntouched ? base.reportingUnit : state.reportingUnit, items },
        document.meta,
      ),
    };
  }

  // Người chỉ có danh xưng/chức danh mà thiếu họ tên sẽ bị bỏ khi lưu (bản giấy không in họ) → báo lỗi thay vì mất chữ âm thầm.
  const errors: string[] = [];
  state.participants.forEach((p, index) => {
    // Dòng đại diện khoa còn trống (DEV-141: bản giấy luôn có sẵn, chưa gõ gì) thì bỏ qua, không bắt buộc.
    const blankRepresentative = !p.fullName.trim() && !p.salutation.trim() && /^đại diện(\s|$)/i.test(p.position.trim());
    if (!p.fullName.trim() && !blankRepresentative && (p.position.trim() || p.salutation.trim())) errors.push(`Người ${index + 1}: nhập họ tên`);
  });
  if (errors.length > 0) return { ok: false, errors };

  // Thiết bị đang in có thể lấy từ giấy đề xuất (biên bản chưa có danh sách riêng). Không sửa thì không ghi lại,
  // để biên bản vẫn theo giấy đề xuất như trước khi mở chế độ sửa.
  const printedDevices = paper.blocks.flatMap((b) => (b.type === "line" && b.edit?.field === "device" ? [b.edit.value] : []));
  const devicesUntouched =
    (base.inspectedDevices ?? []).length === 0 &&
    printedDevices.length === state.devices.length &&
    printedDevices.every((v, i) => v === state.devices[i].name);

  // Biên bản của Phòng KHTH-VTTBYT không in dòng người sử dụng: không có ô điền thì giữ nguyên `deviceUser` cũ trong meta.
  const hasDeviceUserField = paper.blocks.some((b) => b.type === "line" && b.edit?.field === "deviceUser");
  const values: MetaFormValues = {
    ...base,
    ...(hasDeviceUserField ? { deviceUser: state.deviceUser } : {}),
    location: state.location,
    participants: state.participants.map((p) => ({ salutation: p.salutation, fullName: p.fullName, position: p.position })),
    inspectedDevices: devicesUntouched ? [] : state.devices.map((d) => ({ name: d.name })),
    inspectionResult: state.inspectionResult,
    remedy: state.remedy,
  };
  return { ok: true, meta: formValuesToMeta(document.subType, values, document.meta) };
}
