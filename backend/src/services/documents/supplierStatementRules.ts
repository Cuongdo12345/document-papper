// services/documents/supplierStatementRules.ts
//
// DEV-130 (đợt 3, 2026-12-04) — quy tắc nghiệp vụ THUẦN (không DB, không file) của bảng kê công nợ:
// đối chiếu tên phòng → khoa (mục 3.1), chia đều tiền nhiều khoa (3.2), phân nhóm mặt hàng (3.5).
// Tách riêng để unit test từng quy tắc và để API (đợt 4) dùng lại đúng một nơi.

import { aliasKey, normalizeAliasDisplay } from "../../shared/utils/departmentAlias.util";
import { foldVietnamese } from "../../shared/utils/vietnameseText.util";
import type { StatementItemGroup } from "../../shared/constants/supplierStatement.constants";

/* ------------------------------------------------------------------ */
/* 3.1 Đối chiếu tên phòng → khoa                                      */
/* ------------------------------------------------------------------ */

export interface AliasDepartment {
  id: string;
  code: string;
  aliases?: readonly string[] | null;
}

/** khoá so khớp (`aliasKey`) → các khoa đang giữ tên đó (đúng ra tối đa 1, xem `assertAliasesAvailable`). */
export type DepartmentAliasIndex = Map<string, AliasDepartment[]>;

/** Chỉ truyền khoa ĐANG HOẠT ĐỘNG: tên gọi khác chỉ duy nhất giữa các khoa đang hoạt động. */
export const buildDepartmentAliasIndex = (departments: readonly AliasDepartment[]): DepartmentAliasIndex => {
  const index: DepartmentAliasIndex = new Map();
  for (const dept of departments) {
    for (const alias of dept.aliases ?? []) {
      const key = aliasKey(alias);
      if (!key) continue;
      const holders = index.get(key) ?? [];
      if (!holders.some((h) => h.id === dept.id)) holders.push(dept);
      index.set(key, holders);
    }
  }
  return index;
};

/** "Chỉnh hình, nhà xe, HL T1" → ["Chỉnh hình", "nhà xe", "HL T1"] (tên gọi khác không được chứa dấu phẩy). */
export const splitRawDepartments = (raw: string): string[] =>
  raw
    .split(",")
    .map(normalizeAliasDisplay)
    .filter((part) => part.length > 0);

export interface DepartmentResolution {
  /** Các khoa KHÁC NHAU theo thứ tự xuất hiện đầu tiên (2 tên cùng 1 khoa tính 1 lần). */
  departmentIds: string[];
  /** Phần không nhận ra (chưa có trong tên gọi khác của khoa nào). */
  unmatched: string[];
  /** Phần trùng tên ở ≥2 khoa (dữ liệu cấu hình sai) — coi như không nhận ra, báo riêng. */
  ambiguous: string[];
}

export const resolveDepartments = (raw: string, index: DepartmentAliasIndex): DepartmentResolution => {
  const departmentIds: string[] = [];
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  for (const part of splitRawDepartments(raw)) {
    const holders = index.get(aliasKey(part));
    if (!holders || holders.length === 0) {
      unmatched.push(part);
    } else if (holders.length > 1) {
      ambiguous.push(part);
    } else if (!departmentIds.includes(holders[0].id)) {
      departmentIds.push(holders[0].id);
    }
  }
  return { departmentIds, unmatched, ambiguous };
};

/* ------------------------------------------------------------------ */
/* 3.2 Chia đều tiền                                                   */
/* ------------------------------------------------------------------ */

/**
 * Chia `amount` (đồng, số nguyên không âm) đều cho `parts` khoa, chia đến đồng; phần lẻ cộng vào khoa ĐẦU
 * TIÊN. Tổng các phần luôn đúng bằng `amount`. VD 100 / 3 → [34, 33, 33].
 */
export const splitAmountEvenly = (amount: number, parts: number): number[] => {
  if (!Number.isInteger(amount) || amount < 0) throw new Error("Số tiền phải là số nguyên đồng, không âm");
  if (!Number.isInteger(parts) || parts < 1) throw new Error("Phải chia cho ít nhất 1 khoa");
  const base = Math.floor(amount / parts);
  const shares = Array<number>(parts).fill(base);
  shares[0] += amount - base * parts;
  return shares;
};

/* ------------------------------------------------------------------ */
/* 3.5 Phân nhóm mặt hàng                                              */
/* ------------------------------------------------------------------ */

/**
 * Thứ tự ưu tiên: dòng khớp nhóm đầu tiên trong danh sách thì lấy nhóm đó. Từ khoá viết KHÔNG DẤU, chữ
 * thường (so khớp qua `foldVietnamese`). Từ khoá từ 4 ký tự: khớp đầu từ ("sensor" khớp "sensors");
 * từ khoá ≤3 ký tự: phải khớp nguyên từ ("ram" không khớp "tram").
 *
 * So với mục 3.5 của kế hoạch có 2 chỗ Claude chọn (user chưa hỏi): (1) "Camera – điện thoại" xét TRƯỚC
 * "Mạng – điện – thi công" để "Cable điện thoại" về nhóm điện thoại; (2) "máy in" là từ khoá Vật tư in
 * (Bo nguồn máy in, Bộ sấy máy in...) nhưng dòng "Sửa …" vẫn về Sửa chữa vì Sửa chữa xét trước.
 * Nhóm tự phân luôn sửa được ở màn xem trước.
 */
const GROUP_KEYWORDS: ReadonlyArray<readonly [StatementItemGroup, readonly string[]]> = [
  ["REPAIR", ["sua", "ket giay"]],
  [
    "PRINT_SUPPLIES",
    [
      "muc", "drum", "truc", "gat", "bao lua", "hop muc", "phip", "lo ep", "rulo", "cum say", "bo say",
      "nhong", "sensor", "qua dao", "giay in", "may in", "scan", "toner", "cartridge",
    ],
  ],
  ["CAMERA_PHONE", ["camera", "dien thoai", "dt"]],
  [
    "NETWORK_ELECTRICAL",
    ["cable", "cabel", "nep", "cong thi cong", "cong gon", "gon day", "utp", "day dien", "day nguon", "o cam", "mang"],
  ],
  [
    "PC_COMPONENTS",
    [
      "mainboard", "bo mach", "bang mach", "mach chinh", "tam mach", "cpu", "ram", "ssd", "hdd", "o cung", "nguon",
      "vga", "card", "cac", "quat", "pin", "thung may", "bo nho",
    ],
  ],
  ["PERIPHERALS", ["man hinh", "chuot", "ban phim", "loa", "switch"]],
];

const hasKeyword = (foldedText: string, keyword: string): boolean => {
  const padded = ` ${foldedText} `;
  return keyword.length >= 4 ? padded.includes(` ${keyword}`) : padded.includes(` ${keyword} `);
};

export const classifyItemGroup = (description: string): StatementItemGroup => {
  const folded = foldVietnamese(description);
  for (const [group, keywords] of GROUP_KEYWORDS) {
    if (keywords.some((keyword) => hasKeyword(folded, keyword))) return group;
  }
  return "OTHER";
};
