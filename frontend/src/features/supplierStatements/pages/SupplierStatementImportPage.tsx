import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Info, Save, ShieldCheck, XCircle } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { FileUpload } from "@/components/shared/FileUpload";
import { LoadingState } from "@/components/shared/LoadingState";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useVendors } from "@/features/vendors/hooks/useVendors";
import { useDepartments } from "@/features/departments/hooks/useDepartments";
import {
  useConfirmSupplierStatement,
  useImportSupplierStatement,
  usePreviewSupplierStatement,
} from "@/features/supplierStatements/hooks/useSupplierStatements";
import { StatementLinesTable } from "@/features/supplierStatements/components/StatementLinesTable";
import { StatementSectionTotals } from "@/features/supplierStatements/components/StatementSectionTotals";
import {
  SECTION_KEYS,
  SECTION_LABELS,
  departmentDisplayName,
  formatMonth,
} from "@/features/supplierStatements/utils/statementLabels";
import { parseApiError } from "@/utils/parseApiError";
import type { StatementPreview, StatementSectionKey } from "@/types/supplierStatement.types";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // khớp `uploadExcel` (backend/src/middlewares/upload.middleware.ts)
const SELECT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * FE-52 phần 3 — `/app/supplier-statements/import`: chọn nhà cung cấp + file → xem trước (không ghi DB) → lưu nháp
 * hoặc lưu và xác nhận. Máy chủ đọc lại file khi lưu (không gửi dòng từ trình duyệt). Dòng chưa gán khoa: lưu nháp
 * rồi chọn khoa ở trang chi tiết (DEV-130 mục 17).
 */
export function SupplierStatementImportPage() {
  const navigate = useNavigate();
  const [vendorId, setVendorId] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [tab, setTab] = useState<StatementSectionKey>("VPP");

  const vendorsQuery = useVendors({ page: 1, limit: 100, isActive: true });
  const vendors = useMemo(() => vendorsQuery.data?.data ?? [], [vendorsQuery.data]);
  const departmentsQuery = useDepartments({ page: 1, limit: 100 });
  const previewMutation = usePreviewSupplierStatement();
  const importMutation = useImportSupplierStatement();
  const confirmMutation = useConfirmSupplierStatement();

  // Chỉ có 1 nhà cung cấp đang hợp tác (hiện là Cường Thịnh) → coi như đã chọn (suy ra lúc render, không setState trong effect).
  const effectiveVendorId = vendorId || (vendors.length === 1 ? vendors[0]._id : "");

  const file = files[0];
  const { mutate: runPreview, reset: resetPreview } = previewMutation;
  // Đổi file hoặc nhà cung cấp → xem trước lại (cảnh báo đơn giá lệch + bảng kê cùng tháng phụ thuộc nhà cung cấp).
  useEffect(() => {
    if (file) runPreview({ file, vendorId: effectiveVendorId || undefined });
    else resetPreview();
  }, [file, effectiveVendorId, runPreview, resetPreview]);

  const departmentNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of departmentsQuery.data?.data ?? []) map.set(d._id, departmentDisplayName(d));
    return map;
  }, [departmentsQuery.data]);
  const departmentLabel = (id: string) => departmentNames.get(id) ?? "Khoa không rõ";

  const preview: StatementPreview | undefined = previewMutation.data;
  const blockedByConfirmed = preview?.existing?.status === "CONFIRMED";
  // DEV-151/FE-77 (L4-04): bản nháp đã có liên kết đối chiếu → nhập đè bị backend chặn (409); báo trước + khoá nút lưu.
  const blockedByLinks = preview?.existing?.status === "DRAFT" && (preview.existing.linkCount ?? 0) > 0;
  const saving = importMutation.isPending || confirmMutation.isPending;
  const canSave = !!preview && !!effectiveVendorId && preview.canSave && !blockedByConfirmed && !blockedByLinks && !saving;
  const canConfirm = canSave && preview!.canConfirm;

  async function handleSave(confirm: boolean) {
    if (!file || !effectiveVendorId) return;
    const saved = await importMutation.mutateAsync({ file, vendorId: effectiveVendorId }).catch(() => null);
    if (!saved) return;
    if (confirm) await confirmMutation.mutateAsync(saved.id).catch(() => null);
    navigate(`/app/supplier-statements/${saved.id}`);
  }

  const fileIssues = preview?.issues ?? [];
  const linesOf = (key: StatementSectionKey) =>
    (preview?.lines ?? [])
      .filter((l) => l.section === key)
      .filter((l) => !onlyProblems || l.errors.length > 0 || l.warnings.length > 0 || l.allocations.length === 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nhập bảng kê công nợ"
        description="Chọn nhà cung cấp và file Excel theo mẫu. Hệ thống đọc file, đối chiếu tổng với bản gốc và gán khoa trước khi lưu."
        breadcrumb={[{ label: "Nhà cung cấp" }, { label: "Bảng kê công nợ", to: "/app/supplier-statements" }, { label: "Nhập" }]}
      />

      <div className="grid gap-4 rounded-lg border border-border p-4 md:grid-cols-[minmax(0,18rem)_1fr]">
        <div className="space-y-1.5">
          <label htmlFor="ss-vendor" className="text-xs font-medium text-muted-foreground">
            Nhà cung cấp <span className="text-destructive">*</span>
          </label>
          <select id="ss-vendor" value={effectiveVendorId} onChange={(e) => setVendorId(e.target.value)} className={SELECT_CLASS}>
            <option value="">— Chọn nhà cung cấp —</option>
            {vendors.map((v) => (
              <option key={v._id} value={v._id}>
                {v.name}
              </option>
            ))}
          </select>
          {vendorsQuery.isError && <p className="text-xs text-destructive">{parseApiError(vendorsQuery.error).message}</p>}
        </div>
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            File bảng kê (.xlsx) <span className="text-destructive">*</span>
          </span>
          <FileUpload
            accept=".xlsx"
            allowedExtensions={[".xlsx"]}
            maxSizeBytes={MAX_FILE_SIZE}
            value={files}
            onChange={setFiles}
            helperText="Theo file mẫu: 2 sheet “Bảng kê VPP và sửa chữa” và “Bảng kê linh kiện”, tối đa 5MB."
          />
        </div>
      </div>

      {previewMutation.isPending && <LoadingState label="Đang đọc bảng kê..." />}

      {previewMutation.isError && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
          <XCircle className="mt-0.5 size-4 shrink-0" /> {parseApiError(previewMutation.error).message}
        </div>
      )}

      {preview && !previewMutation.isPending && (
        <div className="space-y-4" data-testid="statement-preview">
          <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <h2 className="text-base font-semibold">Bảng kê tháng {formatMonth(preview.month, preview.year)}</h2>
            <span className="text-sm text-muted-foreground">{preview.fileName}</span>
            <span className="text-sm text-muted-foreground">
              {preview.lines.length} dòng · {preview.errorCount} lỗi · {preview.warningCount} cảnh báo · {preview.unassignedCount} dòng chưa gán khoa
            </span>
          </div>

          {preview.existing && (
            <div
              className={
                blockedByConfirmed || blockedByLinks
                  ? "flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
                  : "flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm"
              }
            >
              {blockedByConfirmed || blockedByLinks ? <XCircle className="mt-0.5 size-4 shrink-0" /> : <Info className="mt-0.5 size-4 shrink-0 text-warning" />}
              {blockedByConfirmed
                ? `Tháng này đã có bảng kê ĐÃ XÁC NHẬN (${preview.existing.documentCode}). Cần quản trị viên huỷ xác nhận trước khi nhập lại.`
                : blockedByLinks
                  ? `Bản nháp tháng này (${preview.existing.documentCode}) đang có ${preview.existing.linkCount} liên kết đối chiếu với giấy tờ nên KHÔNG nhập đè được: nhập đè sẽ xoá hết các liên kết đó và mọi chỉnh sửa khoa/nhóm/ghi chú đã làm tay. Nếu thật sự muốn làm lại từ đầu, hãy xoá bản nháp ở trang chi tiết rồi nhập lại.`
                  : `Tháng này đã có bản nháp (${preview.existing.documentCode}). Lưu sẽ ghi đè bản nháp đó: các dòng cũ và mọi chỉnh sửa khoa/nhóm/ghi chú đã làm tay bị thay bằng file này, bản cũ KHÔNG được giữ lại.`}
            </div>
          )}

          {preview.sections.length > 0 && <StatementSectionTotals sections={preview.sections} totalAmount={preview.totalAmount} />}

          {fileIssues.length > 0 && (
            <ul className="space-y-1 rounded-lg border border-border p-3 text-sm" data-testid="statement-issues">
              {fileIssues.map((issue, i) => (
                <li key={i} className={issue.level === "error" ? "flex items-start gap-2 text-destructive" : "flex items-start gap-2 text-warning"}>
                  {issue.level === "error" ? <XCircle className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}
                  <span>
                    {issue.section ? `${SECTION_LABELS[issue.section]}: ` : ""}
                    {issue.message}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {preview.lines.length > 0 && (
            <Tabs value={tab} onValueChange={(v) => setTab(v as StatementSectionKey)}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <TabsList>
                  {SECTION_KEYS.map((key) => (
                    <TabsTrigger key={key} value={key}>
                      {SECTION_LABELS[key]} ({preview.lines.filter((l) => l.section === key).length})
                    </TabsTrigger>
                  ))}
                </TabsList>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)} />
                  Chỉ dòng cần xem (lỗi, cảnh báo, chưa gán khoa)
                </label>
              </div>
              {SECTION_KEYS.map((key) => (
                <TabsContent key={key} value={key} className="mt-3 overflow-hidden rounded-lg border border-border">
                  <StatementLinesTable lines={linesOf(key)} departmentLabel={departmentLabel} emptyMessage="Không có dòng nào cần xem." />
                </TabsContent>
              ))}
            </Tabs>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
            {!effectiveVendorId && <span className="text-sm text-muted-foreground">Chọn nhà cung cấp để lưu.</span>}
            {preview.canSave && !preview.canConfirm && !blockedByConfirmed && !blockedByLinks && (
              <span className="text-sm text-muted-foreground">Còn dòng chưa gán khoa: lưu nháp rồi chọn khoa ở trang chi tiết.</span>
            )}
            {!preview.canSave && <span className="text-sm text-destructive">Còn lỗi — sửa file Excel rồi chọn lại file.</span>}
            <Button variant="secondary" onClick={() => handleSave(false)} disabled={!canSave} loading={importMutation.isPending && !confirmMutation.isPending}>
              <Save /> Lưu nháp
            </Button>
            <Button onClick={() => handleSave(true)} disabled={!canConfirm} loading={confirmMutation.isPending}>
              <ShieldCheck /> Lưu và xác nhận
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
