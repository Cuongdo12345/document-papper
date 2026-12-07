import { describe, expect, it } from "vitest";
import { matchesSearch, normalizeSearchText } from "../searchText";

describe("normalizeSearchText (FE-58)", () => {
  it("bỏ dấu tiếng Việt, đổi đ thành d, về chữ thường", () => {
    expect(normalizeSearchText("Duyệt tài liệu")).toBe("duyet tai lieu");
    expect(normalizeSearchText("Đỗ Mạnh Cường")).toBe("do manh cuong");
    expect(normalizeSearchText("  Khoa Nội TM-LH ")).toBe("khoa noi tm-lh");
  });
});

describe("matchesSearch (FE-58)", () => {
  it("gõ không dấu vẫn khớp chữ có dấu và ngược lại", () => {
    expect(matchesSearch("Duyệt tài liệu", "duyet")).toBe(true);
    expect(matchesSearch("Duyet tai lieu", "duyệt tài")).toBe(true);
  });
  it("nhiều từ: mọi từ đều phải có, không cần đúng thứ tự", () => {
    expect(matchesSearch("Thiết bị y tế", "y thiet")).toBe(true);
    expect(matchesSearch("Thiết bị y tế", "y xe")).toBe(false);
  });
  it("chuỗi tìm rỗng hoặc chỉ khoảng trắng khớp tất cả", () => {
    expect(matchesSearch("bất kỳ", "")).toBe(true);
    expect(matchesSearch("bất kỳ", "   ")).toBe(true);
  });
  it("không khớp khi không có", () => {
    expect(matchesSearch("Người dùng", "hợp đồng")).toBe(false);
  });
});
