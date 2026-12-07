import mongoose, { Document as MongoDoc, Schema } from "mongoose";
import type { IDepartment } from "../../interfaces/departments/department.interface";

const DepartmentSchema = new Schema<IDepartment>(
  {
    code: { type: String, required: true, unique: true, uppercase: true }, // CNTT, HCQT, KHTH
    name: { type: String, required: true, trim: true },
    // [DEV-125] Tên viết tắt in trên giấy tờ ("Phòng TCKT", "Khoa KBĐK-HSCC").
    // Không bắt buộc: thiếu thì giấy in `name`. Không cần migration.
    shortName: { type: String, trim: true },
    // [DEV-135] Người đại diện khoa/phòng, in thành dòng "- Bà X - đại diện phòng Y" trên biên bản của khoa/phòng
    // (không in cho biên bản của Phòng KHTH-VTTBYT). Không bắt buộc, không có default => không cần migration.
    representativeSalutation: { type: String, trim: true },
    representativeName: { type: String, trim: true },
    // [DEV-130 đợt 2] Tên gọi khác của khoa trên bảng kê công nợ nhà cung cấp ("BNCT", "Thu Phí"...).
    // Chuẩn hoá + chống trùng giữa các khoa ở `departments.service.ts` (dùng `departmentAlias.util.ts`),
    // KHÔNG đặt unique index: so khớp không phân biệt hoa/thường và mảng rỗng của nhiều khoa sẽ
    // đụng unique multikey. Khoa có sẵn trước đợt 2 được script seed điền `[]` (backfill).
    aliases: { type: [String], default: [] },
    createdAt: { type: Date, default: Date.now }, // Công nghệ thông tin

    // [DEV-086] Xoá mềm — cùng field/convention với AssetCategory
    // (`assetCategory.model.ts`). `code` giữ nguyên `unique: true` KHÔNG
    // partial filter — mã đã xoá mềm KHÔNG được tái sử dụng, cùng lý do
    // AssetCategory/Document giữ mã cũ duy nhất vĩnh viễn (tránh nhầm lẫn
    // báo cáo/lịch sử).
    isActive: { type: Boolean, default: true },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User" },
    deletedAt: { type: Date, default: undefined },
  },
  { timestamps: true },
);

export default mongoose.model<IDepartment>("Department", DepartmentSchema);
