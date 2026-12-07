import { CheckCircle2, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { SECTION_LABELS, formatMoney } from "@/features/supplierStatements/utils/statementLabels";
import type { StatementSection } from "@/types/supplierStatement.types";

/**
 * FE-52 — thẻ tổng từng phần: tổng các dòng / "Tổng cộng ghi trên PDF" / chênh lệch. Khớp → xanh; lệch → đỏ
 * (backend chặn lưu khi lệch, DEV-130 mục 3.3).
 */
export function StatementSectionTotals({ sections, totalAmount }: { sections: StatementSection[]; totalAmount: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3" data-testid="statement-section-totals">
      {sections.map((s) => {
        const difference = s.totalOriginal === null ? null : s.totalComputed - s.totalOriginal;
        const matched = difference === 0;
        return (
          <div key={s.key} className={cn("rounded-lg border p-3", matched ? "border-border" : "border-destructive/40 bg-destructive/5")}>
            <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
              <span>{SECTION_LABELS[s.key]}</span>
              <span>{s.lineCount} dòng</span>
            </div>
            <div className="mt-1 text-lg font-semibold">{formatMoney(s.totalComputed)} đ</div>
            <div className="mt-1 flex items-center gap-1 text-xs">
              {matched ? (
                <>
                  <CheckCircle2 className="size-3.5 text-success" /> Khớp tổng ghi trên PDF
                </>
              ) : (
                <>
                  <XCircle className="size-3.5 text-destructive" />
                  <span className="text-destructive">
                    {s.totalOriginal === null
                      ? "Thiếu tổng ghi trên PDF"
                      : `PDF ${formatMoney(s.totalOriginal)} · chênh ${formatMoney(difference)}`}
                  </span>
                </>
              )}
            </div>
          </div>
        );
      })}
      <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
        <div className="text-xs font-medium text-muted-foreground">Tổng cộng</div>
        <div className="mt-1 text-lg font-semibold">{formatMoney(totalAmount)} đ</div>
      </div>
    </div>
  );
}
