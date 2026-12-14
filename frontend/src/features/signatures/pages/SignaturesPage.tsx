import { useState } from "react";
import { Link } from "react-router-dom";
import { Eye, EyeOff, FileUp, Pencil, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { FilterBar } from "@/components/shared/FilterBar";
import { LoadingState } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import { EmptyState } from "@/components/shared/EmptyState";
import { Pagination } from "@/components/shared/Pagination";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { AppModal } from "@/components/shared/AppModal";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Button } from "@/components/ui/button";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { PERMISSIONS } from "@/constants/permissions";
import { useDepartments } from "@/features/departments/hooks/useDepartments";
import { useDeleteSignature, useSignatures, useUpdateSignature } from "@/features/signatures/hooks/useSignatures";
import { SignatureThumb } from "@/features/signatures/components/SignatureThumb";
import { toast } from "@/stores/toastStore";
import { parseApiError } from "@/utils/parseApiError";
import { SIGNATURE_ROLE_LABEL, type SignatureItem, type SignatureRole } from "@/types/signature.types";

const INPUT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const LIMIT = 12;

const deptOf = (s: SignatureItem) => (typeof s.department === "string" ? { _id: s.department, name: s.department, code: "" } : s.department);

/** Thư viện chữ ký khoa/phòng (DEV-145/FE-72): xem, đổi tên người ký, ẩn/hiện, xoá. Nhập mới ở trang "Nhập từ bản scan". */
export function SignaturesPage() {
  const [page, setPage] = useState(1);
  const [department, setDepartment] = useState("");
  const [role, setRole] = useState<"" | SignatureRole>("");
  const [keyword, setKeyword] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState<SignatureItem | null>(null);
  const [deleting, setDeleting] = useState<SignatureItem | null>(null);

  const departments = useDepartments({ page: 1, limit: 200 });
  const { data, isLoading, isError, refetch } = useSignatures({
    page,
    limit: LIMIT,
    department: department || undefined,
    role: role || undefined,
    keyword: keyword.trim() || undefined,
    isActive: showHidden ? undefined : true,
  });
  const updateMutation = useUpdateSignature();
  const deleteMutation = useDeleteSignature();

  const resetFilters = () => {
    setDepartment("");
    setRole("");
    setKeyword("");
    setShowHidden(false);
    setPage(1);
  };

  const toggleActive = (s: SignatureItem) =>
    updateMutation.mutate(
      { id: s._id, body: { isActive: !s.isActive } },
      {
        onSuccess: () => toast.success(s.isActive ? "Đã ẩn chữ ký (giấy cũ vẫn in bình thường)" : "Đã hiện lại chữ ký"),
        onError: (e) => toast.error(parseApiError(e).message),
      },
    );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Chữ ký khoa/phòng"
        description="Thư viện chữ ký đã cắt từ bản scan. Khi lập giấy đề xuất, người dùng chọn chữ ký của khoa/phòng mình để in lên giấy."
        actions={
          <PermissionGuard permission={PERMISSIONS.SIGNATURE_MANAGE}>
            <Button asChild size="sm">
              <Link to="/app/signatures/import">
                <FileUp /> Nhập từ bản scan
              </Link>
            </Button>
          </PermissionGuard>
        }
      />

      <FilterBar onReset={resetFilters}>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Khoa/phòng
          <select
            className={INPUT_CLASS}
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả</option>
            {departments.data?.data.map((d) => (
              <option key={d._id} value={d._id}>
                {d.shortName || d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Vai trò ký
          <select
            className={INPUT_CLASS}
            value={role}
            onChange={(e) => {
              setRole(e.target.value as "" | SignatureRole);
              setPage(1);
            }}
          >
            <option value="">Tất cả</option>
            {(Object.keys(SIGNATURE_ROLE_LABEL) as SignatureRole[]).map((r) => (
              <option key={r} value={r}>
                {SIGNATURE_ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Tên người ký
          <input
            className={INPUT_CLASS}
            value={keyword}
            placeholder="Tìm theo tên…"
            onChange={(e) => {
              setKeyword(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input
            type="checkbox"
            checked={showHidden}
            onChange={(e) => {
              setShowHidden(e.target.checked);
              setPage(1);
            }}
          />
          Hiện cả chữ ký đã ẩn
        </label>
      </FilterBar>

      {isLoading ? (
        <LoadingState variant="skeleton-card" />
      ) : isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : !data || data.data.length === 0 ? (
        <EmptyState title="Chưa có chữ ký nào" message="Nhập chữ ký từ file PDF scan các giấy đề xuất đã ký." />
      ) : (
        <>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.data.map((s) => {
              const dept = deptOf(s);
              return (
                <li key={s._id} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-xs">
                  <SignatureThumb id={s._id} alt={`Chữ ký ${s.signerName}`} />
                  <div className="min-w-0 space-y-1">
                    <p className="truncate font-medium" title={s.signerName}>
                      {s.signerName}
                    </p>
                    <p className="truncate text-sm text-muted-foreground" title={dept.name}>
                      {dept.name}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge variant="primary">{SIGNATURE_ROLE_LABEL[s.role]}</StatusBadge>
                      {!s.isActive && <StatusBadge variant="warning">Đã ẩn</StatusBadge>}
                    </div>
                    {s.sourceFile && (
                      <p className="truncate text-xs text-muted-foreground" title={s.sourceFile}>
                        Nguồn: {s.sourceFile}
                        {s.sourcePage ? ` · tr.${s.sourcePage}` : ""}
                      </p>
                    )}
                  </div>
                  <PermissionGuard permission={PERMISSIONS.SIGNATURE_MANAGE}>
                    <div className="mt-auto flex gap-1">
                      <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(s)} aria-label={`Sửa ${s.signerName}`}>
                        <Pencil /> Sửa
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => toggleActive(s)} disabled={updateMutation.isPending}>
                        {s.isActive ? <EyeOff /> : <Eye />} {s.isActive ? "Ẩn" : "Hiện"}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setDeleting(s)} aria-label={`Xoá ${s.signerName}`}>
                        <Trash2 className="text-destructive" /> Xoá
                      </Button>
                    </div>
                  </PermissionGuard>
                </li>
              );
            })}
          </ul>
          <Pagination
            page={data.pagination?.page ?? page}
            limit={data.pagination?.limit ?? LIMIT}
            total={data.pagination?.total ?? data.data.length}
            totalPages={data.pagination?.totalPages ?? 1}
            onPageChange={setPage}
          />
        </>
      )}

      {editing && <EditSignatureModal key={editing._id} signature={editing} onClose={() => setEditing(null)} />}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Xoá chữ ký"
        message={`Xoá chữ ký của "${deleting?.signerName ?? ""}"? Nếu chữ ký đang được dùng trên giấy nào đó, hệ thống sẽ từ chối — hãy chọn "Ẩn" thay vì xoá.`}
        confirmLabel="Xoá"
        danger
        isLoading={deleteMutation.isPending}
        onConfirm={() => {
          if (!deleting) return;
          deleteMutation.mutate(deleting._id, {
            onSuccess: () => {
              toast.success("Đã xoá chữ ký");
              setDeleting(null);
            },
            onError: (e) => {
              toast.error(parseApiError(e).message);
              setDeleting(null);
            },
          });
        }}
      />
    </div>
  );
}

function EditSignatureModal({ signature, onClose }: { signature: SignatureItem; onClose: () => void }) {
  const [name, setName] = useState(signature.signerName);
  const [role, setRole] = useState<SignatureRole>(signature.role);
  const mutation = useUpdateSignature();
  const trimmed = name.trim();

  return (
    <AppModal
      open
      onClose={onClose}
      title="Sửa chữ ký"
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={mutation.isPending}>
            Huỷ
          </Button>
          <Button
            type="button"
            size="sm"
            loading={mutation.isPending}
            disabled={trimmed.length < 2 || (trimmed === signature.signerName && role === signature.role)}
            onClick={() =>
              mutation.mutate(
                { id: signature._id, body: { signerName: trimmed, role } },
                {
                  onSuccess: () => {
                    toast.success("Đã cập nhật chữ ký");
                    onClose();
                  },
                  onError: (e) => toast.error(parseApiError(e).message),
                },
              )
            }
          >
            Lưu
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <SignatureThumb id={signature._id} alt={`Chữ ký ${signature.signerName}`} />
        <label className="flex flex-col gap-1 text-sm">
          Tên người ký
          <input className={INPUT_CLASS} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Vai trò ký
          <select className={INPUT_CLASS} value={role} onChange={(e) => setRole(e.target.value as SignatureRole)}>
            {(Object.keys(SIGNATURE_ROLE_LABEL) as SignatureRole[]).map((r) => (
              <option key={r} value={r}>
                {SIGNATURE_ROLE_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </AppModal>
  );
}
