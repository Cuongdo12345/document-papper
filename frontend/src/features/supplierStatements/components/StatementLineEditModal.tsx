import { useMemo, useState } from "react";
import { AppModal } from "@/components/shared/AppModal";
import { Button } from "@/components/ui/button";
import {
  GROUP_KEYS,
  GROUP_LABELS,
  departmentDisplayName,
  formatMoney,
} from "@/features/supplierStatements/utils/statementLabels";
import { splitAmountPreview } from "@/features/supplierStatements/utils/statementAllocation";
import type { Department } from "@/types/department.types";
import type { StatementItemGroup, StatementLine, UpdateStatementLineRequest } from "@/types/supplierStatement.types";

interface StatementLineEditModalProps {
  line: StatementLine & { rowKey: string };
  departments: Department[];
  isSaving: boolean;
  onClose: () => void;
  onSave: (body: UpdateStatementLineRequest) => void;
}

const INPUT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * FE-52 phần 4 — sửa 1 dòng bảng kê nháp: chọn khoa (nhiều khoa = chia đều theo thứ tự chọn, phần lẻ vào khoa đầu —
 * cùng quy tắc backend `splitAmountEvenly`), nhóm, ghi chú. "Nhớ cho lần sau" chỉ bật khi chọn đúng 1 khoa và dòng
 * có tên phòng: thêm tên đó vào tên gọi khác của khoa (user chốt 2026-12-04, quyền SUPPLIER_STATEMENT_UPDATE).
 * Mount mới mỗi lần mở (key theo dòng) nên state khởi tạo thẳng từ dòng, không cần effect.
 */
export function StatementLineEditModal({ line, departments, isSaving, onClose, onSave }: StatementLineEditModalProps) {
  const [selected, setSelected] = useState<string[]>(() => line.allocations.map((a) => a.department));
  const [group, setGroup] = useState<StatementItemGroup>(line.group);
  const [note, setNote] = useState(line.note);
  const [remember, setRemember] = useState(false);
  const [keyword, setKeyword] = useState("");

  const sortedDepartments = useMemo(
    () => [...departments].sort((a, b) => departmentDisplayName(a).localeCompare(departmentDisplayName(b), "vi")),
    [departments],
  );
  const visible = sortedDepartments.filter((d) => {
    if (!keyword.trim()) return true;
    const k = keyword.trim().toLocaleLowerCase("vi");
    return [d.name, d.shortName, d.code, ...(d.aliases ?? [])].some((v) => v?.toLocaleLowerCase("vi").includes(k));
  });
  const byId = new Map(departments.map((d) => [d._id, d]));
  const shares = splitAmountPreview(line.amount, selected.length);
  const canRemember = selected.length === 1 && !!line.rawDepartment;

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function handleSave() {
    const body: UpdateStatementLineRequest = {};
    const original = line.allocations.map((a) => a.department);
    if (selected.join(",") !== original.join(",") || (remember && canRemember)) body.departmentIds = selected;
    if (group !== line.group) body.group = group;
    if (note !== line.note) body.note = note;
    if (remember && canRemember) body.rememberAlias = true;
    if (Object.keys(body).length === 0) return onClose();
    onSave(body);
  }

  return (
    <AppModal
      open
      onClose={onClose}
      size="lg"
      title={`Sửa dòng ${line.rowNumber}`}
      description={`${line.description} · ${formatMoney(line.amount)} đ · tên phòng trên bảng kê: ${line.rawDepartment || "(trống)"}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            Huỷ
          </Button>
          <Button onClick={handleSave} loading={isSaving}>
            Lưu dòng
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Khoa/phòng chịu tiền (chọn nhiều = chia đều)</span>
            {selected.length > 0 && (
              <button type="button" className="text-xs text-primary hover:underline" onClick={() => setSelected([])}>
                Bỏ chọn hết
              </button>
            )}
          </div>
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm theo tên, tên viết tắt, mã hoặc tên gọi khác..."
            className={INPUT_CLASS}
            aria-label="Tìm khoa"
          />
          <div className="max-h-56 overflow-y-auto rounded-md border border-border p-1" data-testid="line-edit-departments">
            {visible.map((d) => (
              <label key={d._id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
                <input type="checkbox" checked={selected.includes(d._id)} onChange={() => toggle(d._id)} />
                <span>{departmentDisplayName(d)}</span>
                <span className="text-xs text-muted-foreground">{d.code}</span>
              </label>
            ))}
            {visible.length === 0 && <p className="p-2 text-sm text-muted-foreground">Không tìm thấy khoa nào.</p>}
          </div>
          {selected.length > 0 ? (
            <ul className="text-xs text-muted-foreground">
              {selected.map((id, i) => (
                <li key={id}>
                  {departmentDisplayName(byId.get(id))}: {formatMoney(shares[i])} đ
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-destructive">Chưa chọn khoa — dòng sẽ ở trạng thái chưa gán (chặn xác nhận).</p>
          )}
        </div>

        <label className={canRemember ? "flex items-start gap-2 text-sm" : "flex items-start gap-2 text-sm text-muted-foreground"}>
          <input type="checkbox" checked={remember && canRemember} disabled={!canRemember} onChange={(e) => setRemember(e.target.checked)} className="mt-0.5" />
          <span>
            Nhớ cho lần sau: thêm “{line.rawDepartment || "…"}” vào tên gọi khác của khoa đã chọn
            {!canRemember && " (chỉ dùng khi chọn đúng 1 khoa)"}. Các dòng chưa gán cùng tên trong bảng kê này được gán luôn.
          </span>
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="line-group" className="text-xs font-medium text-muted-foreground">
              Nhóm mặt hàng
            </label>
            <select id="line-group" value={group} onChange={(e) => setGroup(e.target.value as StatementItemGroup)} className={INPUT_CLASS}>
              {GROUP_KEYS.map((g) => (
                <option key={g} value={g}>
                  {GROUP_LABELS[g]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="line-note" className="text-xs font-medium text-muted-foreground">
              Ghi chú
            </label>
            <input id="line-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={INPUT_CLASS} />
          </div>
        </div>
      </div>
    </AppModal>
  );
}
