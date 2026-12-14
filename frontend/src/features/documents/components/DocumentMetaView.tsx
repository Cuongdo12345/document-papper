import { PROPOSAL_FOURTH_COLUMN_LABEL, getMetaShape, getProposalRows } from "@/features/documents/utils/documentMeta";
import type { DocumentMeta, DocumentSubType } from "@/types/document.types";

function formatCurrency(value: number): string {
  return value.toLocaleString("vi-VN") + " đ";
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : v == null ? "" : String(v).trim());

interface DocumentMetaViewProps {
  subType: DocumentSubType;
  meta: DocumentMeta;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <p className="text-sm text-foreground">
      <span className="font-medium">{label}:</span> {value || <span className="text-muted-foreground">—</span>}
    </p>
  );
}

/** Hiển thị `meta` READ-ONLY ở Document Detail — cùng mapping shape với `DocumentMetaFields` (`documentMeta.ts`). */
export function DocumentMetaView({ subType, meta }: DocumentMetaViewProps) {
  const shape = getMetaShape(subType);
  const m = (meta ?? {}) as Record<string, unknown>;

  if (shape === "proposal") {
    const rows = getProposalRows(meta);
    const hasPrice = rows.some((r) => r.unitPrice > 0 || r.totalPrice > 0);
    const total = typeof m.totalAmount === "number" ? m.totalAmount : rows.reduce((s, r) => s + r.totalPrice, 0);
    return (
      <div className="space-y-2">
        {str(m.reportingUnit) && <Field label="Đơn vị báo" value={str(m.reportingUnit)} />}
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs font-medium text-muted-foreground">
              <tr>
                <th className="px-3 py-2">STT</th>
                <th className="px-3 py-2">Tên thiết bị</th>
                <th className="px-3 py-2">Số lượng</th>
                <th className="px-3 py-2">{PROPOSAL_FOURTH_COLUMN_LABEL[subType] ?? "Ghi chú"}</th>
                {hasPrice && <th className="px-3 py-2">Đơn giá</th>}
                {hasPrice && <th className="px-3 py-2">Thành tiền</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.length === 0 && (
                <tr>
                  <td colSpan={hasPrice ? 6 : 4} className="px-3 py-2 text-muted-foreground">
                    Chưa có thiết bị nào.
                  </td>
                </tr>
              )}
              {rows.map((r, i) => (
                <tr key={i} className="transition-colors hover:bg-accent/40">
                  <td className="px-3 py-2">{i + 1}</td>
                  <td className="px-3 py-2">{r.name || "—"}</td>
                  <td className="px-3 py-2">{r.quantity}</td>
                  <td className="px-3 py-2">{r.note || "—"}</td>
                  {hasPrice && <td className="px-3 py-2 tabular-nums">{formatCurrency(r.unitPrice)}</td>}
                  {hasPrice && <td className="px-3 py-2 font-medium tabular-nums">{formatCurrency(r.totalPrice)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {hasPrice && (
          <p className="flex flex-wrap items-center justify-end gap-2 text-sm text-muted-foreground">
            Tổng chi phí dự kiến
            <span className="rounded-md bg-primary/10 px-3 py-1 text-base font-semibold tabular-nums text-primary">{formatCurrency(total)}</span>
          </p>
        )}
      </div>
    );
  }

  if (shape === "report") {
    const participants = Array.isArray(m.participants) ? (m.participants as Record<string, unknown>[]) : [];
    const devices = Array.isArray(m.inspectedDevices) ? (m.inspectedDevices as unknown[]).map(str).filter(Boolean) : [];
    const items = Array.isArray(m.items) ? (m.items as Record<string, unknown>[]) : [];
    return (
      <div className="space-y-3">
        <Field label="Địa điểm" value={str(m.location)} />
        <div className="text-sm text-foreground">
          <span className="font-medium">Thành phần tham gia:</span>
          {participants.length === 0 ? (
            <span className="text-muted-foreground"> —</span>
          ) : (
            <ul className="mt-1 list-disc pl-5">
              {participants.map((p, i) => (
                <li key={i}>
                  {[str(p.salutation), str(p.fullName)].filter(Boolean).join(" ")}
                  {str(p.position) && ` - ${str(p.position)}`}
                </li>
              ))}
            </ul>
          )}
        </div>
        <Field label="Tên thiết bị" value={devices.length > 0 ? devices.join(", ") : "Theo giấy đề xuất được tham chiếu"} />
        {str(m.deviceUser) && <Field label="Người sử dụng" value={str(m.deviceUser)} />}
        <Field label="Kết quả kiểm tra" value={str(m.inspectionResult)} />
        <Field label="Hướng khắc phục" value={str(m.remedy)} />

        {items.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-foreground">Linh kiện, vật tư thay thế và chi phí</p>
            <div className="overflow-x-auto rounded-md border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs font-medium text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Hạng mục</th>
                    <th className="px-3 py-2">SL</th>
                    <th className="px-3 py-2">Đơn giá</th>
                    <th className="px-3 py-2">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((it, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2">{str(it.description) || "—"}</td>
                      <td className="px-3 py-2">{String(it.quantity ?? "—")}</td>
                      <td className="px-3 py-2">{formatCurrency(Number(it.unitPrice ?? 0))}</td>
                      <td className="px-3 py-2">{formatCurrency(Number(it.totalPrice ?? 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {typeof m.totalAmount === "number" && (
              <p className="text-right text-sm font-medium text-foreground">Tổng cộng: {formatCurrency(m.totalAmount)}</p>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <pre className="overflow-x-auto rounded-md border border-border bg-muted/30 p-3 text-xs">
      {JSON.stringify(meta ?? {}, null, 2)}
    </pre>
  );
}
