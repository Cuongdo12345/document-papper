import { useCallback, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertTriangle, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SignaturePicker } from "@/features/signatures/components/SignaturePicker";
import type { SignaturePick } from "@/types/signature.types";
import { AssetPicker } from "@/features/documents/components/AssetPicker";
import { InlineReportPaper, type InlineReportHandle } from "@/features/documents/components/InlineReportPaper";
import { PaperEditSurface } from "@/features/documents/components/PaperEditSurface";
import { useCreateDocument } from "@/features/documents/hooks/useCreateDocument";
import { usePaperDraft } from "@/features/documents/hooks/usePaperDraft";
import { REPORT_SUBTYPE_FOR_PROPOSAL } from "@/features/documents/utils/documentMeta";
import { paperEditToMeta, type PaperEditState } from "@/features/documents/utils/paperEdit";
import { DateInput } from "@/components/shared/DateInput";
import {
  PAPER_PROPOSAL_SUB_TYPES,
  PAPER_REPORT_LABEL,
  PAPER_REPORT_NOTE,
  PAPER_SUB_TYPE_GUIDE,
  PAPER_SUB_TYPE_LABEL,
  blankProposalEditState,
  defaultPaperTitle,
  isPaperProposalSubType,
  paperEditToDraftMeta,
  vnToday,
  type PaperProposalSubType,
} from "@/features/documents/utils/paperCreate";
import { useDebounce } from "@/hooks/useDebounce";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { Document, PaperDraftRequest, SignatureSlot } from "@/types/document.types";

interface DepartmentOption {
  _id: string;
  name: string;
}

interface DocumentCreatePaperProps {
  /** Được chọn khoa khác khoa của mình (ADMIN hoặc có `DOCUMENT_CREATE_ALL_DEPARTMENTS` + xem được danh mục khoa). */
  canBrowseDepartments: boolean;
  departments: DepartmentOption[];
}

const FIELD =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * [DEV-139/FE-56] Tạo giấy đề xuất bằng cách gõ thẳng lên tờ giấy (cùng bản giấy với trang chi tiết/PDF). Thanh trên chọn
 * loại giấy, khoa, ngày giấy; bên dưới là tờ giấy gõ được. Backend dựng bản giấy và nhắc loại giấy
 * (`POST /documents/paper-draft`, không ghi DB) — chỉ NHẮC, người nhập tự đổi loại. Lưu bằng `POST /documents/proposal`.
 * Ngày giấy cho chọn quá khứ (nhập bù giấy cũ), chặn tương lai. "Đã ký, hoàn tất" chỉ hiện với người có quyền nhập bù.
 * Giấy sửa chữa không bắt buộc chọn tài sản.
 * [DEV-140/FE-57] Giấy thay mực/sửa chữa có ô "Lập luôn biên bản": hiện tờ biên bản bên dưới (`InlineReportPaper`), lưu giấy đề xuất
 * trước, có id rồi mới lưu biên bản (`referenceTo`). Giấy đã lưu mà biên bản lỗi thì giữ giấy, báo lỗi và dẫn tới trang giấy.
 */
export function DocumentCreatePaper({ canBrowseDepartments, departments }: DocumentCreatePaperProps) {
  const navigate = useNavigate();
  const createMutation = useCreateDocument();
  const reportMutation = useCreateDocument();
  const reportRef = useRef<InlineReportHandle | null>(null);
  const { user, hasPermission } = usePermission();
  const isAdmin = useIsAdmin();
  const canMarkCompleted = isAdmin || hasPermission(PERMISSIONS.DOCUMENT_EXCEL_IMPORT);

  const today = vnToday();
  const [subType, setSubType] = useState<PaperProposalSubType>("PROPOSE_INK");
  const [department, setDepartment] = useState(canBrowseDepartments ? "" : (user?.department?._id ?? ""));
  const [date, setDate] = useState(today);
  const [title, setTitle] = useState<string | null>(null); // null = theo loại giấy
  const [relatedAsset, setRelatedAsset] = useState<string>();
  const [assetLabel, setAssetLabel] = useState<string>();
  const [markCompleted, setMarkCompleted] = useState(false);
  const [withReport, setWithReport] = useState(false);
  const [state, setState] = useState<PaperEditState>(blankProposalEditState);
  /** null = đơn vị báo theo khoa đang chọn (như lúc xem giấy); có giá trị = người nhập đã sửa tay. */
  const [unitOverride, setUnitOverride] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  /** [DEV-145/FE-72] Chữ ký chọn từ thư viện cho các ô ký (chỉ id; backend kiểm quyền + khoa khi lưu). */
  const [signaturePicks, setSignaturePicks] = useState<SignaturePick>({});
  const pickSignature = useCallback((slot: SignatureSlot, id: string | null) => setSignaturePicks((prev) => ({ ...prev, [slot]: id })), []);
  const signatureMeta = useMemo(() => {
    const chosen = Object.entries(signaturePicks).filter(([, id]) => !!id);
    return chosen.length > 0 ? { signatures: Object.fromEntries(chosen) } : {};
  }, [signaturePicks]);

  const dateValid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today;

  // Hỏi backend bản giấy + nhắc loại giấy. Khoá là chuỗi JSON để làm trễ (debounce) ổn định khi đang gõ.
  const requestKey = useMemo(() => {
    if (!department || !dateValid) return "";
    const request: PaperDraftRequest = {
      category: "PROPOSAL",
      subType,
      department,
      createdAt: date,
      meta: { ...paperEditToDraftMeta(state), ...signatureMeta },
    };
    return JSON.stringify(request);
  }, [department, dateValid, subType, date, state, signatureMeta]);
  const debouncedKey = useDebounce(requestKey, 400);
  const draftRequest = useMemo(() => (debouncedKey ? (JSON.parse(debouncedKey) as PaperDraftRequest) : null), [debouncedKey]);
  const draft = usePaperDraft(draftRequest);
  /** Giấy đề xuất đang gõ (đã làm trễ) — thiết bị trên biên bản lập cùng lúc lấy từ đây. */
  const proposalMeta = useMemo(() => draftRequest?.meta ?? {}, [draftRequest]);
  const reportSubType = REPORT_SUBTYPE_FOR_PROPOSAL[subType];
  const reportLabel = PAPER_REPORT_LABEL[subType];
  const reportOn = withReport && !!reportSubType;
  const saving = createMutation.isPending || reportMutation.isPending;

  const paper = draft.data?.paper;
  const printedUnit = useMemo(() => {
    for (const block of paper?.blocks ?? []) {
      if (block.type === "line" && block.edit?.field === "reportingUnit") return block.edit.value;
    }
    return "";
  }, [paper]);
  const effectiveState: PaperEditState = { ...state, reportingUnit: unitOverride ?? printedUnit };

  const apiError = createMutation.error ? parseApiError(createMutation.error) : null;
  const effectiveTitle = title ?? defaultPaperTitle(subType);

  function patch(partial: Partial<PaperEditState>) {
    const { reportingUnit, ...rest } = partial;
    if (reportingUnit !== undefined) setUnitOverride(reportingUnit);
    if (Object.keys(rest).length > 0) setState((s) => ({ ...s, ...rest }));
  }

  function save(andContinue: boolean) {
    if (!paper) return;
    const result = paperEditToMeta({ subType, meta: {} }, paper, effectiveState);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    // Biên bản lập cùng lúc: kiểm tra TRƯỚC khi lưu giấy đề xuất để không lưu nửa chừng vì lỗi nhập liệu.
    let report: Extract<ReturnType<InlineReportHandle["build"]>, { ok: true }> | null = null;
    if (reportOn) {
      const built = reportRef.current?.build();
      if (!built) {
        setErrors(["Tờ biên bản chưa dựng xong, đợi một chút rồi lưu lại."]);
        return;
      }
      if (!built.ok) {
        setErrors(built.errors);
        return;
      }
      report = built;
    }
    setErrors([]);
    reportMutation.reset();
    createMutation.mutate(
      {
        category: "PROPOSAL",
        subType,
        title: effectiveTitle.trim() || defaultPaperTitle(subType),
        department,
        createdAt: date,
        meta: { ...result.meta, ...signatureMeta },
        relatedAsset: subType === "PROPOSE_REPAIR" ? relatedAsset : undefined,
        markCompleted: markCompleted ? true : undefined,
      },
      {
        onSuccess: (response) => {
          const created = response.data.data;
          const finish = (reportCode: string | null, reportError: string | null) => {
            const code = created.documentCode ?? "giấy";
            if (reportError) toast.error(`Đã lưu ${code} nhưng chưa lập được biên bản: ${reportError}. Mở giấy vừa lưu và bấm "Lập biên bản".`);
            else if (reportCode !== null) toast.success(`Đã lưu ${code} và biên bản ${reportCode}.`);
            if (andContinue && !reportError) {
              if (reportCode === null) toast.success(`Đã lưu ${code}. Nhập giấy tiếp theo.`);
              setState(blankProposalEditState());
              setSignaturePicks({}); // giấy kế tiếp: bỏ lựa chọn cũ (ô chỉ có 1 chữ ký sẽ tự chọn lại, các ô khác phải chọn lại)
              setUnitOverride(null);
              setRelatedAsset(undefined);
              setAssetLabel(undefined);
              reportRef.current?.reset();
              createMutation.reset();
              return;
            }
            if (reportCode === null && !reportError) toast.success("Đã tạo tài liệu mới");
            // Biên bản lỗi: dù đang "nhập tiếp" vẫn dẫn tới giấy vừa lưu để lập lại biên bản, tránh nhập trùng giấy.
            navigate(`/app/documents/${created._id}`);
          };
          if (!report || !reportSubType) {
            finish(null, null);
            return;
          }
          reportMutation.mutate(
            {
              category: "REPORT",
              subType: reportSubType,
              title: report.title,
              department,
              referenceTo: created._id,
              createdAt: date,
              meta: report.meta,
              markCompleted: markCompleted ? true : undefined,
            },
            {
              onSuccess: (reportResponse: { data: { data: Document } }) => finish(reportResponse.data.data.documentCode ?? "", null),
              onError: (error) => finish(null, parseApiError(error).message),
            },
          );
        },
      },
    );
  }

  const hints = draft.data?.hints ?? [];
  const duplicates = draft.data?.duplicates ?? [];
  const sameDayInk = draft.data?.sameDayInkProposals ?? [];
  const reportNote = PAPER_REPORT_NOTE[subType];

  return (
    <div className="space-y-4" data-testid="document-create-paper">
      <div className="grid gap-3 rounded-md border border-border bg-card p-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="paper-subType" className="text-sm font-medium text-foreground">
            Loại giấy
          </label>
          <select
            id="paper-subType"
            className={FIELD}
            value={subType}
            onChange={(e) => {
              const v = e.target.value;
              if (isPaperProposalSubType(v)) setSubType(v);
            }}
          >
            {PAPER_PROPOSAL_SUB_TYPES.map((st) => (
              <option key={st} value={st}>
                {PAPER_SUB_TYPE_LABEL[st]}
              </option>
            ))}
          </select>
          <p className="text-xs text-muted-foreground">{PAPER_SUB_TYPE_GUIDE[subType]}</p>
          {reportNote && <p className="text-xs text-muted-foreground">{reportNote}</p>}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="paper-department" className="text-sm font-medium text-foreground">
            Khoa/Phòng
          </label>
          {canBrowseDepartments ? (
            <select id="paper-department" className={FIELD} value={department}
              onChange={(e) => {
                setDepartment(e.target.value);
                setSignaturePicks({}); // chữ ký thuộc khoa của giấy: đổi khoa thì chọn lại
              }}
            >
              <option value="">-- Chọn khoa/phòng --</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : user?.department ? (
            <div id="paper-department" className="w-full rounded-md border border-input bg-muted px-3 py-2 text-sm text-muted-foreground">
              {user.department.name} ({user.department.code})
            </div>
          ) : (
            <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              Tài khoản của bạn chưa được gán khoa/phòng — vui lòng liên hệ quản trị viên trước khi tạo giấy.
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="paper-date" className="text-sm font-medium text-foreground">
            Ngày giấy
          </label>
          <DateInput id="paper-date" max={today} value={date} onChange={setDate} invalid={!dateValid} />
          <p className="text-xs text-muted-foreground">
            {dateValid ? "Ngày ghi trên giấy. Chọn ngày cũ khi nhập bù giấy đã lập; mã giấy theo năm của ngày này." : "Ngày không hợp lệ hoặc ở tương lai."}
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="paper-title" className="text-sm font-medium text-foreground">
            Tiêu đề tài liệu
          </label>
          <input id="paper-title" className={FIELD} value={effectiveTitle} onChange={(e) => setTitle(e.target.value)} />
          <p className="text-xs text-muted-foreground">Tên hiện trong danh sách, không in lên giấy.</p>
        </div>

        {subType === "PROPOSE_REPAIR" && (
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-sm font-medium text-foreground">Tài sản liên quan (không bắt buộc)</label>
            <AssetPicker
              value={relatedAsset}
              selectedLabel={assetLabel}
              onChange={(id, label) => {
                setRelatedAsset(id);
                setAssetLabel(label);
                // Dòng thiết bị đầu còn trống thì điền tên tài sản cho đỡ gõ.
                if (id && label && state.rows.length > 0 && !state.rows[0].name.trim()) {
                  setState((s) => ({ ...s, rows: s.rows.map((r, i) => (i === 0 ? { ...r, name: label } : r)) }));
                }
              }}
            />
            <p className="text-xs text-muted-foreground">
              Chỉ chọn khi thiết bị có trong danh mục tài sản (khi duyệt xong tài sản chuyển sang “đang bảo trì”). Sửa điện thoại, mạng, kẹt giấy… cứ để trống.
            </p>
          </div>
        )}

        {department && paper?.signerSlots && (
          <SignaturePicker department={department} slots={paper.signerSlots} value={signaturePicks} onPick={pickSignature} autoSelect />
        )}

        {canMarkCompleted && (
          <label className="flex items-start gap-2 text-sm md:col-span-2">
            <input type="checkbox" className="mt-0.5" checked={markCompleted} onChange={(e) => setMarkCompleted(e.target.checked)} />
            <span>
              <strong>Đã ký, hoàn tất</strong> — giấy đã ký ngoài đời (nhập bù): lưu ở trạng thái hoàn tất, không đi qua bước duyệt, không báo “có tài liệu mới”. Áp dụng cả cho biên bản nếu lập luôn.
            </span>
          </label>
        )}
      </div>

      {(hints.length > 0 || duplicates.length > 0 || sameDayInk.length > 0) && (
        <div className="space-y-2" data-testid="paper-hints">
          {hints.map((h) => (
            <div
              key={`${h.code}-${h.rows.join(",")}`}
              className={`flex flex-wrap items-start justify-between gap-2 rounded-md border px-3 py-2 text-sm ${
                h.level === "warning" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-sky-200 bg-sky-50 text-sky-900"
              }`}
            >
              <p className="flex items-start gap-2">
                {h.level === "warning" ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <Info className="mt-0.5 size-4 shrink-0" />}
                <span>
                  {h.message} <span className="opacity-70">(dòng {h.rows.join(", ")})</span>
                </span>
              </p>
              {h.suggestedSubType && isPaperProposalSubType(h.suggestedSubType) && h.suggestedSubType !== subType && (
                <Button type="button" variant="secondary" size="sm" onClick={() => setSubType(h.suggestedSubType as PaperProposalSubType)}>
                  Đổi sang “{PAPER_SUB_TYPE_LABEL[h.suggestedSubType as PaperProposalSubType]}”
                </Button>
              )}
            </div>
          ))}

          {duplicates.length > 0 && (
            <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                Khoa này đã có giấy cùng loại, cùng ngày, trùng tên thiết bị:{" "}
                {duplicates.map((d, i) => (
                  <span key={d.id}>
                    {i > 0 && ", "}
                    <Link className="font-medium underline" to={`/app/documents/${d.id}`} target="_blank" rel="noreferrer">
                      {d.documentCode || d.title}
                    </Link>
                  </span>
                ))}
                . Kiểm tra để khỏi nhập trùng.
              </span>
            </p>
          )}

          {sameDayInk.length > 0 && (
            <p className="flex items-start gap-2 rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
              <Info className="mt-0.5 size-4 shrink-0" />
              <span>
                Khoa này đã có giấy đề xuất thay mực cùng ngày:{" "}
                {sameDayInk.map((d, i) => (
                  <span key={d.id}>
                    {i > 0 && ", "}
                    <Link className="font-medium underline" to={`/app/documents/${d.id}`} target="_blank" rel="noreferrer">
                      {d.documentCode || d.title}
                    </Link>
                    {d.hasReport ? " (đã có biên bản)" : ""}
                  </span>
                ))}
                . Linh kiện máy in thường gắn vào giấy đó và lập biên bản xác nhận tình trạng, thay vì tạo giấy mới.
              </span>
            </p>
          )}
        </div>
      )}

      {!department ? (
        <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
          Chọn khoa/phòng để hiện tờ giấy.
        </p>
      ) : !dateValid ? (
        <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
          Chọn ngày giấy hợp lệ (không ở tương lai) để hiện tờ giấy.
        </p>
      ) : !paper ? (
        <p className="rounded-md border border-dashed border-border px-3 py-8 text-center text-sm text-muted-foreground">
          {draft.isError ? parseApiError(draft.error).message : "Đang dựng tờ giấy..."}
        </p>
      ) : (
        <div className={draft.isPlaceholderData ? "opacity-70 transition-opacity" : "transition-opacity"} aria-busy={draft.isFetching}>
          <PaperEditSurface paper={paper} state={effectiveState} onPatch={patch} />
        </div>
      )}

      {paper && reportSubType && reportLabel && (
        <section className="space-y-3 rounded-md border border-border bg-card p-3" data-testid="inline-report-section">
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5" checked={withReport} onChange={(e) => setWithReport(e.target.checked)} />
            <span>
              <strong>Lập luôn {reportLabel}</strong> — hiện tờ biên bản ngay bên dưới, lưu cùng lúc với giấy đề xuất. Thiết bị lấy theo bảng ở giấy trên; người kiểm tra
              và địa điểm điền sẵn (sửa được).
            </span>
          </label>
          {reportOn && draft.data?.department && (
            <InlineReportPaper
              key={`${department}|${reportSubType}`}
              reportSubType={reportSubType}
              department={department}
              departmentInfo={draft.data.department}
              proposalMeta={proposalMeta}
              date={date}
              handleRef={reportRef}
            />
          )}
        </section>
      )}

      {(errors.length > 0 || apiError || (draft.isError && !!paper)) && (
        <div role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errors.map((m) => (
            <p key={m}>{m}</p>
          ))}
          {apiError && <p>{apiError.message}</p>}
          {draft.isError && paper && <p>{parseApiError(draft.error).message}</p>}
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => navigate("/app/documents")} disabled={saving}>
          Huỷ
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={() => save(true)} disabled={!paper || !dateValid || saving}>
          Lưu và nhập giấy tiếp
        </Button>
        <Button type="button" size="sm" onClick={() => save(false)} loading={saving} disabled={!paper || !dateValid}>
          {reportOn ? "Lưu giấy và biên bản" : "Lưu giấy"}
        </Button>
      </div>
    </div>
  );
}
