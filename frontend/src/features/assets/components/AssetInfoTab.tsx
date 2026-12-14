import type { ReactNode } from "react";
import type { Asset } from "@/types/asset.types";

// DEV-152 (F5-03): ngày mua/bảo hành là NGÀY LỊCH lưu ở 00:00Z — hiển thị theo UTC để khớp ô Sửa (cắt 10 ký tự đầu) và không lệch ngày ở máy khác múi giờ.
const dateVN = (value?: string) => (value ? new Date(value).toLocaleDateString("vi-VN", { timeZone: "UTC" }) : "—");

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm text-foreground">{children}</dd>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <dl className="space-y-3">{children}</dl>
    </div>
  );
}

/**
 * [FE-68] Tab "Thông tin" của trang chi tiết tài sản: các trường còn lại sau thẻ tóm tắt, chia 3 cụm để mắt dễ quét
 * (trước đây là 1 danh sách 12 dòng dài). Trạng thái, danh mục, khoa/phòng, người dùng, vị trí đã ở thẻ tóm tắt.
 */
export function AssetInfoTab({ asset }: { asset: Asset }) {
  return (
    <div className="grid grid-cols-1 gap-6 rounded-xl border border-border bg-card p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
      <Group title="Định danh">
        <Field label="Số serial">{asset.serialNumber ?? "—"}</Field>
        <Field label="Model">{asset.model ?? "—"}</Field>
        <Field label="Hãng sản xuất">{asset.manufacturer ?? "—"}</Field>
      </Group>
      <Group title="Mua sắm">
        <Field label="Nhà cung cấp">{asset.supplier ?? "—"}</Field>
        <Field label="Ngày mua">{dateVN(asset.purchaseDate)}</Field>
        <Field label="Giá mua">{asset.purchasePrice != null ? `${asset.purchasePrice.toLocaleString("vi-VN")} đ` : "—"}</Field>
      </Group>
      <Group title="Bảo hành & kiểm kê">
        <Field label="Hết bảo hành">{dateVN(asset.warrantyExpiredAt)}</Field>
        <Field label="Lần kiểm kê gần nhất">
          {asset.lastInventoryCheckAt ? new Date(asset.lastInventoryCheckAt).toLocaleString("vi-VN") : "Chưa kiểm kê lần nào"}
        </Field>
      </Group>
    </div>
  );
}
