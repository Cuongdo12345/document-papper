// =========================
// 4. department.dto.ts
// =========================
import { z } from "zod";

/**
 * DEV-021/SEC-11: `department.routes.ts` trước đây KHÔNG có `validateBody`
 * ở BẤT KỲ route nào — `createDepartmentService`/`updateDepartmentService`
 * nhận thẳng `req.body` (`any`). 2 DTO này TỪNG TỒN TẠI SẴN nhưng chưa bao
 * giờ được wire vào route — khi đọc lại để wire, phát hiện chúng đã LỆCH so
 * với `department.model.ts` hiện tại (không có field `description`/
 * `isActive`, chỉ có `code`/`name`) — sửa lại khớp schema thật trước khi
 * wire, không wire nguyên trạng DTO cũ (sẽ tạo hợp đồng API sai: client
 * tưởng gửi được `description`/`isActive` nhưng Mongoose âm thầm bỏ qua vì
 * không có trong schema).
 */
// [DEV-130 đợt 2] Tên gọi khác trên bảng kê công nợ. Không chứa dấu phẩy: bảng kê dùng dấu phẩy để
// ghi nhiều phòng trong 1 dòng ("Dược, Thu Phí") nên tên có dấu phẩy không bao giờ đối chiếu được.
// Mảng rỗng = xoá hết tên gọi khác. Chuẩn hoá + chống trùng giữa các khoa ở service.
const AliasesSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, "Tên gọi khác không được để trống")
      .max(100, "Tên gọi khác tối đa 100 ký tự")
      .refine((s) => !s.includes(","), "Tên gọi khác không được chứa dấu phẩy"),
  )
  .max(100, "Tối đa 100 tên gọi khác cho 1 khoa");

export const CreateDepartmentDTO = z.object({
  name: z.string().trim().min(1, "Tên phòng ban không được để trống"),
  code: z.string().trim().min(1, "Mã phòng ban không được để trống"),
  // [DEV-125] Tên viết tắt in trên giấy tờ. Chuỗi rỗng = không đặt (giấy in `name`).
  shortName: z.string().trim().max(80, "Tên viết tắt tối đa 80 ký tự").optional(),
  // [DEV-135] Người đại diện khoa/phòng in trên biên bản ("Bà Mai Nhã Uyên - đại diện phòng Điều dưỡng"). Chuỗi rỗng = bỏ.
  representativeSalutation: z.string().trim().max(10, "Danh xưng tối đa 10 ký tự").optional(),
  representativeName: z.string().trim().max(80, "Họ tên người đại diện tối đa 80 ký tự").optional(),
  aliases: AliasesSchema.optional(),
});

export const UpdateDepartmentDTO = z
  .object({
    name: z.string().trim().min(1).optional(),
    code: z.string().trim().min(1).optional(),
    shortName: z.string().trim().max(80, "Tên viết tắt tối đa 80 ký tự").optional(),
    representativeSalutation: z.string().trim().max(10, "Danh xưng tối đa 10 ký tự").optional(),
    representativeName: z.string().trim().max(80, "Họ tên người đại diện tối đa 80 ký tự").optional(),
    aliases: AliasesSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Cần ít nhất 1 field để cập nhật",
  });

export const QueryDepartmentDTO = z.object({
  page: z.coerce.number().int().min(1).default(1),
  // DEV-144 (A2): trước đây không có .int()/.min()/.max(); giao diện xin tối đa 100 (ô chọn khoa tải hết).
  limit: z.coerce.number().int().min(1).max(500).default(10),
  keyword: z.string().optional(),
  // DEV-156 (L8-08): `getAllDepartmentsService` vốn hỗ trợ lọc theo mã/tên và sắp xếp, nhưng DTO không khai báo nên
  // `validateQuery` xoá hết → bấm tiêu đề cột trên trang Khoa/Phòng không đổi thứ tự. `sortBy` giới hạn trong danh sách
  // cột thật của model (không cho khoá tuỳ ý đi thẳng vào `.sort()` của Mongo).
  code: z.string().optional(),
  name: z.string().optional(),
  sortBy: z
    .enum(["code", "name", "shortName", "representativeName", "isActive", "createdAt", "updatedAt"])
    .default("code"),
  order: z.enum(["asc", "desc"]).default("asc"),
  // [DEV-086] Cùng pattern CHÍNH XÁC với `QueryAssetCategoryDTO.isActive` —
  // không truyền → mặc định chỉ khoa/phòng đang hoạt động (`getAllDepartmentsService`
  // tự map `undefined` -> `true`); `false` để xem danh sách đã xoá mềm (phục vụ khôi phục).
  // DEV-148 (L1-08): thêm "all" cho ô lọc "Tất cả" (giữ nguyên "all", không đổi boolean).
  isActive: z
    .enum(["true", "false", "all"])
    .optional()
    .transform((v) => (v === undefined || v === "all" ? v : v === "true")),
});