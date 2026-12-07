import { describe, expect, it } from "vitest";
import { formatAliasesText, parseAliasesText } from "../departmentAliases";

describe("parseAliasesText (DEV-130 đợt 2)", () => {
  it("tách theo xuống dòng và dấu phẩy, gộp khoảng trắng, bỏ dòng rỗng", () => {
    expect(parseAliasesText("BNCT\n  Lão   Học \n\nDược, Thu Phí")).toEqual(["BNCT", "Lão Học", "Dược", "Thu Phí"]);
  });

  it("bỏ trùng không phân biệt hoa/thường, giữ cách viết đầu tiên", () => {
    expect(parseAliasesText("Thu phí\nTHU PHÍ\nthu  phí")).toEqual(["Thu phí"]);
  });

  it("chuỗi rỗng → [] (xoá hết tên gọi khác)", () => {
    expect(parseAliasesText("  \n , ")).toEqual([]);
  });

  it("formatAliasesText: mỗi tên một dòng; khoa cũ chưa có trường → chuỗi rỗng", () => {
    expect(formatAliasesText(["BNCT", "Lão Học"])).toBe("BNCT\nLão Học");
    expect(formatAliasesText(undefined)).toBe("");
  });
});
