// DEV-130 (đợt 2) — chuẩn hoá "tên gọi khác" của khoa trên bảng kê công nợ (DEV-130 mục 3.1:
// không phân biệt hoa/thường, bỏ khoảng trắng thừa).
import { aliasKey, normalizeAliasDisplay, normalizeAliasList } from "../departmentAlias.util";

describe("departmentAlias.util", () => {
  it("normalizeAliasDisplay: gộp khoảng trắng, bỏ 2 đầu, giữ hoa/thường", () => {
    expect(normalizeAliasDisplay("  Thu   Phí ")).toBe("Thu Phí");
    expect(normalizeAliasDisplay("\tLão Học\n")).toBe("Lão Học");
  });

  it("normalizeAliasDisplay: chữ tiếng Việt gõ kiểu tổ hợp (NFD) = kiểu dựng sẵn (NFC)", () => {
    const nfd = "Dược".normalize("NFD");
    expect(nfd).not.toBe("Dược");
    expect(normalizeAliasDisplay(nfd)).toBe("Dược");
  });

  it("aliasKey: không phân biệt hoa/thường và khoảng trắng thừa", () => {
    expect(aliasKey("Thu Phí")).toBe(aliasKey("  thu   PHÍ "));
    expect(aliasKey("BNCT")).toBe("bnct");
    expect(aliasKey("Đông Y")).toBe(aliasKey("ĐÔNG Y"));
  });

  it("aliasKey: khác chữ thì khác khoá (X Quang ≠ Xquang — bảng seed giữ cả hai)", () => {
    expect(aliasKey("X Quang")).not.toBe(aliasKey("Xquang"));
  });

  it("normalizeAliasList: bỏ rỗng, bỏ trùng theo khoá, giữ cách viết đầu tiên và thứ tự", () => {
    expect(normalizeAliasList(["Thu phí", " ", "THU PHÍ", "BHYT", "thu  phí", "", "BHXH"])).toEqual([
      "Thu phí",
      "BHYT",
      "BHXH",
    ]);
  });

  it("normalizeAliasList: undefined/null (khoa cũ chưa có trường) → []", () => {
    expect(normalizeAliasList(undefined)).toEqual([]);
    expect(normalizeAliasList(null)).toEqual([]);
  });
});
