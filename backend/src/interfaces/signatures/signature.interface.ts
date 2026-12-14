import type { Document as MongoDoc, Types } from "mongoose";
import type { SignatureRole } from "../../shared/constants/signatureSlots";

export interface ISignature extends MongoDoc {
  department: Types.ObjectId;
  role: SignatureRole;
  roleLabel?: string;
  signerName: string;
  /** `select: false` — chỉ có khi truy vấn dùng `.select("+image")`. */
  image?: { data: Buffer; contentType: string };
  imageSha256: string;
  width: number;
  height: number;
  imageBytes: number;
  sourceFile?: string;
  sourcePage?: number;
  isActive: boolean;
  createdBy?: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}
