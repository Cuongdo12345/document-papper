import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SignaturePicker } from "@/features/signatures/components/SignaturePicker";
import { useSignaturePicks } from "@/features/signatures/hooks/useSignaturePicks";
import { paperSlotLabels } from "@/features/signatures/utils/slotLabels";
import { PaperEditSurface } from "@/features/documents/components/PaperEditSurface";
import { useCreateDocument } from "@/features/documents/hooks/useCreateDocument";
import { usePaperDraft } from "@/features/documents/hooks/usePaperDraft";
import { REPORT_DEFAULT_TITLE, formValuesToMeta, reportDefaultsFromProposal } from "@/features/documents/utils/documentMeta";
import { initPaperEditState, paperEditToMeta, type PaperEditState } from "@/features/documents/utils/paperEdit";
import { vnToday } from "@/features/documents/utils/paperCreate";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { usePermission } from "@/hooks/usePermission";
import { DateInput } from "@/components/shared/DateInput";
import { PERMISSIONS } from "@/constants/permissions";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { Document, DocumentSubType, PaperDraftRequest, PaperModel } from "@/types/document.types";

const FIELD =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface CreateReportPaperProps {
  proposal: Document;
  reportSubType: DocumentSubType;
  /** Đã lưu xong (kèm id biên bản mới). */
  onCreated: (reportId: string) => void;
  onCancel: () => void;
}

/**
 * [DEV-139/FE-56] Lập biên bản bằng cách gõ thẳng lên tờ biên bản. Người kiểm tra, địa điểm và tên thiết bị đã điền sẵn
 * như form (`reportDefaultsFromProposal`), sửa được; gõ kết quả kiểm tra, hướng khắc phục rồi lưu. Bản giấy do backend dựng
 * (`POST /documents/paper-draft`) đúng như bản xem/in sau khi lưu. Lưu bằng `POST /documents/proposal` (category REPORT +
 * `referenceTo`). Ngày giấy chọn quá khứ được (nhập bù), chặn tương lai.
 */
export function CreateReportPaper({ proposal, reportSubType, onCreated, onCancel }: CreateReportPaperProps) {
  const today = vnToday();
  const [date, setDate] = useState(today);
  const dateValid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today;

  // meta điền sẵn: cố định theo giấy đề xuất, không đổi khi gõ → bản giấy chỉ dựng lại khi đổi ngày.
  const defaultsMeta = useMemo(
    () => formValuesToMeta(reportSubType, reportDefaultsFromProposal(proposal.meta, proposal.department)),
    [proposal.meta, proposal.department, reportSubType],
  );
  // [DEV-146/FE-73] Chữ ký chọn từ thư viện: người sử dụng = người lập của khoa, người kiểm tra = Phòng KHTH-VTTBYT.
  const signatures = useSignaturePicks();
  const request = useMemo<PaperDraftRequest | null>(
    () =>
      dateValid && proposal.department
        ? {
            category: "REPORT",
            subType: reportSubType,
            department: proposal.department._id,
            referenceTo: proposal._id,
            createdAt: date,
            meta: { ...defaultsMeta, ...signatures.meta },
          }
        : null,
    [dateValid, date, proposal._id, proposal.department, reportSubType, defaultsMeta, signatures.meta],
  );
  const draft = usePaperDraft(request);
  const paper = draft.data?.paper;

  return (
    <div className="space-y-3" data-testid="create-report-paper">
      <div className="space-y-1.5">
        <label htmlFor="report-paper-date" className="text-sm font-medium text-foreground">
          Ngày giấy
        </label>
        <DateInput id="report-paper-date" max={today} value={date} onChange={setDate} invalid={!dateValid} className="max-w-48" />
        <p className="text-xs text-muted-foreground">Ngày ghi trên biên bản. Chọn ngày cũ khi nhập bù biên bản đã lập.</p>
      </div>

      {draft.data?.existingReport && (
        <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            Giấy đề xuất này đã có biên bản{" "}
            <Link className="font-medium underline" to={`/app/documents/${draft.data.existingReport.id}`} target="_blank" rel="noreferrer">
              {draft.data.existingReport.documentCode || draft.data.existingReport.title}
            </Link>
            . Mỗi giấy đề xuất chỉ lập 1 biên bản đang hoạt động nên lưu sẽ bị từ chối.
          </span>
        </p>
      )}

      {!paper ? (
        <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
          {draft.isError ? parseApiError(draft.error).message : dateValid ? "Đang dựng tờ biên bản..." : "Chọn ngày giấy hợp lệ (không ở tương lai)."}
        </p>
      ) : (
        // Trạng thái gõ chỉ khởi tạo MỘT LẦN từ bản giấy đầu tiên; đổi ngày chỉ đổi `paper` (đầu trang), không mất chữ đã gõ.
        <ReportPaperForm
          proposal={proposal}
          reportSubType={reportSubType}
          paper={paper}
          signatures={signatures}
          defaultsMeta={defaultsMeta}
          date={date}
          dateValid={dateValid}
          dimmed={draft.isPlaceholderData}
          onCreated={onCreated}
          onCancel={onCancel}
        />
      )}
    </div>
  );
}

interface ReportPaperFormProps {
  proposal: Document;
  reportSubType: DocumentSubType;
  paper: PaperModel;
  signatures: ReturnType<typeof useSignaturePicks>;
  defaultsMeta: Record<string, unknown>;
  date: string;
  dateValid: boolean;
  dimmed: boolean;
  onCreated: (reportId: string) => void;
  onCancel: () => void;
}

function ReportPaperForm({ proposal, reportSubType, paper, signatures, defaultsMeta, date, dateValid, dimmed, onCreated, onCancel }: ReportPaperFormProps) {
  const createMutation = useCreateDocument();
  const { hasPermission } = usePermission();
  const isAdmin = useIsAdmin();
  const canMarkCompleted = isAdmin || hasPermission(PERMISSIONS.DOCUMENT_EXCEL_IMPORT);

  const [state, setState] = useState<PaperEditState>(() => initPaperEditState(paper));
  const [title, setTitle] = useState(REPORT_DEFAULT_TITLE[reportSubType] ?? "");
  const [markCompleted, setMarkCompleted] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const apiError = createMutation.error ? parseApiError(createMutation.error) : null;

  function handleSave() {
    const result = paperEditToMeta({ subType: reportSubType, meta: defaultsMeta }, paper, state);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    if (!title.trim()) {
      setErrors(["Tiêu đề không được để trống"]);
      return;
    }
    setErrors([]);
    createMutation.mutate(
      {
        category: "REPORT",
        subType: reportSubType,
        title: title.trim(),
        department: proposal.department!._id,
        referenceTo: proposal._id,
        createdAt: date,
        meta: { ...result.meta, ...signatures.meta },
        markCompleted: markCompleted ? true : undefined,
      },
      {
        onSuccess: (response) => {
          toast.success("Đã lập biên bản");
          onCreated(response.data.data._id);
        },
      },
    );
  }

  return (
    <div className="space-y-3">
      {proposal.department && paper.signerSlots && (
        <div className="hidden rounded-md border border-border bg-card p-3 has-[fieldset]:block" data-testid="report-signature-pickers">
          <SignaturePicker
            department={proposal.department._id}
            slots={paper.signerSlots}
            value={signatures.picks}
            onPick={signatures.pick}
            labels={paperSlotLabels(paper)}
            autoSelect
          />
        </div>
      )}
      <div className={dimmed ? "opacity-70 transition-opacity" : "transition-opacity"}>
        <PaperEditSurface paper={paper} state={state} onPatch={(partial) => setState((s) => ({ ...s, ...partial }))} />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="report-paper-title" className="text-sm font-medium text-foreground">
          Tiêu đề tài liệu
        </label>
        <input id="report-paper-title" className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} />
        <p className="text-xs text-muted-foreground">Tên hiện trong danh sách, không in lên biên bản.</p>
      </div>

      {canMarkCompleted && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={markCompleted} onChange={(e) => setMarkCompleted(e.target.checked)} />
          <span>
            <strong>Đã ký, hoàn tất</strong> — biên bản đã ký ngoài đời (nhập bù): lưu ở trạng thái hoàn tất, không đi qua bước duyệt.
          </span>
        </label>
      )}

      {(errors.length > 0 || apiError) && (
        <div role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errors.map((m) => (
            <p key={m}>{m}</p>
          ))}
          {apiError && <p>{apiError.message}</p>}
        </div>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <Button type="button" variant="secondary" size="sm" onClick={onCancel} disabled={createMutation.isPending}>
          Huỷ
        </Button>
        <Button type="button" size="sm" onClick={handleSave} loading={createMutation.isPending} disabled={!dateValid}>
          Lập biên bản
        </Button>
      </div>
    </div>
  );
}
