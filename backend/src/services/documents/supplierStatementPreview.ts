// services/documents/supplierStatementPreview.ts
//
// DEV-130 (đợt 3, 2026-12-04) — "xem trước" bảng kê: ghép dữ liệu đọc từ Excel với quy tắc nghiệp vụ
// (gán khoa, chia đều tiền, phân nhóm, lỗi/cảnh báo, đối chiếu tổng). KHÔNG ghi DB: `previewSupplierStatement`
// chỉ ĐỌC danh sách khoa. Route nhập/lưu là việc của đợt 4; kết quả ở đây đã đúng khuôn để đưa vào
// `parseStatementMeta` (xem `buildStatementMetaInput`).

import { Buffer } from "buffer";
import DepartmentModel from "../../models/departments/department.model";
import ApiError from "../../shared/errors/ApiError";
import type { StatementItemGroup, StatementSectionKey } from "../../shared/constants/supplierStatement.constants";
import { foldVietnamese } from "../../shared/utils/vietnameseText.util";
import { readSupplierStatementWorkbook, type RawStatement, type StatementIssue } from "./supplierStatementReader";
import {
  buildDepartmentAliasIndex,
  classifyItemGroup,
  resolveDepartments,
  splitAmountEvenly,
  type AliasDepartment,
  type DepartmentAliasIndex,
} from "./supplierStatementRules";

export interface StatementPreviewLine {
  section: StatementSectionKey;
  rowNumber: number;
  date: Date | null;
  rawDepartment: string;
  /** 1 phần tử = 1 khoa; nhiều = chia đều; rỗng = chưa gán khoa. */
  allocations: { department: string; amount: number }[];
  description: string;
  unit: string;
  quantity: number | null;
  unitPrice: number | null;
  amount: number;
  note: string;
  group: StatementItemGroup;
  /** Lỗi chặn lưu ở dòng này. */
  errors: string[];
  warnings: string[];
}

export interface StatementPreviewSection {
  key: StatementSectionKey;
  sheetName: string;
  lineCount: number;
  totalComputed: number;
  totalOriginal: number | null;
  /** totalComputed − totalOriginal (null khi không có tổng gốc). */
  difference: number | null;
  matched: boolean;
}

export interface StatementPreview {
  fileName: string;
  year: number | null;
  month: number | null;
  sections: StatementPreviewSection[];
  lines: StatementPreviewLine[];
  totalAmount: number;
  /** Lỗi/cảnh báo của cả file hoặc cả sheet (lỗi dòng nằm trong `lines[].errors`). */
  issues: StatementIssue[];
  errorCount: number;
  warningCount: number;
  unassignedCount: number;
  /** Không có lỗi nào → lưu được bản nháp. */
  canSave: boolean;
  /** Lưu được và mọi dòng đã gán khoa → xác nhận được. */
  canConfirm: boolean;
}

export interface BuildPreviewOptions {
  /** Đơn giá gần nhất của từng mặt hàng ở các bảng kê trước (khoá = `priceKey(diễn giải)`); không có thì bỏ qua cảnh báo lệch giá. */
  previousUnitPrices?: ReadonlyMap<string, number>;
}

/** Khoá so sánh đơn giá giữa các tháng: tên mặt hàng không phân biệt dấu/hoa thường. */
export const priceKey = (description: string): string => foldVietnamese(description);

const money = (n: number): string => n.toLocaleString("vi-VN");

const monthLabel = (month: number | null, year: number | null): string | null =>
  month !== null && year !== null ? `${String(month).padStart(2, "0")}/${year}` : null;

/** THUẦN: không DB, không file. */
export const buildStatementPreview = (
  raw: RawStatement,
  fileName: string,
  aliasIndex: DepartmentAliasIndex,
  options: BuildPreviewOptions = {},
): StatementPreview => {
  const lines: StatementPreviewLine[] = [];

  for (const section of raw.sections) {
    for (const row of section.rows) {
      const errors = [...row.errors];
      const warnings = [...row.warnings];
      const amount = row.amount ?? 0;

      // Số học dòng (cảnh báo): SL × ĐG ≠ thành tiền; giá gộp; thiếu đơn giá.
      if (row.amount !== null) {
        if (row.unitPrice === null) {
          warnings.push("Thiếu đơn giá (giá gộp với dòng khác?)");
        } else if (row.unitPrice === 0 && amount === 0) {
          warnings.push("Thành tiền 0 (giá gộp với dòng khác)");
        } else if (row.quantity !== null && Math.abs(row.quantity * row.unitPrice - amount) > 0.5) {
          warnings.push(`Thành tiền ${money(amount)} khác số lượng × đơn giá (${money(Math.round(row.quantity * row.unitPrice))})`);
        }
      }

      // Ngày ngoài tháng của bảng kê: giữ đúng ngày thật, chỉ cảnh báo.
      if (row.date && raw.month !== null && raw.year !== null) {
        if (row.date.getUTCMonth() + 1 !== raw.month || row.date.getUTCFullYear() !== raw.year) {
          warnings.push(`Ngày chứng từ nằm ngoài tháng ${monthLabel(raw.month, raw.year)} (giữ đúng ngày thật)`);
        }
      }

      // Đơn giá lệch lần trước (cùng tên mặt hàng).
      const previous = options.previousUnitPrices?.get(priceKey(row.description));
      if (previous !== undefined && row.unitPrice !== null && row.unitPrice > 0 && previous > 0 && previous !== row.unitPrice) {
        warnings.push(`Đơn giá ${money(row.unitPrice)} khác lần trước (${money(previous)})`);
      }

      // Gán khoa + chia đều tiền.
      let allocations: { department: string; amount: number }[] = [];
      if (!row.rawDepartment) {
        warnings.push("Thiếu tên phòng: chưa gán khoa");
      } else {
        const resolution = resolveDepartments(row.rawDepartment, aliasIndex);
        if (resolution.unmatched.length || resolution.ambiguous.length) {
          if (resolution.unmatched.length) {
            warnings.push(`Chưa gán khoa: không nhận ra ${resolution.unmatched.map((p) => `"${p}"`).join(", ")}`);
          }
          if (resolution.ambiguous.length) {
            warnings.push(`Chưa gán khoa: tên ${resolution.ambiguous.map((p) => `"${p}"`).join(", ")} đang thuộc nhiều khoa`);
          }
        } else if (resolution.departmentIds.length > 0 && row.amount !== null && errors.length === 0) {
          const shares = splitAmountEvenly(amount, resolution.departmentIds.length);
          allocations = resolution.departmentIds.map((department, i) => ({ department, amount: shares[i] }));
        } else if (resolution.departmentIds.length > 0) {
          // Dòng đang có lỗi (chưa có thành tiền hợp lệ): vẫn nhớ khoa để hiển thị, chia 0 cho đến khi sửa.
          allocations = resolution.departmentIds.map((department) => ({ department, amount: 0 }));
        }
      }

      lines.push({
        section: section.key,
        rowNumber: row.rowNumber,
        date: row.date,
        rawDepartment: row.rawDepartment,
        allocations,
        description: row.description,
        unit: row.unit,
        quantity: row.quantity,
        unitPrice: row.unitPrice,
        amount,
        note: row.note,
        group: classifyItemGroup(row.description),
        errors,
        warnings,
      });
    }
  }

  const issues = [...raw.issues];
  const sections: StatementPreviewSection[] = raw.sections.map((section) => {
    const totalComputed = lines.filter((l) => l.section === section.key).reduce((a, l) => a + l.amount, 0);
    const difference = section.totalOriginal === null ? null : totalComputed - section.totalOriginal;
    if (difference !== null && difference !== 0) {
      issues.push({
        level: "error",
        section: section.key,
        message: `Lệch tổng: các dòng cộng được ${money(totalComputed)} nhưng "Tổng cộng ghi trên PDF" là ${money(section.totalOriginal!)} (chênh ${money(difference)})`,
      });
    }
    return {
      key: section.key,
      sheetName: section.sheetName,
      lineCount: section.rows.length,
      totalComputed,
      totalOriginal: section.totalOriginal,
      difference,
      matched: difference === 0,
    };
  });

  const errorCount = lines.reduce((a, l) => a + l.errors.length, 0) + issues.filter((i) => i.level === "error").length;
  const warningCount = lines.reduce((a, l) => a + l.warnings.length, 0) + issues.filter((i) => i.level === "warning").length;
  const unassignedCount = lines.filter((l) => l.allocations.length === 0).length;
  const canSave = errorCount === 0 && sections.length > 0;

  return {
    fileName,
    year: raw.year,
    month: raw.month,
    sections,
    lines,
    totalAmount: lines.reduce((a, l) => a + l.amount, 0),
    issues,
    errorCount,
    warningCount,
    unassignedCount,
    canSave,
    canConfirm: canSave && unassignedCount === 0,
  };
};

/** Đơn giá gần nhất của từng mặt hàng (dòng sau ghi đè dòng trước) — nguồn cho `previousUnitPrices`. */
export const collectLatestUnitPrices = (
  lines: ReadonlyArray<Pick<StatementPreviewLine, "description" | "unitPrice">>,
): Map<string, number> => {
  const prices = new Map<string, number>();
  for (const line of lines) {
    if (line.unitPrice !== null && line.unitPrice > 0) prices.set(priceKey(line.description), line.unitPrice);
  }
  return prices;
};

/** ĐỌC khoa đang hoạt động (không ghi) → chỉ mục tên gọi khác. */
export const loadDepartmentAliasIndex = async (): Promise<DepartmentAliasIndex> => {
  const departments = await DepartmentModel.find({ isActive: true }).select("code aliases").lean();
  const items: AliasDepartment[] = departments.map((d) => ({
    id: String(d._id),
    code: d.code,
    aliases: d.aliases ?? [],
  }));
  return buildDepartmentAliasIndex(items);
};

/** Đọc file + đối chiếu khoa từ DB, KHÔNG ghi DB. */
export async function previewSupplierStatement(
  fileBuffer: Buffer,
  fileName: string,
  options: BuildPreviewOptions = {},
): Promise<StatementPreview> {
  const [raw, aliasIndex] = await Promise.all([
    readSupplierStatementWorkbook(fileBuffer, fileName),
    loadDepartmentAliasIndex(),
  ]);
  return buildStatementPreview(raw, fileName, aliasIndex, options);
}

/** Dữ liệu đưa vào `parseStatementMeta` để lưu. Chỉ khi xem trước không có lỗi; nháp (chưa xác nhận). */
export const buildStatementMetaInput = (
  preview: StatementPreview,
  vendor: { id: string; name: string },
) => {
  if (!preview.canSave || preview.month === null || preview.year === null) {
    throw ApiError.badRequest("Bảng kê còn lỗi, chưa thể lưu");
  }
  return {
    vendor: vendor.id,
    vendorName: vendor.name,
    year: preview.year,
    month: preview.month,
    status: "DRAFT" as const,
    sourceFileName: preview.fileName,
    sections: preview.sections.map((s) => ({
      key: s.key,
      sheetName: s.sheetName,
      lineCount: s.lineCount,
      totalComputed: s.totalComputed,
      totalOriginal: s.totalOriginal as number,
    })),
    totalAmount: preview.totalAmount,
    lines: preview.lines.map(({ errors: _errors, ...line }) => line),
  };
};
