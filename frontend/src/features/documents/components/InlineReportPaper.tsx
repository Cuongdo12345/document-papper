import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import { PaperEditSurface } from "@/features/documents/components/PaperEditSurface";
import { usePaperDraft } from "@/features/documents/hooks/usePaperDraft";
import { REPORT_DEFAULT_TITLE, formValuesToMeta, reportDefaultsFromProposal } from "@/features/documents/utils/documentMeta";
import { initPaperEditState, paperEditToMeta, type PaperEditDevice, type PaperEditState } from "@/features/documents/utils/paperEdit";
import { parseApiError } from "@/utils/parseApiError";
import type { DocumentSubType, PaperDraftDepartment, PaperDraftRequest, PaperModel } from "@/types/document.types";

const FIELD =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Kết quả `build()`: dữ liệu biên bản để lưu sau khi giấy đề xuất đã có id, hoặc danh sách lỗi (tiếng Việt) để báo người nhập. */
export type InlineReportBuild = { ok: true; title: string; meta: Record<string, unknown> } | { ok: false; errors: string[] };

/** Cầu nối để `DocumentCreatePaper` lấy dữ liệu biên bản lúc bấm Lưu (trạng thái gõ nằm trong component này). */
export interface InlineReportHandle {
  build: () => InlineReportBuild;
  /** Xoá chữ đã gõ (dùng khi "Lưu và nhập giấy tiếp"). */
  reset: () => void;
}

interface InlineReportPaperProps {
  reportSubType: DocumentSubType;
  /** Khoa/phòng của giấy đề xuất (id). */
  department: string;
  /** Thông tin khoa từ `paper-draft` của chính giấy đề xuất — điền sẵn địa điểm + người đại diện. */
  departmentInfo: PaperDraftDepartment;
  /** `meta` giấy đề xuất đang gõ (đã làm trễ). Thiết bị trên biên bản lấy từ đây. */
  proposalMeta: Record<string, unknown>;
  date: string;
  handleRef: MutableRefObject<InlineReportHandle | null>;
}

/**
 * [DEV-140/FE-57] Biên bản lập CÙNG LÚC với giấy đề xuất ở màn tạo giấy. Giấy đề xuất chưa lưu nên chưa có `referenceTo`:
 * bản giấy biên bản dựng bằng `POST /documents/paper-draft` với `referenceMeta` = meta giấy đang gõ (thiết bị đi theo giấy,
 * sửa dòng thiết bị ở giấy đề xuất thì biên bản đổi theo). Người kiểm tra, địa điểm, người đại diện điền sẵn như
 * `CreateReportPaper`. Lưu do nơi gọi: lưu giấy đề xuất trước, có id rồi mới tạo biên bản với `referenceTo`.
 */
export function InlineReportPaper({ reportSubType, department, departmentInfo, proposalMeta, date, handleRef }: InlineReportPaperProps) {
  // Meta điền sẵn: chỉ phụ thuộc khoa + loại biên bản (không đổi khi gõ giấy đề xuất). Không ghi sẵn `inspectedDevices`
  // để tên thiết bị luôn lấy theo giấy đề xuất hiện tại.
  const defaultsMeta = useMemo(
    () => formValuesToMeta(reportSubType, { ...reportDefaultsFromProposal(undefined, departmentInfo), inspectedDevices: [] }),
    [reportSubType, departmentInfo],
  );
  const request = useMemo<PaperDraftRequest>(
    () => ({ category: "REPORT", subType: reportSubType, department, createdAt: date, referenceMeta: proposalMeta, meta: defaultsMeta }),
    [reportSubType, department, date, proposalMeta, defaultsMeta],
  );
  const draft = usePaperDraft(request);
  const paper = draft.data?.paper;

  if (!paper) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
        {draft.isError ? parseApiError(draft.error).message : "Đang dựng tờ biên bản..."}
      </p>
    );
  }

  // Trạng thái gõ khởi tạo MỘT LẦN từ bản giấy đầu tiên; các lần dựng lại sau (đổi ngày, đổi thiết bị ở giấy đề xuất)
  // chỉ đổi `paper`, không làm mất chữ đã gõ.
  return (
    <ReportForm
      reportSubType={reportSubType}
      paper={paper}
      defaultsMeta={defaultsMeta}
      dimmed={draft.isPlaceholderData}
      handleRef={handleRef}
    />
  );
}

interface ReportFormProps {
  reportSubType: DocumentSubType;
  paper: PaperModel;
  defaultsMeta: Record<string, unknown>;
  dimmed: boolean;
  handleRef: MutableRefObject<InlineReportHandle | null>;
}

function ReportForm({ reportSubType, paper, defaultsMeta, dimmed, handleRef }: ReportFormProps) {
  const [state, setState] = useState<PaperEditState>(() => initPaperEditState(paper));
  /** null = thiết bị theo giấy đề xuất (đang in trên `paper`); có giá trị = người nhập đã sửa tay. */
  const [devicesOverride, setDevicesOverride] = useState<PaperEditDevice[] | null>(null);
  const [title, setTitle] = useState(REPORT_DEFAULT_TITLE[reportSubType] ?? "");

  const printedDevices = useMemo(() => initPaperEditState(paper).devices, [paper]);
  const effectiveState: PaperEditState = { ...state, devices: devicesOverride ?? printedDevices };

  function patch(partial: Partial<PaperEditState>) {
    const { devices, ...rest } = partial;
    if (devices !== undefined) setDevicesOverride(devices);
    if (Object.keys(rest).length > 0) setState((s) => ({ ...s, ...rest }));
  }

  // Cập nhật cầu nối mỗi lần render để `build()` luôn đọc trạng thái mới nhất.
  useEffect(() => {
    handleRef.current = {
      build: () => {
        const result = paperEditToMeta({ subType: reportSubType, meta: defaultsMeta }, paper, effectiveState);
        if (!result.ok) return { ok: false, errors: result.errors.map((m) => `Biên bản: ${m}`) };
        if (!title.trim()) return { ok: false, errors: ["Biên bản: tiêu đề không được để trống"] };
        // Ghi rõ danh sách thiết bị vào biên bản (như form "Lập biên bản" cũ), thay vì chỉ trông vào giấy đề xuất.
        const names = effectiveState.devices.map((d) => d.name.trim()).filter(Boolean);
        const hasOwnDevices = Array.isArray(result.meta.inspectedDevices) && result.meta.inspectedDevices.length > 0;
        return { ok: true, title: title.trim(), meta: hasOwnDevices || names.length === 0 ? result.meta : { ...result.meta, inspectedDevices: names } };
      },
      reset: () => {
        setState(initPaperEditState(paper));
        setDevicesOverride(null);
        setTitle(REPORT_DEFAULT_TITLE[reportSubType] ?? "");
      },
    };
  });
  useEffect(
    () => () => {
      handleRef.current = null;
    },
    [handleRef],
  );

  return (
    <div className="space-y-3" data-testid="inline-report-paper">
      <div className={dimmed ? "opacity-70 transition-opacity" : "transition-opacity"}>
        <PaperEditSurface paper={paper} state={effectiveState} onPatch={patch} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="inline-report-title" className="text-sm font-medium text-foreground">
          Tiêu đề biên bản
        </label>
        <input id="inline-report-title" className={FIELD} value={title} onChange={(e) => setTitle(e.target.value)} />
        <p className="text-xs text-muted-foreground">Tên hiện trong danh sách, không in lên biên bản.</p>
      </div>
    </div>
  );
}
