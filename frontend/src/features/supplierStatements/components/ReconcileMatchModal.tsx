import { useMemo, useState } from "react";
import { AppModal } from "@/components/shared/AppModal";
import { Button } from "@/components/ui/button";
import {
  RECONCILE_ORIGIN_LABELS,
  RECONCILE_SUBTYPE_LABELS,
  formatDocumentDate,
  formatMoney,
  formatStatementDate,
} from "@/features/supplierStatements/utils/statementLabels";
import type { ReconcileDocument, ReconcilePart } from "@/types/supplierStatement.types";

interface ReconcileMatchModalProps {
  part: ReconcilePart;
  departmentName: string;
  /** Mọi giấy backend đã xét (map `documents` của kết quả đối chiếu). */
  documents: Record<string, ReconcileDocument>;
  isSaving: boolean;
  onClose: () => void;
  /** `[id…]` ghép tay; `[]` không có giấy; `null` trả về cho máy gợi ý. */
  onSave: (documents: string[] | null) => void;
}

const DAY_MS = 86_400_000;

/**
 * FE-53 — ghép tay 1 phần dòng (dòng × khoa) với giấy tờ. Chỉ liệt kê giấy CÙNG KHOA (backend chặn khác khoa, 400);
 * giấy đúng loại cần (theo quy tắc 4.2bis) xếp trước, rồi theo ngày gần nhất. Mount mới mỗi lần mở (key theo phần).
 */
export function ReconcileMatchModal({ part, departmentName, documents, isSaving, onClose, onSave }: ReconcileMatchModalProps) {
  const [selected, setSelected] = useState<string[]>(part.documents);
  const [showAllTypes, setShowAllTypes] = useState(false);

  const candidates = useMemo(() => {
    const lineTime = new Date(part.date).getTime();
    return Object.values(documents)
      .filter((d) => d.department === part.department)
      .map((d) => ({ doc: d, rightType: d.subType === part.expectedSubType, gap: Math.round(Math.abs(new Date(d.date).getTime() - lineTime) / DAY_MS) }))
      .sort((a, b) => Number(b.rightType) - Number(a.rightType) || a.gap - b.gap || a.doc.documentCode.localeCompare(b.doc.documentCode));
  }, [documents, part]);
  const visible = candidates.filter((c) => showAllTypes || c.rightType || selected.includes(c.doc.id));
  const hiddenCount = candidates.length - visible.length;
  const isPersisted = part.origin !== null && part.origin !== "SUGGESTED";

  const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <AppModal
      open
      onClose={onClose}
      size="lg"
      title={`Ghép giấy cho dòng ${part.rowKey}`}
      description={`${formatStatementDate(part.date)} · ${part.description} · ${formatMoney(part.amount)} đ · ${departmentName} · cần ${RECONCILE_SUBTYPE_LABELS[part.expectedSubType] ?? part.expectedSubType}`}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            Huỷ
          </Button>
          {isPersisted && (
            <Button variant="secondary" onClick={() => onSave(null)} disabled={isSaving} title="Bỏ cặp ghép đã lưu, để máy gợi ý lại">
              Để máy gợi ý
            </Button>
          )}
          <Button variant="secondary" onClick={() => onSave([])} disabled={isSaving}>
            Không có giấy
          </Button>
          <Button onClick={() => onSave(selected)} loading={isSaving} disabled={selected.length === 0}>
            Lưu ghép
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Hiện tại:{" "}
          {part.origin ? RECONCILE_ORIGIN_LABELS[part.origin] : "chưa có giấy"}
          {part.documents.length ? ` — ${part.documents.map((id) => documents[id]?.documentCode ?? id).join(", ")}` : ""}. Chỉ giấy cùng khoa;
          giấy đã ghép ở bảng kê tháng khác không có trong danh sách.
        </p>
        <div className="max-h-72 overflow-y-auto rounded-md border border-border" data-testid="reconcile-candidates">
          {visible.map(({ doc, rightType, gap }) => (
            <label key={doc.id} className="flex cursor-pointer items-start gap-2 border-b border-border px-3 py-2 text-sm last:border-b-0 hover:bg-muted">
              <input type="checkbox" className="mt-1" checked={selected.includes(doc.id)} onChange={() => toggle(doc.id)} aria-label={doc.documentCode} />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{doc.documentCode}</span>{" "}
                <span className={rightType ? "text-muted-foreground" : "text-warning"}>
                  · {RECONCILE_SUBTYPE_LABELS[doc.subType] ?? doc.subType}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {formatDocumentDate(doc.date)} (lệch {gap} ngày) · {doc.content || doc.title}
                </span>
              </span>
              <span className="whitespace-nowrap font-medium">{formatMoney(doc.amount)}</span>
            </label>
          ))}
          {visible.length === 0 && <p className="p-3 text-sm text-muted-foreground">Không có giấy cùng khoa trong khoảng ngày đang xét.</p>}
        </div>
        {hiddenCount > 0 && (
          <button type="button" className="text-xs text-primary hover:underline" onClick={() => setShowAllTypes(true)}>
            Hiện thêm {hiddenCount} giấy khác loại
          </button>
        )}
      </div>
    </AppModal>
  );
}
