// DEV-126 — điền hàng loạt thông tin biên bản. Mock model Document + updateDocumentService (đã có test riêng).
jest.mock("../../../models/documents/document.model", () => {
  const actual = jest.requireActual("../../../models/documents/document.model");
  return { ...actual, Document: { findOne: jest.fn() } };
});
jest.mock("../document.service", () => ({ updateDocumentService: jest.fn() }));

import { Document } from "../../../models/documents/document.model";
import { updateDocumentService } from "../document.service";
import ApiError from "../../../shared/errors/ApiError";
import { bulkFillReportsService, mergeReportPatch } from "../documentBulkFill.service";

const mockedDocument = Document as any;
const mockedUpdate = updateDocumentService as jest.Mock;

const lean = (doc: any) => ({ select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(doc) }) });
const actor = { userId: "u1", callerDepartment: "d1", isAdmin: false, canUpdateAllDepartments: true };
const patch = {
  location: "phòng TCKT",
  participants: [{ salutation: "Bà", fullName: "Nguyễn Thị Nữ Thúy", position: "phòng TCKT" }],
  remedy: "Đề xuất liên hệ với công ty",
};

describe("mergeReportPatch", () => {
  it("fillBlankOnly: chỉ điền chỗ trống, giữ dữ liệu đã nhập", () => {
    const merged = mergeReportPatch({ location: "khoa A", inspectionResult: "Drum" }, patch, true);
    expect(merged).toEqual({
      location: "khoa A",
      inspectionResult: "Drum",
      participants: patch.participants,
      remedy: patch.remedy,
    });
  });

  it("fillBlankOnly=false: ghi đè", () => {
    expect(mergeReportPatch({ location: "khoa A" }, { location: "phòng B" }, false)).toEqual({ location: "phòng B" });
  });

  it("không có gì thay đổi → null (mọi trường đã có dữ liệu)", () => {
    expect(mergeReportPatch({ location: "A", participants: [{ fullName: "X" }], remedy: "R" }, patch, true)).toBeNull();
  });

  it("giữ nguyên các khoá khác (items, inspectionResult, repairResult…)", () => {
    const merged = mergeReportPatch({ repairResult: "UNREPAIRABLE", items: [{ description: "x" }] }, { remedy: "R" }, true);
    expect(merged).toMatchObject({ repairResult: "UNREPAIRABLE", items: [{ description: "x" }], remedy: "R" });
  });
});

describe("bulkFillReportsService", () => {
  beforeEach(() => jest.clearAllMocks());

  it("gọi updateDocumentService cho từng biên bản với đúng actor, phân loại updated/unchanged/failed", async () => {
    mockedDocument.findOne
      .mockReturnValueOnce(lean({ category: "REPORT", meta: { inspectionResult: "Drum" } })) // updated
      .mockReturnValueOnce(lean({ category: "REPORT", meta: { location: "A", participants: [{ fullName: "X" }], remedy: "R" } })) // unchanged
      .mockReturnValueOnce(lean({ category: "PROPOSAL", meta: {} })) // sai loại
      .mockReturnValueOnce(lean(null)) // không tồn tại
      .mockReturnValueOnce(lean({ category: "REPORT", meta: {} })); // update ném lỗi
    mockedUpdate.mockResolvedValueOnce({}).mockRejectedValueOnce(ApiError.forbidden("Không có quyền sửa document của phòng ban khác"));

    const result = await bulkFillReportsService(["a", "b", "c", "d", "e"], patch, true, actor);

    expect(result.updatedIds).toEqual(["a"]);
    expect(result.unchangedIds).toEqual(["b"]);
    expect(result.failed).toEqual([
      { id: "c", message: "Chỉ áp dụng cho biên bản" },
      { id: "d", message: "Không tìm thấy tài liệu" },
      { id: "e", message: "Không có quyền sửa document của phòng ban khác" },
    ]);
    expect(mockedUpdate).toHaveBeenCalledTimes(2);
    expect(mockedUpdate).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: "a", ...actor, updateData: { meta: expect.objectContaining({ location: "phòng TCKT", inspectionResult: "Drum" }) } }));
  });
});
