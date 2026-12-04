// DEV-130 (đợt 1) — chuẩn hoá module Tài liệu trước khi thêm bảng kê công nợ (STATEMENT).
// Mục tiêu: loại mới KHÔNG tự lọt vào các nơi liệt kê/thống kê giấy tờ và không đi qua
// route tài liệu chung. Hành vi của PROPOSAL/REPORT/REFERENCE không đổi.
import { Types } from "mongoose";
import { DocumentCategory, DocumentSubType } from "../../../models/documents/document.model";
import { OPERATIONAL_DOCUMENT_CATEGORIES } from "../documents.constants";
import { buildDocumentFilter } from "../documents.mapper";
import {
  assertNotStatementCategory,
  assertNotStatementDocument,
  validateDocumentRule,
} from "../documents.validator";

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
import { generateDocumentCode } from "../../../shared/utils/generateDocumentCode";

describe("OPERATIONAL_DOCUMENT_CATEGORIES", () => {
  it("gồm đúng 3 loại giấy tờ nghiệp vụ, KHÔNG gồm STATEMENT", () => {
    expect([...OPERATIONAL_DOCUMENT_CATEGORIES]).toEqual([
      DocumentCategory.PROPOSAL,
      DocumentCategory.REPORT,
      DocumentCategory.REFERENCE,
    ]);
    expect(OPERATIONAL_DOCUMENT_CATEGORIES).not.toContain(DocumentCategory.STATEMENT);
  });
});

describe("buildDocumentFilter — mặc định chỉ giấy tờ nghiệp vụ", () => {
  it("không chọn category → category ∈ OPERATIONAL (bảng kê không lọt vào danh sách / xoá theo tháng)", () => {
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

describe("chốt chặn STATEMENT ở route tài liệu chung", () => {
  it("assertNotStatementCategory: STATEMENT → 400; loại khác / undefined → qua", () => {
    expect(() => assertNotStatementCategory(DocumentCategory.STATEMENT)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(() => assertNotStatementCategory(DocumentCategory.PROPOSAL)).not.toThrow();
    expect(() => assertNotStatementCategory(undefined)).not.toThrow();
  });

  it("assertNotStatementDocument: tài liệu STATEMENT → 400; null/undefined/loại khác → qua", () => {
    expect(() => assertNotStatementDocument({ category: DocumentCategory.STATEMENT })).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(() => assertNotStatementDocument({ category: DocumentCategory.REPORT })).not.toThrow();
    expect(() => assertNotStatementDocument(null)).not.toThrow();
    expect(() => assertNotStatementDocument(undefined)).not.toThrow();
  });

  it("không tạo được bảng kê qua route chung: SUPPLIER_STATEMENT không có luật tạo → 400", () => {
    expect(() =>
      validateDocumentRule(DocumentCategory.STATEMENT, DocumentSubType.SUPPLIER_STATEMENT),
    ).toThrow(expect.objectContaining({ status: 400 }));
  });

  it("luật tạo cũ của giấy tờ nghiệp vụ không đổi", () => {
    expect(validateDocumentRule(DocumentCategory.PROPOSAL, DocumentSubType.PROPOSE_REPAIR)).toMatchObject({
      category: DocumentCategory.PROPOSAL,
    });
    expect(validateDocumentRule(DocumentCategory.REPORT, DocumentSubType.CHECK_DAMAGE)).toMatchObject({
      requireReference: true,
    });
  });
});

describe("generateDocumentCode — tiền tố theo category", () => {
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
    [DocumentCategory.STATEMENT, "BK-KHTH-2026-0007"],
  ])("%s → %s", async (category, expected) => {
    await expect(generateDocumentCode(category, deptId, at)).resolves.toBe(expected);
  });
});
