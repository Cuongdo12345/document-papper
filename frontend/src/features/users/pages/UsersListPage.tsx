import { useState } from "react";
import { Plus, Pencil, ShieldCheck, ShieldOff, KeyRound, Laptop, Ban, RotateCcw, ImageUp } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { FilterBar } from "@/components/shared/FilterBar";
import { DataTable, type DataTableColumn } from "@/components/shared/DataTable";
import { Pagination } from "@/components/shared/Pagination";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { BatchActionBar } from "@/components/shared/BatchActionBar";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { TableCard } from "@/components/shared/TableCard";
import { TwoLineCell } from "@/components/shared/TwoLineCell";
import { RowActionsMenu, RowMenuItem, RowMenuSeparator } from "@/components/shared/RowActionsMenu";
import { Button } from "@/components/ui/button";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";
import { useRowSelection } from "@/hooks/useRowSelection";
import { useUsers } from "@/features/users/hooks/useUsers";
import { useDisableUser } from "@/features/users/hooks/useDisableUser";
import { useBulkDeleteUser } from "@/features/users/hooks/useBulkDeleteUser";
import { useRestoreUser } from "@/features/users/hooks/useRestoreUser";
import { useBulkRestoreUser } from "@/features/users/hooks/useBulkRestoreUser";
import { useRoles } from "@/features/rbac/hooks/useRoles";
import { UserFormDrawer } from "@/features/users/components/UserFormDrawer";
import { AssignRoleModal } from "@/features/users/components/AssignRoleModal";
import { ResetPasswordModal } from "@/features/users/components/ResetPasswordModal";
import { UserAvatarModal } from "@/features/users/components/UserAvatarModal";
import { useResetUserTwoFactor } from "@/features/users/hooks/useResetUserTwoFactor";
import { UserSessionsModal } from "@/features/users/components/UserSessionsModal";
import { useDebounce } from "@/hooks/useDebounce";
import { parseApiError } from "@/utils/parseApiError";
import { splitSelectionByActive } from "@/utils/splitSelectionByActive";
import type { GetUsersParams, UserListItem } from "@/types/user.types";

const LIMIT = 10;

export function UsersListPage() {
  const { hasPermission, hasAnyPermission } = usePermission();
  // [MỞ RỘNG 2026-09-17, DEV-062] 2 permission khác nhau cho 2 nút hàng loạt,
  // khớp đúng guard nút từng dòng (USER_DELETE cho vô hiệu hoá, USER_RESTORE
  // riêng cho khôi phục — khác 5 domain kia đều dùng chung 1 *_UPDATE).
  const canBulkDelete = hasPermission(PERMISSIONS.USER_DELETE);
  const canBulkRestore = hasPermission(PERMISSIONS.USER_RESTORE);
  const canBulkAct = canBulkDelete || canBulkRestore;

  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [isActiveFilter, setIsActiveFilter] = useState<"true" | "false" | "all">("true");
  const [sortBy, setSortBy] = useState<GetUsersParams["sortBy"]>("createdAt");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const debouncedKeyword = useDebounce(keyword);

  function handleSortChange(key: string) {
    if (key === sortBy) {
      setOrder((o) => (o === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(key as GetUsersParams["sortBy"]);
      setOrder("asc");
    }
    setPage(1);
  }

  const [formState, setFormState] = useState<{ open: boolean; user?: UserListItem }>({ open: false });
  const [assignRoleTarget, setAssignRoleTarget] = useState<UserListItem | null>(null);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<UserListItem | null>(null);
  const [avatarTarget, setAvatarTarget] = useState<UserListItem | null>(null);
  const [resetTwoFactorTarget, setResetTwoFactorTarget] = useState<UserListItem | null>(null);
  const [sessionsTarget, setSessionsTarget] = useState<UserListItem | null>(null);
  const [disableTarget, setDisableTarget] = useState<UserListItem | null>(null);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);
  const [batchRestoreOpen, setBatchRestoreOpen] = useState(false);

  const params: GetUsersParams = {
    page,
    limit: LIMIT,
    keyword: debouncedKeyword || undefined,
    role: roleFilter || undefined,
    isActive: isActiveFilter,
    sortBy,
    order,
  };
  const query = useUsers(params);
  const rolesQuery = useRoles();
  const disableMutation = useDisableUser();
  const restoreMutation = useRestoreUser();
  const resetTwoFactorMutation = useResetUserTwoFactor();
  const bulkDeleteMutation = useBulkDeleteUser();
  const bulkRestoreMutation = useBulkRestoreUser();

  const users = query.data?.data ?? [];
  const pagination = query.data?.pagination;
  const selection = useRowSelection(users.map((u) => u._id));
  const { activeIds, inactiveIds } = splitSelectionByActive(users, selection.selectedIds, (r) => !!r.isActive);
  // `GET /users` KHÔNG populate `role` (chỉ ObjectId thô) — resolve tên qua
  // danh sách Role riêng (types/user.types.ts).
  const roleNameById = new Map((rolesQuery.data ?? []).map((r) => [r._id, r.name]));

  const columns: DataTableColumn<UserListItem>[] = [
    // [FE-58 GĐ8] Họ tên + tên đăng nhập gộp 1 ô 2 dòng (bỏ 1 cột); Email/Ngày tạo ẩn khi màn hẹp — email chuyển xuống dòng phụ.
    {
      key: "fullName",
      header: "Người dùng",
      sortKey: "fullName",
      className: "max-w-[20rem]",
      render: (row) => (
        <TwoLineCell
          subMono={false}
          title={row.fullName}
          sub={
            <>
              <span className="font-mono">{row.username}</span>
              {row.email && <span className="2xl:hidden"> · {row.email}</span>}
            </>
          }
        />
      ),
    },
    { key: "email", header: "Email", hideBelow: "2xl", wrap: true, render: (row) => row.email ?? "—" },
    { key: "role", header: "Vai trò", render: (row) => roleNameById.get(row.role) ?? "—" },
    { key: "department", header: "Khoa/Phòng", wrap: true, render: (row) => row.department?.name ?? "—" },
    {
      key: "isActive",
      header: "Trạng thái",
      render: (row) => (
        <StatusBadge variant={row.isActive ? "success" : "destructive"}>{row.isActive ? "Hoạt động" : "Đã khoá"}</StatusBadge>
      ),
    },
    {
      key: "createdAt",
      header: "Ngày tạo",
      hideBelow: "2xl",
      sortKey: "createdAt",
      render: (row) => (row.createdAt ? new Date(row.createdAt).toLocaleDateString("vi-VN") : "—"),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Người dùng"
        description="Quản lý tài khoản và phân quyền."
        actions={
          <PermissionGuard permission={PERMISSIONS.USER_CREATE}>
            <Button size="sm" onClick={() => setFormState({ open: true })}>
              <Plus /> Tạo mới
            </Button>
          </PermissionGuard>
        }
      />

      {canBulkAct && (
        <BatchActionBar
          count={selection.selectedIds.size}
          onClear={selection.clear}
          onDelete={canBulkDelete && activeIds.length > 0 ? () => setBatchDeleteOpen(true) : undefined}
          onRestore={canBulkRestore && inactiveIds.length > 0 ? () => setBatchRestoreOpen(true) : undefined}
          isLoading={bulkDeleteMutation.isPending || bulkRestoreMutation.isPending}
        />
      )}

      {/*
        [Pass 3a, UI_DESIGN_SYSTEM.md Mục 4/9.3, FE-27] — THÍ ĐIỂM: FilterBar
        + DataTable gộp vào 1 khung viền ngoài duy nhất (thay vì 2 "card"
        riêng cách đều nhau) — filter là toolbar điều khiển bảng bên dưới nó,
        không phải khối ngang hàng độc lập. `divide-y` tự chèn 1 border-b
        đúng ranh giới filter/bảng. Chỉ trang này dùng pattern mới — 31 trang
        khác giữ nguyên `FilterBar` "standalone" mặc định.
      */}
      <TableCard title="Danh sách người dùng">
      <FilterBar
        variant="embedded"
        onReset={() => {
          setKeyword("");
          setRoleFilter("");
          setIsActiveFilter("true");
          setPage(1);
        }}
      >
        <div className="min-w-48 space-y-1.5">
          <label htmlFor="user-search" className="text-xs font-medium text-muted-foreground">
            Tìm kiếm (username)
          </label>
          <input
            id="user-search"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
            placeholder="Nhập tên đăng nhập..."
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        <div className="min-w-40 space-y-1.5">
          <label htmlFor="user-role-filter" className="text-xs font-medium text-muted-foreground">
            Vai trò
          </label>
          <select
            id="user-role-filter"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Tất cả</option>
            {rolesQuery.data?.map((r) => (
              <option key={r._id} value={r._id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-36 space-y-1.5">
          <label htmlFor="user-active-filter" className="text-xs font-medium text-muted-foreground">
            Trạng thái
          </label>
          <select
            id="user-active-filter"
            value={isActiveFilter}
            onChange={(e) => {
              setIsActiveFilter(e.target.value as "true" | "false" | "all");
              setPage(1);
            }}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="all">Tất cả</option>
            <option value="true">Hoạt động</option>
            <option value="false">Đã khoá</option>
          </select>
        </div>
      </FilterBar>

      <DataTable
        columns={columns}
        data={users}
        keyExtractor={(row) => row._id}
        isLoading={query.isLoading}
        isError={query.isError}
        errorMessage={query.error ? parseApiError(query.error).message : undefined}
        onRetry={() => query.refetch()}
        emptyTitle="Chưa có user nào"
        emptyMessage="Tạo user đầu tiên hoặc điều chỉnh lại bộ lọc."
        sortBy={sortBy}
        order={order}
        onSortChange={handleSortChange}
        selection={
          canBulkAct
            ? { selectedIds: selection.selectedIds, onToggleRow: selection.toggleRow, onToggleAll: selection.toggleAll }
            : undefined
        }
        // [FE-58 GĐ8] Nút chính "Sửa" để riêng; 6–7 thao tác còn lại gọn vào menu "⋯" (trước đây 8 nút icon → cột Hành động rộng ~300px).
        rowActions={(row) => (
          <div className="flex justify-end gap-1">
            <PermissionGuard permission={PERMISSIONS.USER_UPDATE}>
              <Button variant="ghost" size="sm" onClick={() => setFormState({ open: true, user: row })} aria-label="Sửa">
                <Pencil />
              </Button>
            </PermissionGuard>
            {hasAnyPermission([
              PERMISSIONS.USER_UPDATE,
              PERMISSIONS.USER_ASSIGN_ROLE,
              PERMISSIONS.USER_RESET_PASSWORD,
              ...(row.twoFactorEnabled ? [PERMISSIONS.USER_RESET_2FA] : []),
              PERMISSIONS.SESSION_VIEW_ALL,
              row.isActive ? PERMISSIONS.USER_DELETE : PERMISSIONS.USER_RESTORE,
            ]) && (
              <RowActionsMenu>
                {/* [MỚI DEV-079] Dùng lại permission USER_UPDATE — cùng nhóm quyền với nút "Sửa". */}
                <PermissionGuard permission={PERMISSIONS.USER_UPDATE}>
                  <RowMenuItem icon={ImageUp} onSelect={() => setAvatarTarget(row)}>
                    Ảnh đại diện
                  </RowMenuItem>
                </PermissionGuard>
                <PermissionGuard permission={PERMISSIONS.USER_ASSIGN_ROLE}>
                  <RowMenuItem icon={ShieldCheck} onSelect={() => setAssignRoleTarget(row)}>
                    Gán role
                  </RowMenuItem>
                </PermissionGuard>
                <PermissionGuard permission={PERMISSIONS.USER_RESET_PASSWORD}>
                  <RowMenuItem icon={KeyRound} onSelect={() => setResetPasswordTarget(row)}>
                    Đặt lại mật khẩu
                  </RowMenuItem>
                </PermissionGuard>
                {row.twoFactorEnabled && (
                  <PermissionGuard permission={PERMISSIONS.USER_RESET_2FA}>
                    <RowMenuItem icon={ShieldOff} onSelect={() => setResetTwoFactorTarget(row)}>
                      Tắt xác thực 2 lớp
                    </RowMenuItem>
                  </PermissionGuard>
                )}
                <PermissionGuard permission={PERMISSIONS.SESSION_VIEW_ALL}>
                  <RowMenuItem icon={Laptop} onSelect={() => setSessionsTarget(row)}>
                    Xem phiên đăng nhập
                  </RowMenuItem>
                </PermissionGuard>
                {row.isActive ? (
                  <PermissionGuard permission={PERMISSIONS.USER_DELETE}>
                    <RowMenuSeparator />
                    <RowMenuItem icon={Ban} destructive onSelect={() => setDisableTarget(row)}>
                      Vô hiệu hoá
                    </RowMenuItem>
                  </PermissionGuard>
                ) : (
                  <PermissionGuard permission={PERMISSIONS.USER_RESTORE}>
                    <RowMenuSeparator />
                    <RowMenuItem icon={RotateCcw} onSelect={() => restoreMutation.mutate(row._id)}>
                      Khôi phục
                    </RowMenuItem>
                  </PermissionGuard>
                )}
              </RowActionsMenu>
            )}
          </div>
        )}
      />
        {pagination && (
          <Pagination
            embedded
            page={pagination.page}
            limit={pagination.limit}
            total={pagination.total}
            totalPages={pagination.totalPages}
            onPageChange={setPage}
          />
        )}
      </TableCard>

      <UserFormDrawer open={formState.open} onClose={() => setFormState({ open: false })} user={formState.user} />
      <AssignRoleModal open={!!assignRoleTarget} onClose={() => setAssignRoleTarget(null)} user={assignRoleTarget} />
      <ResetPasswordModal open={!!resetPasswordTarget} onClose={() => setResetPasswordTarget(null)} user={resetPasswordTarget} />
      <UserAvatarModal open={!!avatarTarget} onClose={() => setAvatarTarget(null)} user={avatarTarget} />
      <UserSessionsModal open={!!sessionsTarget} onClose={() => setSessionsTarget(null)} user={sessionsTarget} />

      <ConfirmDialog
        open={!!resetTwoFactorTarget}
        onClose={() => setResetTwoFactorTarget(null)}
        onConfirm={() => {
          if (!resetTwoFactorTarget) return;
          resetTwoFactorMutation.mutate(resetTwoFactorTarget._id, { onSuccess: () => setResetTwoFactorTarget(null) });
        }}
        title="Tắt xác thực 2 lớp"
        message={`Tắt xác thực 2 lớp cho tài khoản "${resetTwoFactorTarget?.username}"? Dùng khi user mất quyền truy cập email nhận mã OTP.`}
        danger
        isLoading={resetTwoFactorMutation.isPending}
      />

      <ConfirmDialog
        open={!!disableTarget}
        onClose={() => setDisableTarget(null)}
        onConfirm={() => {
          if (!disableTarget) return;
          disableMutation.mutate(disableTarget._id, { onSuccess: () => setDisableTarget(null) });
        }}
        title="Vô hiệu hoá user"
        message={`Vô hiệu hoá tài khoản "${disableTarget?.username}"? User sẽ bị đăng xuất khỏi mọi thiết bị ngay lập tức.`}
        danger
        isLoading={disableMutation.isPending}
      />

      <ConfirmDialog
        open={batchDeleteOpen}
        onClose={() => setBatchDeleteOpen(false)}
        onConfirm={() => {
          bulkDeleteMutation.mutate(activeIds, {
            onSuccess: () => {
              setBatchDeleteOpen(false);
              selection.clear();
            },
          });
        }}
        title="Vô hiệu hoá user đã chọn"
        message={`Vô hiệu hoá ${activeIds.length} tài khoản đã chọn? Các user sẽ bị đăng xuất khỏi mọi thiết bị ngay lập tức. Tài khoản ADMIN sẽ không bị ảnh hưởng.`}
        danger
        isLoading={bulkDeleteMutation.isPending}
      />

      <ConfirmDialog
        open={batchRestoreOpen}
        onClose={() => setBatchRestoreOpen(false)}
        onConfirm={() => {
          bulkRestoreMutation.mutate(inactiveIds, {
            onSuccess: () => {
              setBatchRestoreOpen(false);
              selection.clear();
            },
          });
        }}
        title="Khôi phục user đã chọn"
        message={`Khôi phục ${inactiveIds.length} tài khoản đã chọn?`}
        isLoading={bulkRestoreMutation.isPending}
      />
    </div>
  );
}
