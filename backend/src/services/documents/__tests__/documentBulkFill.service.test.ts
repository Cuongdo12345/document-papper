// DEV-126 — điền hàng loạt thông tin biên bản. Mock model Document + updateDocumentService (đã có test riêng).
jest.mock("../../../models/documents/document.model", () => {
  const actual = jest.requireActual("../../../models/documents/document.model");
  return { ...actual, Document: { findOne: jest.fn() } };
});
jest.mock("../document.service", () => ({ updateDocumentService: jest.fn() }));

import { Document } from "../../../models/documents/document.model";
import { updateDocumentService } from "../document.service";
import ApiError from "../../../shared/errors/ApiError";
import { applyRepresentative, bulkFillReportsService, mergeReportPatch } from "../documentBulkFill.service";

const mockedDocument = Document as any;
const mockedUpdate = updateDocumentService as jest.Mock;

// findOne().select().populate().lean() (DEV-134: populate khoa để tự lấy địa điểm)
const lean = (doc: any) => ({
  select: jest.fn().mockReturnValue({ populate: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(doc) }) }),
});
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

  describe("locationFromDepartment (DEV-134)", () => {
    const onlyFlag = { locationFromDepartment: true };

    it("địa điểm từng biên bản lấy theo khoa/phòng của chính biên bản đó", async () => {
      mockedDocument.findOne
        .mockReturnValueOnce(lean({ category: "REPORT", meta: {}, department: { name: "Phòng Tài Chính Kế Toán", shortName: "Phòng TCKT" } }))
        .mockReturnValueOnce(lean({ category: "REPORT", meta: {}, department: { name: "Khoa Khám bệnh", shortName: "Khoa KBĐK-HSCC" } }));
      mockedUpdate.mockResolvedValue({});

      const result = await bulkFillReportsService(["a", "b"], onlyFlag, true, actor);

      expect(result.updatedIds).toEqual(["a", "b"]);
      expect(mockedUpdate).toHaveBeenNthCalledWith(1, expect.objectContaining({ updateData: { meta: { location: "phòng TCKT" } } }));
      expect(mockedUpdate).toHaveBeenNthCalledWith(2, expect.objectContaining({ updateData: { meta: { location: "khoa KBĐK-HSCC" } } }));
    });

    it("đã gửi location thì dùng location, không lấy theo khoa", async () => {
      mockedDocument.findOne.mockReturnValueOnce(lean({ category: "REPORT", meta: {}, department: { name: "Phòng A", shortName: "Phòng A" } }));
      mockedUpdate.mockResolvedValue({});

      await bulkFillReportsService(["a"], { ...onlyFlag, location: "phòng Họp" }, true, actor);

      expect(mockedUpdate).toHaveBeenCalledWith(expect.objectContaining({ updateData: { meta: { location: "phòng Họp" } } }));
    });

    it("fillBlankOnly: biên bản đã có địa điểm thì giữ nguyên (không có gì để điền)", async () => {
      mockedDocument.findOne.mockReturnValueOnce(lean({ category: "REPORT", meta: { location: "phòng cũ" }, department: { name: "Phòng A", shortName: "Phòng A" } }));

      const result = await bulkFillReportsService(["a"], onlyFlag, true, actor);

      expect(result.unchangedIds).toEqual(["a"]);
      expect(mockedUpdate).not.toHaveBeenCalled();
    });

    it("biên bản không có khoa → không bịa địa điểm, coi như không có gì để điền", async () => {
      mockedDocument.findOne.mockReturnValueOnce(lean({ category: "REPORT", meta: {}, department: null }));

      const result = await bulkFillReportsService(["a"], onlyFlag, true, actor);

      expect(result.unchangedIds).toEqual(["a"]);
      expect(mockedUpdate).not.toHaveBeenCalled();
    });
  });
  describe("representativeFromDepartment (DEV-135)", () => {
    const flag = { representativeFromDepartment: true };
    const PHONG_DD = { name: "Phòng Điều Dưỡng", code: "PĐD", shortName: "Phòng Điều dưỡng", representativeSalutation: "Bà", representativeName: "Mai Nhã Uyên" };
    const KHTH = { name: "Phòng KHTH", code: "PKHTH - VTTBYT", shortName: "Phòng KHTH-VTTBYT", representativeSalutation: "Ông", representativeName: "Không dùng" };
    const cuong = { salutation: "Ông", fullName: "Đỗ Mạnh Cường", position: "nhân viên phòng KHTH - VTTBYT" };
    const rep = { salutation: "Bà", fullName: "Mai Nhã Uyên", position: "đại diện phòng Điều dưỡng" };

    it("applyRepresentative: thêm người đại diện lên đầu và điền người sử dụng, giữ người kiểm tra", () => {
      expect(applyRepresentative({ participants: [cuong] }, rep)).toEqual({ participants: [rep, cuong], deviceUser: "Mai Nhã Uyên" });
    });

    it("applyRepresentative: đã có dòng đại diện + đã có người sử dụng → không đổi; không có người đại diện → null", () => {
      expect(applyRepresentative({ participants: [rep, cuong], deviceUser: "Người khác" }, rep)).toBeNull();
      expect(applyRepresentative({}, null)).toBeNull();
    });

    it("applyRepresentative: đã có dòng đại diện nhưng thiếu người sử dụng → chỉ điền người sử dụng, không thêm trùng", () => {
      expect(applyRepresentative({ participants: [rep] }, rep)).toEqual({ participants: [rep], deviceUser: "Mai Nhã Uyên" });
    });

    it("biên bản của khoa đã nhập người đại diện: thêm đại diện + người sử dụng qua updateDocumentService", async () => {
      mockedDocument.findOne.mockReturnValueOnce(lean({ category: "REPORT", meta: { participants: [cuong] }, department: PHONG_DD }));
      mockedUpdate.mockResolvedValue({});

      const result = await bulkFillReportsService(["a"], flag, true, actor);

      expect(result.updatedIds).toEqual(["a"]);
      expect(mockedUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ updateData: { meta: { participants: [rep, cuong], deviceUser: "Mai Nhã Uyên" } } }),
      );
    });

    it("biên bản của Phòng KHTH-VTTBYT: không đổi dù khoa có nhập người đại diện", async () => {
      mockedDocument.findOne.mockReturnValueOnce(lean({ category: "REPORT", meta: { participants: [cuong] }, department: KHTH }));

      const result = await bulkFillReportsService(["a"], flag, true, actor);

      expect(result.unchangedIds).toEqual(["a"]);
      expect(mockedUpdate).not.toHaveBeenCalled();
    });

    it("khoa chưa nhập người đại diện: bỏ qua, không bịa tên", async () => {
      mockedDocument.findOne.mockReturnValueOnce(
        lean({ category: "REPORT", meta: { participants: [cuong] }, department: { name: "Phòng TCKT", code: "PTCKT", shortName: "Phòng TCKT" } }),
      );

      const result = await bulkFillReportsService(["a"], flag, true, actor);

      expect(result.unchangedIds).toEqual(["a"]);
      expect(mockedUpdate).not.toHaveBeenCalled();
    });
  });
});
