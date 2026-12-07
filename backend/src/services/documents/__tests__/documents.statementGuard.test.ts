// DEV-130 (đợt 1) — chuẩn hoá module Tài liệu trước khi thêm bảng kê công nợ (STATEMENT).
// [DEV-133 đợt 5, 2026-12-05] Bảng kê đã ra bảng riêng (`SupplierStatement`), `STATEMENT` / `SUPPLIER_STATEMENT`
// bỏ khỏi enum `Document` và các chốt chặn `assertNotStatement*` đã gỡ. File này giữ phần vẫn còn đúng:
// danh sách/thống kê mặc định chỉ lấy giấy tờ nghiệp vụ, luật tạo giấy, tiền tố mã (kể cả `BK-` của bảng kê,
// dùng tiếp Counter `STATEMENT-<khoa>-<năm>`).
import { Types } from "mongoose";
import { DocumentCategory, DocumentSubType } from "../../../models/documents/document.model";
import { OPERATIONAL_DOCUMENT_CATEGORIES } from "../documents.constants";
import { buildDocumentFilter } from "../documents.mapper";
import { validateDocumentRule } from "../documents.validator";

jest.mock("../../../models/departments/department.model", () => ({
  __esModule: true,
  default: { findById: jest.fn() },
}));
jest.mock("../../../shared/utils/getNext", () => ({ getNextSequence: jest.fn() }));
jest.mock("../../../shared/helpers/departmentLookup.helper", () => ({
  assertDepartmentNotDeleted: jest.fn(),
}));

import Department from "../../../models/departments/department.model";
import { getNextSequence } from "../../../shared/utils/getNext";
import { generateDocumentCode, generateSupplierStatementCode } from "../../../shared/utils/generateDocumentCode";

describe("enum Document sau DEV-133 đợt 5", () => {
  it("không còn STATEMENT / SUPPLIER_STATEMENT", () => {
    expect(Object.values(DocumentCategory)).toEqual(["PROPOSAL", "REPORT", "REFERENCE"]);
    expect(Object.values(DocumentSubType)).not.toContain("SUPPLIER_STATEMENT");
  });
});

describe("OPERATIONAL_DOCUMENT_CATEGORIES", () => {
  it("gồm đúng 3 loại giấy tờ nghiệp vụ", () => {
    expect([...OPERATIONAL_DOCUMENT_CATEGORIES]).toEqual([
      DocumentCategory.PROPOSAL,
      DocumentCategory.REPORT,
      DocumentCategory.REFERENCE,
    ]);
  });
});

describe("buildDocumentFilter — mặc định chỉ giấy tờ nghiệp vụ", () => {
  it("không chọn category → category ∈ OPERATIONAL (loại mới không lọt vào danh sách / xoá theo tháng)", () => {
    expect(buildDocumentFilter({})).toEqual({
      category: { $in: ["PROPOSAL", "REPORT", "REFERENCE"] },
    });
  });

  it("category rỗng/null cũng coi như không chọn", () => {
    expect(buildDocumentFilter({ category: "" }).category).toEqual({
      $in: ["PROPOSAL", "REPORT", "REFERENCE"],
    });
    expect(buildDocumentFilter({ category: null }).category).toEqual({
      $in: ["PROPOSAL", "REPORT", "REFERENCE"],
    });
  });

  it("chọn category → giữ nguyên giá trị đó, các field whitelist khác không đổi", () => {
    expect(buildDocumentFilter({ category: "REPORT", subType: "CHECK_DAMAGE", foo: "bar" })).toEqual({
      category: "REPORT",
      subType: "CHECK_DAMAGE",
    });
  });
});

describe("validateDocumentRule", () => {
  it("luật tạo của giấy tờ nghiệp vụ không đổi", () => {
    expect(validateDocumentRule(DocumentCategory.PROPOSAL, DocumentSubType.PROPOSE_REPAIR)).toMatchObject({
      category: DocumentCategory.PROPOSAL,
    });
    expect(validateDocumentRule(DocumentCategory.REPORT, DocumentSubType.CHECK_DAMAGE)).toMatchObject({
      requireReference: true,
    });
  });

  it("loại giấy cũ của bảng kê (SUPPLIER_STATEMENT) → 400 'Loại giấy không hợp lệ'", () => {
    expect(() => validateDocumentRule("STATEMENT" as DocumentCategory, "SUPPLIER_STATEMENT" as DocumentSubType)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });
});

describe("mã theo loại", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (Department.findById as jest.Mock).mockResolvedValue({ code: "khth" });
    (getNextSequence as jest.Mock).mockResolvedValue(7);
  });

  const deptId = new Types.ObjectId();
  const at = new Date(2026, 4, 15);

  it.each([
    [DocumentCategory.PROPOSAL, "PR-KHTH-2026-0007"],
    [DocumentCategory.REPORT, "RP-KHTH-2026-0007"],
    [DocumentCategory.REFERENCE, "RF-KHTH-2026-0007"],
  ])("generateDocumentCode %s → %s, Counter <category>-<khoa>-<năm>", async (category, expected) => {
    await expect(generateDocumentCode(category, deptId, at)).resolves.toBe(expected);
    expect(getNextSequence).toHaveBeenCalledWith(`${category}-${deptId}-2026`);
  });

  it("generateSupplierStatementCode → BK-…, dùng tiếp Counter STATEMENT-<khoa>-<năm> (không trùng mã bảng kê cũ)", async () => {
    await expect(generateSupplierStatementCode(deptId, at)).resolves.toBe("BK-KHTH-2026-0007");
    expect(getNextSequence).toHaveBeenCalledWith(`STATEMENT-${deptId}-2026`);
  });
});
