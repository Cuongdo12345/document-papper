import { Building2 } from "lucide-react";
import { useDepartments } from "@/features/departments/hooks/useDepartments";

interface DashboardScopePickerProps {
  /** Id khoa/phòng đang xem; rỗng = toàn hệ thống (ADMIN) hoặc chưa chọn (người chỉ được xem theo khoa). */
  value: string;
  onChange: (departmentId: string) => void;
  /** ADMIN có thêm lựa chọn "Toàn hệ thống"; người có quyền xem mọi khoa nhưng không phải ADMIN (IT) bắt buộc chọn 1 khoa. */
  allowAll: boolean;
}

/**
 * [FE-67] Ô chọn PHẠM VI số liệu của tab Tổng quan — thay cho khối "Xem theo khoa/phòng khác" (FE-09/DEV-043) từng vẽ lại
 * gần y nguyên cả dashboard (thẻ KPI + biểu đồ + Tài liệu mới nhất) ngay dưới bộ widget toàn hệ thống. Giờ chỉ có MỘT bộ
 * widget; chọn khoa thì chính bộ đó đổi sang số liệu của khoa. Quyền xem không đổi (cùng điều kiện `canDrilldownOtherDepartments`).
 */
export function DashboardScopePicker({ value, onChange, allowAll }: DashboardScopePickerProps) {
  const departmentsQuery = useDepartments({ limit: 100, sortBy: "code", order: "asc" });
  const departments = departmentsQuery.data?.data ?? [];

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card px-4 py-3 shadow-xs">
      <label htmlFor="dashboard-scope" className="flex items-center gap-2 text-sm font-medium text-foreground">
        <Building2 className="size-4 text-muted-foreground" aria-hidden="true" />
        Phạm vi số liệu
      </label>
      <select
        id="dashboard-scope"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none transition-colors hover:border-primary/40 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring sm:max-w-sm"
      >
        <option value="">{allowAll ? "Toàn hệ thống" : "-- Chọn khoa/phòng --"}</option>
        {departments.map((d) => (
          <option key={d._id} value={d._id}>
            {d.code} — {d.name}
          </option>
        ))}
      </select>
      {allowAll && value && (
        <button type="button" onClick={() => onChange("")} className="text-sm font-medium text-primary link-hover">
          Về toàn hệ thống
        </button>
      )}
    </div>
  );
}
