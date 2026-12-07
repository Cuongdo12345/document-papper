import type { Document as MongoDoc, Types } from "mongoose";

export interface IDepartment extends MongoDoc {
  code: string; // CNTT, HCQT, KHTH
  name: string; // Công nghệ thông tin
  shortName?: string; // [DEV-125] tên viết tắt in trên giấy tờ, VD "Phòng TCKT"
  representativeSalutation?: string; // [DEV-135] "Ông" | "Bà"
  representativeName?: string; // [DEV-135] họ tên người đại diện khoa/phòng
  aliases?: string[]; // [DEV-130] tên gọi khác trên bảng kê công nợ, VD ["BNCT", "Lão Học"]
  createdAt: Date;
  // [DEV-086] Xoá mềm — cùng field/convention với AssetCategory.
  isActive: boolean;
  deletedBy?: Types.ObjectId;
  deletedAt?: Date;
}
