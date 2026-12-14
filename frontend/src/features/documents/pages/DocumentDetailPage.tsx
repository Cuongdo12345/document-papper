import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Pencil, Trash2, RotateCcw, Send, Check, X, Ban, FlagOff, FileDown, FilePlus2, Building2, UserRound, CalendarPlus, Clock, Hash, Copy,
  Package, BellRing, ArrowLeft, FileText, ScrollText, Files, GitBranch, ChevronRight, History,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { PageHeader } from "@/components/shared/PageHeader";
import { ErrorState } from "@/components/shared/ErrorState";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PermissionGuard } from "@/components/auth/PermissionGuard";
import { usePermission } from "@/hooks/usePermission";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { PERMISSIONS } from "@/constants/permissions";
import { useDocument } from "@/features/documents/hooks/useDocument";
import { useDeleteDocument } from "@/features/documents/hooks/useDeleteDocument";
import { useRestoreDocument } from "@/features/documents/hooks/useRestoreDocument";
import { useDocumentWorkflow } from "@/features/documents/hooks/useDocumentWorkflow";
import { useReportsByProposal } from "@/features/documents/hooks/useReportsByProposal";
import { useExportDocumentPdf } from "@/features/documents/hooks/useExportDocumentPdf";
import { useDocumentPaper } from "@/features/documents/hooks/useDocumentPaper";
import { DocumentPaperPreview } from "@/features/documents/components/DocumentPaperPreview";
import { DocumentPaperEditor } from "@/features/documents/components/DocumentPaperEditor";
import { useAssetLookupItem } from "@/features/assets/hooks/useAssetLookup";
import { assetDetailPath, ASSET_MODULES } from "@/features/assets/constants/assetModule.constants";
import { WorkflowStatusBadge } from "@/features/documents/components/WorkflowStatusBadge";
import { DocumentMetaView } from "@/features/documents/components/DocumentMetaView";
import { DocumentEditModal } from "@/features/documents/components/DocumentEditModal";
import { CreateReportModal } from "@/features/documents/components/CreateReportModal";
import { REPORT_SUBTYPE_FOR_PROPOSAL } from "@/features/documents/utils/documentMeta";
import { SubmitWorkflowModal } from "@/features/documents/components/SubmitWorkflowModal";
import { WorkflowStepsView, WorkflowStepper } from "@/features/documents/components/WorkflowStepsView";
import { CATEGORY_LABEL, SUB_TYPE_LABEL } from "@/features/documents/utils/documentLabels";
import { toast } from "@/stores/toastStore";
import { cn } from "@/lib/utils";
import { WorkflowActionModal } from "@/features/documents/components/WorkflowActionModal";
import { DocumentVersionHistory } from "@/features/documents/components/DocumentVersionHistory";
import {
  useApproveWorkflow,
  useRejectWorkflow,
  useCancelWorkflow,
  useCompleteWorkflow,
} from "@/features/documents/hooks/useWorkflowActions";
import { parseApiError } from "@/utils/parseApiError";

const RELATIVE_FORMAT = new Intl.RelativeTimeFormat("vi", { numeric: "auto" });

/** "5 phút trước" / "hôm qua"… — quá 30 ngày thì hiện ngày tháng đầy đủ. */
function relativeTime(iso: string): string {
  const diffSec = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  if (abs < 60) return "vừa xong";
  if (abs < 3600) return RELATIVE_FORMAT.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return RELATIVE_FORMAT.format(Math.round(diffSec / 3600), "hour");
  if (abs < 86400 * 30) return RELATIVE_FORMAT.format(Math.round(diffSec / 86400), "day");
  return new Date(iso).toLocaleDateString("vi-VN");
}

/** Sao chép mã tài liệu (trình duyệt chặn clipboard trên trang không bảo mật → báo lỗi gọn thay vì im lặng). */
async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    toast.success(`Đã sao chép mã ${code}`);
  } catch {
    toast.error("Không sao chép được — hãy bôi đen mã và sao chép thủ công");
  }
}

/** Một ô thông tin ở thẻ tóm tắt: icon tròn nhạt + nhãn nhỏ + giá trị. */
function Fact({ icon: Icon, label, className, children }: { icon: ComponentType<{ className?: string }>; label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex min-w-0 items-start gap-2.5", className)}>
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground" aria-hidden="true">
        <Icon className="size-4" />
      </span>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="break-words text-foreground">{children}</dd>
      </div>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Đang tải tài liệu...">
      <div className="-mx-6 -mt-6 h-28 animate-pulse bg-accent/40" />
      <div className="h-44 animate-pulse rounded-xl bg-muted" />
      <div className="h-10 animate-pulse rounded-full bg-muted/60" />
      <div className="h-56 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}

export function DocumentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user, hasPermission } = usePermission();
  const isAdmin = useIsAdmin();

  const [editOpen, setEditOpen] = useState(false);
  const [createReportOpen, setCreateReportOpen] = useState(false);
  const [paperEditing, setPaperEditing] = useState(false);
  // [FE-62] Tab đang chọn; `null` = chưa chọn → tự lấy "Bản giấy" nếu có (cho cảm giác xem tờ giấy thật), không thì "Nội dung".
  const [contentTab, setContentTab] = useState<string | null>(null);
  const [sideTab, setSideTab] = useState("workflow");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [cancelWfOpen, setCancelWfOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);

  const documentQuery = useDocument(id);
  const document = documentQuery.data;

  const workflowQuery = useDocumentWorkflow(document?.isActive ? id : undefined);
  // [FE-63] Biên bản đi theo quy trình của giấy đề xuất đã tham chiếu (nếu giấy đó đã có quy trình) → gửi duyệt không phải chọn lại.
  const parentProposalId = document?.category === "REPORT" ? document.referenceTo?.[0]?._id : undefined;
  const parentWorkflowQuery = useDocumentWorkflow(parentProposalId);
  const parentTemplate = parentWorkflowQuery.data?.templateId;
  const inheritedTemplate = parentTemplate && typeof parentTemplate === "object" ? parentTemplate : undefined;
  // [DEV-126/FE-49] Bản giấy theo mẫu giấy (null với loại không có mẫu giấy, VD MANUAL).
  const paperQuery = useDocumentPaper(id, document?.updatedAt, !!document?.isActive);
  const reportsQuery = useReportsByProposal(document?._id, document?.category === "PROPOSAL");
  // [DEV-150/FE-76, L3-06] PDF chỉ in kèm biên bản ĐÃ DUYỆT (approved/completed): nút "kèm biên bản" chỉ hiện khi có biên bản như vậy.
  const hasReports =
    document?.category === "PROPOSAL" &&
    (reportsQuery.data ?? []).some((r) => r.workflowStatus === "approved" || r.workflowStatus === "completed");
  // FE-44: tra cứu chung (backend chỉ trả tài sản thuộc loại người dùng được xem; loại khác → 404 → hiện id thô như trước).
  const assetQuery = useAssetLookupItem(
    document?.relatedAsset,
    hasPermission(PERMISSIONS.IT_ASSET_VIEW) || hasPermission(PERMISSIONS.MEDICAL_ASSET_VIEW),
  );

  const deleteMutation = useDeleteDocument();
  const restoreMutation = useRestoreDocument();
  const exportPdfMutation = useExportDocumentPdf();
  const approveMutation = useApproveWorkflow();
  const rejectMutation = useRejectWorkflow();
  const cancelWfMutation = useCancelWorkflow();
  const completeMutation = useCompleteWorkflow();
  const activeContentTab = contentTab ?? (paperQuery.data ? "paper" : "content");

  if (documentQuery.isLoading) return <DetailSkeleton />;
  if (documentQuery.isError || !document) {
    return (
      <ErrorState
        message={documentQuery.error ? parseApiError(documentQuery.error).message : "Không tìm thấy tài liệu"}
        onRetry={() => documentQuery.refetch()}
      />
    );
  }

  const sameDepartment = !!user?.department && document.department?._id === user.department._id;
  // [DEV-126/FE-49] Người có `DOCUMENT_UPDATE_ALL_DEPARTMENTS` sửa được tài liệu khoa khác (backend vẫn kiểm
  // lại; quyền này KHÔNG bỏ khoá "đã duyệt/hoàn tất" — chỉ ADMIN bỏ qua).
  const canEditAcrossDepartments = hasPermission(PERMISSIONS.DOCUMENT_UPDATE_ALL_DEPARTMENTS);

  // [DEV-127/FE-50] "Lập biên bản" cho giấy sửa chữa/thay mực CHƯA có biên bản. Biên bản thuộc khoa của giấy đề xuất, nên
  // chỉ người cùng khoa, ADMIN hoặc người có `DOCUMENT_CREATE_ALL_DEPARTMENTS` mới lập được (backend kiểm lại, 403 nếu thiếu).
  // Mỗi giấy đề xuất chỉ có 1 biên bản đang hoạt động — đã có thì ẩn nút (danh sách bên dưới dẫn tới biên bản đó).
  const canCreateReport =
    document.isActive &&
    document.category === "PROPOSAL" &&
    !!document.department &&
    !!REPORT_SUBTYPE_FOR_PROPOSAL[document.subType] &&
    (isAdmin || sameDepartment || hasPermission(PERMISSIONS.DOCUMENT_CREATE_ALL_DEPARTMENTS)) &&
    reportsQuery.data?.length === 0;

  // FE-05 — điều kiện hiển thị action Duyệt/Từ chối/Huỷ/Hoàn tất, PHẢN CHIẾU
  // ĐÚNG business rule đã xác nhận từ source (`workflow.service.ts`):
  //   - Duyệt/Từ chối: khi workflow "pending" VÀ (role người dùng khớp
  //     `steps[currentStep].role` HOẶC người dùng là ADMIN — xem đề xuất #2,
  //     DEV-038). Backend so khớp y hệt ở `approveStep`/`rejectStep` — FE
  //     tính lại đây CHỈ để ẩn/hiện nút, backend vẫn tự kiểm tra lại khi
  //     nhận request, không tin tưởng mù quáng phía FE.
  //   - Huỷ: CHỈ người tạo document, CHỈ khi CHƯA có bước nào được duyệt
  //     (`currentStep===0 && steps[0].status==="pending"` — khớp
  //     `cancelWorkflow()`).
  //   - Hoàn tất: CHỈ người tạo document, CHỈ khi workflow đã "approved"
  //     toàn bộ (khớp `completeWorkflow()`).
  const wf = workflowQuery.data;
  const isCreator = !!user?._id && document.createdBy?._id === user._id;
  const currentStepRole = wf ? wf.steps[wf.currentStep]?.role : undefined;
  const isRoleMatch = !!currentStepRole && currentStepRole === user?.role?.name;
  // [DEV-149/L2-01] Bước "cùng khoa" (trưởng khoa): người không phải ADMIN chỉ duyệt/từ chối khi cùng khoa với tài liệu
  // (backend 403 nếu khác; hộp thư chờ duyệt cũng đã lọc theo khoa).
  const currentStepNeedsSameDepartment = !!wf && !!wf.steps[wf.currentStep]?.sameDepartment;
  // ⚠️ NÂNG CẤP (2026-09-10, DEV-038 đề xuất #2 — user yêu cầu làm tiếp):
  // trước đây ADMIN KHÔNG thấy nút Duyệt/Từ chối trừ khi role của chính
  // ADMIN khớp `step.role` — nếu toàn bộ user mang role đó bị vô hiệu
  // hoá/nghỉ, KHÔNG AI (kể cả ADMIN) có cách xử lý document kẹt lại. Backend
  // (`approveStep`/`rejectStep`) giờ cho ADMIN "duyệt/từ chối thay" — FE
  // phải hiện nút tương ứng thì tính năng mới dùng được, nếu không backend
  // hỗ trợ nhưng không ai bấm được (cùng lớp lỗi với đề xuất #1: backend có
  // sẵn nhưng UI chặn mất).
  const isOverrideApproval = isAdmin && !isRoleMatch;
  const canApproveOrReject =
    !!wf &&
    wf.status === "pending" &&
    !!currentStepRole &&
    (isAdmin || (isRoleMatch && (!currentStepNeedsSameDepartment || sameDepartment)));
  // [DEV-142/FE-65] Biên bản chỉ duyệt được sau khi giấy đề xuất duyệt xong (backend chặn 400; FE ẩn trước cho khỏi bấm rồi báo lỗi).
  // Từ chối vẫn được. Thiếu `workflowStatus` (dữ liệu cũ) thì coi như không chặn — backend vẫn là chốt cuối.
  const parentProposal = document.category === "REPORT" ? document.referenceTo?.[0] : undefined;
  const waitingForProposal =
    !!parentProposal?.workflowStatus && parentProposal.workflowStatus !== "approved" && parentProposal.workflowStatus !== "completed";
  // [DEV-149/L2-02] Khoá sửa khi quy trình đang chạy (ADMIN ngoại lệ). Biên bản đang chờ giấy đề xuất duyệt xong thì chưa ai
  // duyệt được nên vẫn sửa được (backend áp cùng quy tắc). Quy trình chưa tải xong → không khoá (backend là chốt cuối).
  const workflowRunning = wf?.status === "pending" && !waitingForProposal;
  const canEdit =
    isAdmin ||
    ((sameDepartment || canEditAcrossDepartments) &&
      document.workflowStatus !== "approved" &&
      document.workflowStatus !== "completed" &&
      !workflowRunning);
  const canCancelWorkflow =
    !!wf && wf.status === "pending" && wf.currentStep === 0 && wf.steps[0]?.status === "pending" && isCreator;
  const canCompleteWorkflow = !!wf && wf.status === "approved" && isCreator;

  // ⚠️ SỬA (2026-09-10, DEV-038 đề xuất #1 — user yêu cầu làm tiếp): trước
  // đây nút Submit CHỈ hiện khi document CHƯA TỪNG submit lần nào
  // (`workflowStatus==="pending" && !workflowQuery.data`) — sau khi 1
  // workflow bị "rejected"/"cancelled", `workflowQuery.data` LUÔN có giá
  // trị (tìm thấy workflow CŨ) nên nút KHÔNG BAO GIỜ hiện lại, dù backend
  // (`submitWorkflow()`) không có guard nào chặn submit lần 2 — comment sẵn
  // có ở `getWorkflowByDocument()` xác nhận đây là use-case CÓ CHỦ Ý: "submit
  // lần đầu bị huỷ, rồi submit lại lần 2 với template khác". Dùng
  // `workflowQuery.notSubmitted` (flag riêng, chính xác hơn `!workflowQuery.data`
  // — không bị "nhấp nháy" hiện nhầm lúc query đang loading) thay vì suy ra
  // từ `workflowStatus`.
  //
  // BR-02 (DEV-091/FE-39, 2026-09-29): backend `submitWorkflow()` giờ chỉ
  // cho người CÙNG KHOA với tài liệu hoặc ADMIN gửi duyệt (403 nếu khác) —
  // ẩn nút với role xem được tài liệu khoa khác (`DOCUMENT_VIEW_ALL_DEPARTMENTS`,
  // vd IT) thay vì để họ bấm rồi nhận lỗi.
  //
  // [DEV-149/L2-05] Giấy đã duyệt/hoàn tất KHÔNG gửi duyệt lại được (backend 400): giấy "Hoàn tất" không có quy trình nào
  // (sinh từ bảng kê, nhập bù đã ký) cũng có `notSubmitted` = true nên trước đây vẫn hiện nút Submit.
  const canSubmitWorkflow =
    (isAdmin || sameDepartment) &&
    document.workflowStatus !== "approved" &&
    document.workflowStatus !== "completed" &&
    (workflowQuery.notSubmitted || document.workflowStatus === "rejected" || document.workflowStatus === "cancelled");

  return (
    <div className="space-y-4">
      <PageHeader
        title={document.title}
        description={document.documentCode}
        breadcrumb={[{ label: "Tài liệu", to: "/app/documents" }, { label: document.documentCode }]}
        actions={
          <div className="flex flex-wrap gap-2">
            {/* [FE-62] Biên bản → nút về thẳng giấy đề xuất mà nó tham chiếu (trước đây phải quay lại danh sách rồi tìm). */}
            {document.category === "REPORT" && document.referenceTo?.[0] && (
              <Button asChild variant="secondary" size="sm">
                <Link to={`/app/documents/${document.referenceTo[0]._id}`} title={document.referenceTo[0].title}>
                  <ArrowLeft /> Về giấy đề xuất
                </Link>
              </Button>
            )}
            {document.isActive ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => exportPdfMutation.mutate({ id: document._id, documentCode: document.documentCode })}
                  disabled={exportPdfMutation.isPending}
                >
                  <FileDown /> {hasReports ? "Xuất PDF (kèm biên bản)" : "Xuất PDF"}
                </Button>
                {/* [DEV-143] Giấy đề xuất đã có biên bản: PDF mặc định in kèm biên bản; nút này xuất riêng tờ giấy. */}
                {hasReports && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => exportPdfMutation.mutate({ id: document._id, documentCode: document.documentCode, withReports: false })}
                    disabled={exportPdfMutation.isPending}
                    title="Xuất PDF chỉ gồm tờ giấy đề xuất, không in kèm biên bản"
                  >
                    Chỉ tờ giấy
                  </Button>
                )}
                {/* [FE-62] "Lập biên bản" luôn hiện sẵn ở đầu trang (trước đây nằm trong tab Biên bản phải bấm mới thấy). */}
                {canCreateReport && (
                  <PermissionGuard permission={PERMISSIONS.DOCUMENT_CREATE}>
                    <Button size="sm" onClick={() => setCreateReportOpen(true)}>
                      <FilePlus2 /> Lập biên bản
                    </Button>
                  </PermissionGuard>
                )}
                {/* [FE-63] Biên bản cũng gửi duyệt được (trước đây chỉ giấy đề xuất; backend `submitWorkflow` vốn không giới hạn loại). */}
                {(document.category === "PROPOSAL" || document.category === "REPORT") && canSubmitWorkflow && (
                  <PermissionGuard permission={PERMISSIONS.WORKFLOW_SUBMIT}>
                    <Button variant="secondary" size="sm" onClick={() => setSubmitOpen(true)}>
                      <Send /> {workflowQuery.notSubmitted ? "Submit vào workflow" : "Gửi duyệt lại"}
                    </Button>
                  </PermissionGuard>
                )}
                {canEdit && (
                  <PermissionGuard permission={PERMISSIONS.DOCUMENT_UPDATE}>
                    <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                      <Pencil /> Sửa
                    </Button>
                  </PermissionGuard>
                )}
                {isAdmin && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 /> Xoá
                  </Button>
                )}
              </>
            ) : (
              <PermissionGuard permission={PERMISSIONS.DOCUMENT_UPDATE}>
                <Button variant="secondary" size="sm" onClick={() => setRestoreOpen(true)}>
                  <RotateCcw /> Khôi phục
                </Button>
              </PermissionGuard>
            )}
          </div>
        }
      />

      {/*
        [FE-62] Bố cục 2 cột (user chọn "Mẫu D"): trái = thẻ tóm tắt + Nội dung/Bản giấy (chuyển bằng tab); phải = khung "Cần bạn xử lý"
        + tab Quy trình/Lịch sử/Biên bản, dính khi cuộn → xem được hết mà không phải kéo xuống. `contents` ở màn hình nhỏ để các khối
        tự xếp lại 1 cột theo `order` (tóm tắt → cần xử lý → nội dung → tab phụ), từ `lg` mới thành 2 cột thật.
      */}
      <div className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-4">
          {/* [FE-61] Thẻ tóm tắt: nhãn trạng thái, thông tin chính có icon, thanh tiến trình duyệt — nhìn 1 lần là nắm tình hình. */}
          <section
            aria-label="Tóm tắt tài liệu"
            className="order-1 space-y-4 rounded-xl border border-border bg-card p-4 shadow-xs motion-safe:animate-reveal-up sm:p-5 lg:order-none"
          >
            <div className="flex flex-wrap items-center gap-2">
              <WorkflowStatusBadge status={document.workflowStatus} />
              <StatusBadge variant={document.isActive ? "success" : "default"}>{document.isActive ? "Đang hoạt động" : "Đã ẩn"}</StatusBadge>
              <StatusBadge variant="info">{CATEGORY_LABEL[document.category]}</StatusBadge>
              <StatusBadge variant="default">{SUB_TYPE_LABEL[document.subType]}</StatusBadge>
            </div>
            <dl className="grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2 2xl:grid-cols-4">
              <Fact icon={Building2} label="Khoa/Phòng">
                {document.department?.name ?? "—"}
              </Fact>
              <Fact icon={UserRound} label="Người tạo">
                {document.createdBy?.fullName ?? "—"}
              </Fact>
              <Fact icon={CalendarPlus} label="Ngày tạo">
                {new Date(document.createdAt).toLocaleString("vi-VN")}
              </Fact>
              <Fact icon={Clock} label="Cập nhật gần nhất">
                <span title={new Date(document.updatedAt).toLocaleString("vi-VN")}>{relativeTime(document.updatedAt)}</span>
              </Fact>
              <Fact icon={Hash} label="Mã tài liệu" className="sm:col-span-2">
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-medium tabular-nums">{document.documentCode}</span>
                  <button
                    type="button"
                    onClick={() => copyCode(document.documentCode)}
                    className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    aria-label="Sao chép mã tài liệu"
                    title="Sao chép mã"
                  >
                    <Copy className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              </Fact>
              {document.category === "REPORT" && document.referenceTo?.[0] && (
                <Fact icon={FileText} label="Giấy đề xuất" className="sm:col-span-2">
                  <Link to={`/app/documents/${document.referenceTo[0]._id}`} className="text-primary link-hover">
                    {document.referenceTo[0].documentCode} — {document.referenceTo[0].title}
                  </Link>
                </Fact>
              )}
              {/* [FE-64] Giấy đề xuất hiện biên bản đã lập ngay ở thẻ tóm tắt (đối xứng dòng "Giấy đề xuất" bên trang biên bản). */}
              {document.category === "PROPOSAL" && reportsQuery.data && reportsQuery.data.length > 0 && (
                <Fact icon={Files} label="Biên bản" className="sm:col-span-2">
                  <ul className="space-y-1">
                    {reportsQuery.data.map((r) => (
                      <li key={r._id} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <Link to={`/app/documents/${r._id}`} className="text-primary link-hover">
                          {r.documentCode} — {r.title}
                        </Link>
                        <WorkflowStatusBadge status={r.workflowStatus} />
                      </li>
                    ))}
                  </ul>
                </Fact>
              )}
              {document.relatedAsset && (
                <Fact icon={Package} label="Tài sản liên quan" className="sm:col-span-2">
                  {assetQuery.data ? (
                    hasPermission(ASSET_MODULES[assetQuery.data.assetType].permissions.viewDetail) && assetQuery.data.isActive !== false ? (
                      <Link to={assetDetailPath(assetQuery.data.assetType, assetQuery.data._id)} className="text-primary link-hover">
                        {assetQuery.data.assetCode} — {assetQuery.data.name}
                      </Link>
                    ) : (
                      `${assetQuery.data.assetCode} — ${assetQuery.data.name}`
                    )
                  ) : (
                    document.relatedAsset
                  )}
                </Fact>
              )}
            </dl>
            {wf && (
              <div className="border-t border-border pt-4">
                <p className="mb-3 text-xs font-medium text-muted-foreground">Tiến trình duyệt</p>
                <WorkflowStepper workflow={wf} />
              </div>
            )}
          </section>

          {/* Nội dung / Bản giấy: 2 tab (cả 2 luôn nằm trong DOM — `forceMount` — để đang sửa trực tiếp trên giấy mà đổi tab không mất chữ đã gõ). */}
          <Tabs
            value={activeContentTab}
            onValueChange={setContentTab}
            className="order-3 rounded-xl border border-border bg-card shadow-xs motion-safe:animate-reveal-up lg:order-none"
            style={{ animationDelay: "140ms" }}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3 sm:px-5">
              <TabsList aria-label="Chế độ xem tài liệu">
                <TabsTrigger value="content">
                  <FileText className="size-4" aria-hidden="true" /> Nội dung
                </TabsTrigger>
                {paperQuery.data && (
                  <TabsTrigger value="paper">
                    <ScrollText className="size-4" aria-hidden="true" /> Bản giấy
                  </TabsTrigger>
                )}
              </TabsList>
              {paperQuery.data && activeContentTab === "paper" && document.isActive && canEdit && !paperEditing && (
                <PermissionGuard permission={PERMISSIONS.DOCUMENT_UPDATE}>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => setPaperEditing(true)}>
                      <Pencil /> Sửa trực tiếp trên giấy
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setEditOpen(true)}>
                      Sửa bằng biểu mẫu
                    </Button>
                  </div>
                </PermissionGuard>
              )}
            </div>

            <TabsContent value="content" forceMount className="mt-0 p-4 data-[state=inactive]:hidden sm:p-5">
              <div id="doc-content">
                <DocumentMetaView subType={document.subType} meta={document.meta} />
              </div>
            </TabsContent>

            {/* [DEV-126/FE-49] Bản giấy theo mẫu giấy của bệnh viện — cùng nguồn với PDF xuất ra. */}
            {paperQuery.data && (
              <TabsContent value="paper" forceMount className="mt-0 space-y-3 p-4 data-[state=inactive]:hidden sm:p-5">
                <p className="text-xs text-muted-foreground">
                  Xem trước đúng như bản PDF xuất ra. Chỗ in dòng chấm là thông tin chưa nhập — bấm "Sửa trực tiếp trên giấy" để gõ thẳng vào đó.
                </p>
                {/* Nền xám nhạt như mặt bàn để tờ giấy trắng nổi lên, đúng cảm giác xem bản in. */}
                <div id="doc-paper" className="overflow-x-auto rounded-lg bg-muted/50 p-3 sm:p-6">
                  {paperEditing && document.isActive && canEdit ? (
                    // `key` theo updatedAt: dữ liệu đổi (đã lưu ở nơi khác) thì dựng lại trạng thái từ bản giấy mới.
                    <DocumentPaperEditor
                      key={`${document._id}-${document.updatedAt}`}
                      document={document}
                      paper={paperQuery.data}
                      onClose={() => setPaperEditing(false)}
                    />
                  ) : (
                    <DocumentPaperPreview paper={paperQuery.data} />
                  )}
                </div>
              </TabsContent>
            )}
          </Tabs>
        </div>

        <div className="contents lg:sticky lg:top-0 lg:flex lg:max-h-[calc(100dvh-8rem)] lg:flex-col lg:gap-4">
          {/* [FE-61] Khung "Cần bạn xử lý": nút Duyệt/Từ chối/Huỷ/Hoàn tất ở ngay đầu cột phải (trước đây nằm cuối trang, sau cả bản giấy dài). */}
          {wf && (canApproveOrReject || canCancelWorkflow || canCompleteWorkflow) && (
            <section
              aria-label="Cần bạn xử lý"
              className="order-2 shrink-0 space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-4 shadow-xs motion-safe:animate-reveal-up lg:order-none"
              style={{ animationDelay: "70ms" }}
            >
              <div className="flex min-w-0 items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground" aria-hidden="true">
                  <BellRing className="size-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">Cần bạn xử lý</p>
                  <p className="text-xs text-muted-foreground">
                    {canApproveOrReject
                      ? waitingForProposal
                        ? `Đang chờ bước "${wf.steps[wf.currentStep]?.name}" — biên bản chưa duyệt được vì giấy đề xuất chưa duyệt xong (vẫn từ chối được).`
                        : `Đang chờ bước "${wf.steps[wf.currentStep]?.name}" — duyệt hoặc từ chối.`
                      : canCompleteWorkflow
                        ? "Tất cả các bước đã duyệt. Đánh dấu hoàn tất khi việc đã xong trên thực tế."
                        : "Bạn có thể huỷ quy trình này vì chưa có bước nào được duyệt."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {canApproveOrReject && (
                  <PermissionGuard permission={PERMISSIONS.WORKFLOW_APPROVE}>
                    <Button
                      size="sm"
                      onClick={() => setApproveOpen(true)}
                      disabled={waitingForProposal}
                      title={waitingForProposal ? "Giấy đề xuất chưa duyệt xong nên chưa duyệt được biên bản" : undefined}
                    >
                      <Check /> {isOverrideApproval ? "Duyệt thay" : "Duyệt"}
                    </Button>
                  </PermissionGuard>
                )}
                {canApproveOrReject && (
                  <PermissionGuard permission={PERMISSIONS.WORKFLOW_REJECT}>
                    <Button variant="destructive" size="sm" onClick={() => setRejectOpen(true)}>
                      <X /> {isOverrideApproval ? "Từ chối thay" : "Từ chối"}
                    </Button>
                  </PermissionGuard>
                )}
                {canCancelWorkflow && (
                  <PermissionGuard permission={PERMISSIONS.WORKFLOW_CANCEL}>
                    <Button variant="secondary" size="sm" onClick={() => setCancelWfOpen(true)}>
                      <Ban /> Huỷ workflow
                    </Button>
                  </PermissionGuard>
                )}
                {canCompleteWorkflow && (
                  <PermissionGuard permission={PERMISSIONS.WORKFLOW_COMPLETE}>
                    <Button variant="secondary" size="sm" onClick={() => setCompleteOpen(true)}>
                      <FlagOff /> Đánh dấu hoàn tất
                    </Button>
                  </PermissionGuard>
                )}
              </div>
              {canApproveOrReject && waitingForProposal && parentProposal && (
                <p className="rounded-md border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                  Biên bản này đã tự gửi duyệt theo quy trình của giấy đề xuất{" "}
                  <Link to={`/app/documents/${parentProposal._id}`} className="text-primary link-hover">
                    {parentProposal.documentCode}
                  </Link>
                  . Nút Duyệt sẽ mở khi giấy đề xuất duyệt xong.
                </p>
              )}
              {canApproveOrReject && isOverrideApproval && (
                <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning-foreground dark:text-warning">
                  Bước này dành cho role "{currentStepRole}" — bạn đang duyệt/từ chối THAY với quyền ADMIN. Hành động sẽ được ghi rõ trong lịch sử là
                  "duyệt thay"/"từ chối thay", không giả làm đúng role.
                </p>
              )}
            </section>
          )}

          {/* Quy trình / Lịch sử / Biên bản: tab ở cột phải; phần thân tự cuộn riêng nên cột luôn vừa khung nhìn. */}
          <Tabs
            value={sideTab}
            onValueChange={setSideTab}
            className="order-4 flex min-h-0 flex-col rounded-xl border border-border bg-card shadow-xs motion-safe:animate-reveal-up lg:order-none lg:flex-1"
            style={{ animationDelay: "210ms" }}
          >
            <div className="shrink-0 border-b border-border p-2">
              <TabsList aria-label="Thông tin phụ của tài liệu" className="flex w-full flex-nowrap">
                <TabsTrigger value="workflow" className="flex-1 justify-center">
                  <GitBranch className="size-4" aria-hidden="true" /> Quy trình
                </TabsTrigger>
                <TabsTrigger value="history" className="flex-1 justify-center">
                  <History className="size-4" aria-hidden="true" /> Lịch sử
                </TabsTrigger>
                {document.category === "PROPOSAL" && (
                  <TabsTrigger value="reports" className="flex-1 justify-center">
                    <Files className="size-4" aria-hidden="true" /> Biên bản
                    {reportsQuery.data !== undefined && (
                      <span className="rounded-full bg-muted px-1.5 text-[11px] tabular-nums text-foreground">{reportsQuery.data.length}</span>
                    )}
                  </TabsTrigger>
                )}
              </TabsList>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {/* Workflow — chi tiết từng bước; nút hành động ở khung "Cần bạn xử lý" phía trên. */}
              <TabsContent value="workflow" className="mt-0 space-y-3">
                {workflowQuery.isLoading && <p className="text-sm text-muted-foreground">Đang tải...</p>}
                {(workflowQuery.notSubmitted || (!workflowQuery.isLoading && !workflowQuery.isError && !workflowQuery.data)) && (
                  <div className="flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-border py-6 text-center">
                    <GitBranch className="size-6 text-muted-foreground" aria-hidden="true" />
                    <p className="text-sm text-muted-foreground">Tài liệu này chưa được gửi vào quy trình duyệt nào.</p>
                  </div>
                )}
                {workflowQuery.isError && !workflowQuery.notSubmitted && (
                  <ErrorState message={parseApiError(workflowQuery.error).message} onRetry={() => workflowQuery.refetch()} />
                )}
                {workflowQuery.data && <WorkflowStepsView workflow={workflowQuery.data} />}
              </TabsContent>

              {/* Roadmap A4 — Lịch sử chỉnh sửa nội dung (title/meta) */}
              <TabsContent value="history" className="mt-0">
                <DocumentVersionHistory document={document} />
              </TabsContent>

              {/* Reports liên quan (chỉ PROPOSAL) */}
              {document.category === "PROPOSAL" && (
                <TabsContent value="reports" className="mt-0 space-y-3">
                  {reportsQuery.isLoading && <p className="text-sm text-muted-foreground">Đang tải...</p>}
                  {reportsQuery.data && reportsQuery.data.length === 0 && (
                    <div className="flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-border py-6 text-center">
                      <Files className="size-6 text-muted-foreground" aria-hidden="true" />
                      <p className="text-sm text-muted-foreground">Chưa có biên bản nào tham chiếu tới đề xuất này.</p>
                    </div>
                  )}
                  {reportsQuery.data && reportsQuery.data.length > 0 && (
                    <ul className="space-y-2">
                      {reportsQuery.data.map((r) => (
                        <li key={r._id}>
                          <button
                            type="button"
                            className="group hover-raise flex w-full items-center gap-3 rounded-lg border border-border bg-background px-3 py-2.5 text-left hover:border-primary/40 hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                            onClick={() => navigate(`/app/documents/${r._id}`)}
                          >
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary" aria-hidden="true">
                              <FileText className="size-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-foreground">{r.title}</span>
                              <span className="block text-xs text-muted-foreground">{r.documentCode}</span>
                            </span>
                            <WorkflowStatusBadge status={r.workflowStatus} />
                            <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </TabsContent>
              )}
            </div>
          </Tabs>
        </div>
      </div>

      {editOpen && <DocumentEditModal key={document._id} open={editOpen} onClose={() => setEditOpen(false)} document={document} />}
      {createReportOpen && (
        <CreateReportModal key={document._id} open={createReportOpen} onClose={() => setCreateReportOpen(false)} proposal={document} />
      )}
      {submitOpen && <SubmitWorkflowModal key={document._id} open={submitOpen} onClose={() => setSubmitOpen(false)} documentId={document._id} inheritedTemplate={inheritedTemplate} />}

      {wf && (
        <>
          <WorkflowActionModal
            key={`approve-${wf._id}`}
            open={approveOpen}
            onClose={() => setApproveOpen(false)}
            title={isOverrideApproval ? "Duyệt thay (quyền ADMIN)" : "Duyệt workflow"}
            message={
              isOverrideApproval
                ? `Bước "${wf.steps[wf.currentStep]?.name}" dành cho role "${currentStepRole}" — bạn đang duyệt THAY với quyền ADMIN cho tài liệu "${document.title}". Hành động sẽ được ghi rõ là "duyệt thay" trong lịch sử.`
                : `Duyệt bước "${wf.steps[wf.currentStep]?.name}" cho tài liệu "${document.title}"?`
            }
            confirmLabel={isOverrideApproval ? "Duyệt thay" : "Duyệt"}
            isLoading={approveMutation.isPending}
            onConfirm={(comment) =>
              approveMutation.mutate(
                { id: wf._id, comment, documentId: document._id },
                { onSuccess: () => setApproveOpen(false) },
              )
            }
          />
          <WorkflowActionModal
            key={`reject-${wf._id}`}
            open={rejectOpen}
            onClose={() => setRejectOpen(false)}
            title={isOverrideApproval ? "Từ chối thay (quyền ADMIN)" : "Từ chối workflow"}
            message={
              isOverrideApproval
                ? `Bước "${wf.steps[wf.currentStep]?.name}" dành cho role "${currentStepRole}" — bạn đang từ chối THAY với quyền ADMIN. Hành động sẽ được ghi rõ là "từ chối thay" trong lịch sử. Người tạo sẽ nhận được thông báo kèm ghi chú.`
                : `Từ chối tài liệu "${document.title}"? Người tạo sẽ nhận được thông báo kèm ghi chú.`
            }
            confirmLabel={isOverrideApproval ? "Từ chối thay" : "Từ chối"}
            danger
            commentRequired
            isLoading={rejectMutation.isPending}
            onConfirm={(comment) =>
              rejectMutation.mutate(
                { id: wf._id, comment, documentId: document._id },
                { onSuccess: () => setRejectOpen(false) },
              )
            }
          />
          <WorkflowActionModal
            key={`cancel-${wf._id}`}
            open={cancelWfOpen}
            onClose={() => setCancelWfOpen(false)}
            title="Huỷ workflow"
            message={`Huỷ workflow của tài liệu "${document.title}"? Chỉ huỷ được khi chưa có bước nào được duyệt.`}
            confirmLabel="Huỷ workflow"
            danger
            isLoading={cancelWfMutation.isPending}
            onConfirm={(comment) =>
              cancelWfMutation.mutate(
                { id: wf._id, comment, documentId: document._id },
                { onSuccess: () => setCancelWfOpen(false) },
              )
            }
          />
          <WorkflowActionModal
            key={`complete-${wf._id}`}
            open={completeOpen}
            onClose={() => setCompleteOpen(false)}
            title="Đánh dấu hoàn tất"
            message={`Đánh dấu tài liệu "${document.title}" đã hoàn tất trên thực tế?`}
            confirmLabel="Hoàn tất"
            isLoading={completeMutation.isPending}
            onConfirm={(comment) =>
              completeMutation.mutate(
                { id: wf._id, comment, documentId: document._id },
                { onSuccess: () => setCompleteOpen(false) },
              )
            }
          />
        </>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onConfirm={() => deleteMutation.mutate(document._id, { onSuccess: () => navigate("/app/documents") })}
        title="Xoá tài liệu"
        message="Ẩn tài liệu này? Backend sẽ từ chối nếu còn biên bản tham chiếu hoặc workflow đang chờ duyệt."
        danger
        isLoading={deleteMutation.isPending}
      />

      <ConfirmDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        onConfirm={() => restoreMutation.mutate(document._id, { onSuccess: () => setRestoreOpen(false) })}
        title="Khôi phục tài liệu"
        message="Khôi phục tài liệu này? Chỉ ADMIN hoặc người tạo tài liệu mới khôi phục được."
        isLoading={restoreMutation.isPending}
      />
    </div>
  );
}
