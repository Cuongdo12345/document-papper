import type { ReactNode } from "react";
import { AlertTriangle, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  GROUP_LABELS,
  formatMoney,
  formatStatementDate,
} from "@/features/supplierStatements/utils/statementLabels";
import type { StatementLine } from "@/types/supplierStatement.types";

export type StatementTableLine = StatementLine & { errors?: string[]; rowKey?: string };

interface StatementLinesTableProps {
  lines: StatementTableLine[];
  /** Tên hiển thị của 1 khoa theo id (VD tên viết tắt hoặc mã). */
  departmentLabel: (id: string) => string;
  /** Thay ô "Khoa" mặc định (trang chi tiết: ô chọn khoa khi còn nháp). */
  renderDepartmentCell?: (line: StatementTableLine) => ReactNode;
  /** Cột thao tác cuối dòng (trang chi tiết). */
  renderActions?: (line: StatementTableLine) => ReactNode;
  emptyMessage?: string;
}

/** Ô khoa mặc định: 1 khoa = tên khoa; nhiều khoa = "Chia N khoa" + từng phần; rỗng = "Chưa gán khoa". */
export function AllocationSummary({ line, departmentLabel }: { line: StatementLine; departmentLabel: (id: string) => string }) {
  if (!line.allocations.length) {
    return <span className="font-medium text-destructive">Chưa gán khoa</span>;
  }
  if (line.allocations.length === 1) return <span>{departmentLabel(line.allocations[0].department)}</span>;
  return (
    <div className="space-y-0.5">
      <div className="text-xs font-medium text-muted-foreground">Chia {line.allocations.length} khoa</div>
      {line.allocations.map((a) => (
        <div key={a.department} className="text-xs">
          {departmentLabel(a.department)}: {formatMoney(a.amount)}
        </div>
      ))}
    </div>
  );
}

/**
 * FE-52 — bảng dòng bảng kê dùng chung cho màn xem trước (chỉ đọc, có lỗi) và trang chi tiết (sửa được).
 * Dòng có lỗi nền đỏ nhạt, có cảnh báo nền vàng nhạt; lỗi/cảnh báo ghi ngay dưới diễn giải.
 */
export function StatementLinesTable({
  lines,
  departmentLabel,
  renderDepartmentCell,
  renderActions,
  emptyMessage = "Không có dòng nào.",
}: StatementLinesTableProps) {
  if (!lines.length) {
    return <p className="p-6 text-center text-sm text-muted-foreground">{emptyMessage}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-240 text-sm" data-testid="statement-lines">
        <thead className="bg-muted/50 text-xs text-muted-foreground">
          <tr className="text-left">
            <th className="px-3 py-2 font-medium">Hàng</th>
            <th className="px-3 py-2 font-medium">Ngày</th>
            <th className="px-3 py-2 font-medium">Tên phòng</th>
            <th className="px-3 py-2 font-medium">Khoa</th>
            <th className="px-3 py-2 font-medium">Diễn giải</th>
            <th className="px-3 py-2 text-right font-medium">SL</th>
            <th className="px-3 py-2 text-right font-medium">Đơn giá</th>
            <th className="px-3 py-2 text-right font-medium">Thành tiền</th>
            <th className="px-3 py-2 font-medium">Nhóm</th>
            {renderActions && <th className="px-3 py-2" />}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {lines.map((line) => {
            const errors = line.errors ?? [];
            return (
              <tr
                key={`${line.section}-${line.rowNumber}`}
                data-row={`${line.section}-${line.rowNumber}`}
                className={cn(
                  "align-top",
                  errors.length > 0 && "bg-destructive/5",
                  errors.length === 0 && line.warnings.length > 0 && "bg-warning/5",
                )}
              >
                <td className="px-3 py-2 text-xs text-muted-foreground">{line.rowNumber}</td>
                <td className="whitespace-nowrap px-3 py-2">{formatStatementDate(line.date)}</td>
                <td className="px-3 py-2">{line.rawDepartment || <span className="text-muted-foreground">—</span>}</td>
                <td className="min-w-40 px-3 py-2">
                  {renderDepartmentCell ? renderDepartmentCell(line) : <AllocationSummary line={line} departmentLabel={departmentLabel} />}
                </td>
                <td className="min-w-56 px-3 py-2">
                  <div>{line.description}</div>
                  {line.note && <div className="text-xs text-muted-foreground">Ghi chú: {line.note}</div>}
                  {errors.map((e) => (
                    <div key={e} className="mt-0.5 flex items-start gap-1 text-xs text-destructive">
                      <XCircle className="mt-0.5 size-3 shrink-0" /> {e}
                    </div>
                  ))}
                  {line.warnings.map((w) => (
                    <div key={w} className="mt-0.5 flex items-start gap-1 text-xs text-warning">
                      <AlertTriangle className="mt-0.5 size-3 shrink-0" /> {w}
                    </div>
                  ))}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {line.quantity ?? "—"} {line.unit}
                </td>
                <td className="px-3 py-2 text-right">{formatMoney(line.unitPrice)}</td>
                <td className="px-3 py-2 text-right font-medium">{formatMoney(line.amount)}</td>
                <td className="px-3 py-2 text-xs">{GROUP_LABELS[line.group]}</td>
                {renderActions && <td className="px-3 py-2 text-right">{renderActions(line)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
