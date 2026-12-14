import { describe, expect, it } from "vitest";
import { findKhthDepartment, normalizeDepartmentCode } from "../departmentCode";

describe("departmentCode — F3-02: mã khoa KHTH có khoảng trắng vẫn khớp", () => {
  it("chuẩn hoá bỏ khoảng trắng và in hoa", () => {
    expect(normalizeDepartmentCode("PKHTH - VTTBYT")).toBe("PKHTH-VTTBYT");
    expect(normalizeDepartmentCode(" pkhth-vttbyt ")).toBe("PKHTH-VTTBYT");
    expect(normalizeDepartmentCode(undefined)).toBe("");
  });

  it("tìm đúng Phòng KHTH-VTTBYT dù mã trong DB là 'PKHTH - VTTBYT' (trước đây rơi xuống CNTT)", () => {
    const list = [{ code: "CNTT", id: "cntt" }, { code: "PKHTH - VTTBYT", id: "khth" }, { code: "KHOA-A", id: "a" }];
    expect(findKhthDepartment(list)?.id).toBe("khth");
  });

  it("không có Phòng KHTH thì dùng CNTT; không có cả hai thì undefined", () => {
    expect(findKhthDepartment([{ code: "CNTT", id: "cntt" }])?.id).toBe("cntt");
    expect(findKhthDepartment([{ code: "KHOA-A" }])).toBeUndefined();
  });
});
