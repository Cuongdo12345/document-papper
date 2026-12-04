import type { Document as MongoDoc, Types } from "mongoose";

export interface IDepartment extends MongoDoc {
  code: string; // CNTT, HCQT, KHTH
  name: string; // Công nghệ thông tin
  shortName?: string; // [DEV-125] tên viết tắt in trên giấy tờ, VD "Phòng TCKT"
  createdAt: Date;
  // [DEV-086] Xoá mềm — cùng field/convention với AssetCategory.
  isActive: boolean;
  deletedBy?: Types.ObjectId;
  deletedAt?: Date;
}
