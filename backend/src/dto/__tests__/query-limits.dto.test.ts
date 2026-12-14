/**
 * DEV-144 (A1, A2, B5) — trần `limit` và danh sách `sortBy` của các DTO truy vấn danh sách.
 * Giao diện hiện xin tối đa: danh mục tài sản 300, khoa/phòng 100, người dùng 100 → các trần dưới đây đều cao hơn.
 */
import { QueryAssetDTO, QueryAssetCategoryDTO, QueryAssetAssignmentHistoryDTO } from "../assets/assets.dto";
import { QueryDepartmentDTO } from "../departments/departments.dto";
import { QueryPendingApprovalsDTO, QueryWorkflowHistoryDTO } from "../documents/workflow.dto";

const cases: Array<[string, { safeParse: (v: unknown) => { success: boolean } }, number]> = [
  ["QueryAssetDTO", QueryAssetDTO, 200],
  ["QueryAssetCategoryDTO", QueryAssetCategoryDTO, 500],
  ["QueryAssetAssignmentHistoryDTO", QueryAssetAssignmentHistoryDTO, 100],
  ["QueryDepartmentDTO", QueryDepartmentDTO, 500],
  ["QueryPendingApprovalsDTO", QueryPendingApprovalsDTO, 100],
  ["QueryWorkflowHistoryDTO", QueryWorkflowHistoryDTO, 100],
];

describe.each(cases)("%s — trần limit", (_name, dto, max) => {
  it(`nhận limit = ${max}, từ chối ${max + 1}, từ chối 0 / số âm / số thập phân`, () => {
    expect(dto.safeParse({ limit: String(max) }).success).toBe(true);
    expect(dto.safeParse({ limit: String(max + 1) }).success).toBe(false);
    expect(dto.safeParse({ limit: "100000" }).success).toBe(false);
    expect(dto.safeParse({ limit: "0" }).success).toBe(false);
    expect(dto.safeParse({ limit: "-5" }).success).toBe(false);
    expect(dto.safeParse({ limit: "2.5" }).success).toBe(false);
  });

  it("không truyền limit vẫn hợp lệ (dùng mặc định)", () => {
    expect(dto.safeParse({}).success).toBe(true);
  });
});

describe("QueryAssetDTO.sortBy (A1)", () => {
  it.each(["createdAt", "name", "assetCode", "status", "purchaseDate"])("nhận %s", (field) => {
    expect(QueryAssetDTO.safeParse({ sortBy: field }).success).toBe(true);
  });

  it.each(["$where", "password", "__proto__", "a.b", ""])("từ chối %p", (field) => {
    expect(QueryAssetDTO.safeParse({ sortBy: field }).success).toBe(false);
  });

  it("mặc định createdAt", () => {
    expect(QueryAssetDTO.parse({}).sortBy).toBe("createdAt");
  });
});
