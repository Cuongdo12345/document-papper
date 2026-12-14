import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Crop, FileUp, Save } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { useDepartments } from "@/features/departments/hooks/useDepartments";
import { useCreateSignature } from "@/features/signatures/hooks/useSignatures";
import { CropAdjustModal } from "@/features/signatures/components/CropAdjustModal";
import { CHECKER_STYLE } from "@/features/signatures/components/checker";
import { ocrPageRegion, ocrSignerName, releaseOcr } from "@/features/signatures/utils/ocr";
import { analyzePage, cutPreview, cutSignature, openPdf, renderPageToCanvas, type PixelRect } from "@/features/signatures/utils/pdfScan";
import { HEADER_BOX, type NormBox } from "@/features/signatures/utils/scanLayout";
import { departmentLineFromOcr, matchDepartment, type DepartmentRef } from "@/features/signatures/utils/scanText";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import { SIGNATURE_ROLE_LABEL, type SignatureRole } from "@/types/signature.types";
import { findKhthDepartment } from "@/features/signatures/utils/departmentCode";

const INPUT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";


/** Vùng OCR tên khoa/phòng: nửa trái phần đầu giấy (cột quốc hiệu bên phải bỏ ra cho đỡ nhiễu). */
const DEPARTMENT_OCR_BOX: NormBox = { x: 0.03, y: 0.03, w: 0.47, h: 0.17 };

type SaveStatus = "idle" | "saving" | "saved" | "duplicate" | "error";

interface SlotState {
  role: SignatureRole;
  box: NormBox;
  blob: Blob | null;
  previewUrl: string | null;
  include: boolean;
  name: string;
  /** Tên do OCR tự điền (chưa được người dùng sửa) → hiện nhắc kiểm tra. */
  nameAuto: boolean;
  status: SaveStatus;
  message?: string;
}

/** Kết quả nhận dạng chữ đầu giấy của một trang. */
interface PageOcr {
  /** Dòng tên khoa/phòng đọc được (null = không đọc được). */
  text: string | null;
  /** Tên khoa/phòng đã khớp và tự chọn (null = không khớp khoa/phòng nào). */
  matchedName: string | null;
  failed: boolean;
}

interface PageState {
  page: number;
  loading: boolean;
  error?: string;
  headerUrl: string | null;
  confidence: "high" | "low";
  departmentId: string;
  ocr: PageOcr | null;
  slots: SlotState[];
}

/** Nhập chữ ký từ file PDF scan các giấy đề xuất đã ký. Mọi xử lý ảnh làm ngay trên máy; chỉ ảnh chữ ký đã duyệt mới gửi lên máy chủ. */
export function ImportSignaturesPage() {
  const [file, setFile] = useState<File | null>(null);
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [pages, setPages] = useState<PageState[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [adjust, setAdjust] = useState<{ pageIndex: number; slotIndex: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const urlsRef = useRef<Set<string>>(new Set());
  const runRef = useRef(0);
  const deptRef = useRef<DepartmentRef[]>([]);

  const departments = useDepartments({ page: 1, limit: 200 });
  const createMutation = useCreateSignature();
  const deptList = useMemo(() => departments.data?.data ?? [], [departments.data]);
  useEffect(() => {
    deptRef.current = deptList;
  }, [deptList]);
  // Chữ ký vai trò KHTH luôn thuộc Phòng KHTH-VTTBYT (so mã như backend: bỏ khoảng trắng, in hoa — DEV-150/FE-76, F3-02).
  const khthDepartment = findKhthDepartment(deptList);

  const trackUrl = useCallback((blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urlsRef.current.add(url);
    return url;
  }, []);
  const releaseUrl = useCallback((url: string | null) => {
    if (url && urlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      urlsRef.current.delete(url);
    }
  }, []);

  useEffect(() => {
    const urls = urlsRef.current;
    const run = runRef;
    return () => {
      run.current += 1; // dừng vòng xử lý đang chạy
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
      void releaseOcr();
    };
  }, []);

  const knownNames = useMemo(() => {
    const set = new Set<string>();
    pages.forEach((p) => p.slots.forEach((s) => s.name.trim() && set.add(s.name.trim())));
    return [...set];
  }, [pages]);

  const updatePage = (index: number, patch: Partial<PageState>) =>
    setPages((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const updateSlot = (pageIndex: number, slotIndex: number, patch: Partial<SlotState>) =>
    setPages((prev) =>
      prev.map((p, i) => (i === pageIndex ? { ...p, slots: p.slots.map((s, j) => (j === slotIndex ? { ...s, ...patch } : s)) } : p)),
    );

  const processFile = async (selected: File) => {
    const run = ++runRef.current;
    urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    urlsRef.current.clear();
    setFile(selected);
    setPages([]);
    setPdf(null);
    setLoadError(null);
    setProgress(null);
    try {
      const doc = await openPdf(selected);
      if (run !== runRef.current) return;
      setPdf(doc);
      setPages(
        Array.from({ length: doc.numPages }, (_, i) => ({
          page: i + 1,
          loading: true,
          headerUrl: null,
          confidence: "low" as const,
          departmentId: "",
          ocr: null,
          slots: [],
        })),
      );
      let khthTaken = false;
      for (let n = 1; n <= doc.numPages; n++) {
        if (run !== runRef.current) return;
        setProgress({ done: n - 1, total: doc.numPages });
        try {
          const canvas = await renderPageToCanvas(doc, n);
          const layout = analyzePage(canvas);
          const headerUrl = await cutPreview(canvas, HEADER_BOX);
          const slots: SlotState[] = [];
          const rects: Array<PixelRect | null> = [];
          for (const column of layout.columns) {
            const cut = await cutSignature(canvas, column.box);
            rects.push(cut?.rect ?? null);
            const isKhth = column.role === "KHTH";
            slots.push({
              role: column.role,
              box: column.box,
              blob: cut?.blob ?? null,
              previewUrl: cut ? trackUrl(cut.blob) : null,
              // Chữ ký Phòng KHTH-VTTBYT giống nhau trên mọi trang: chỉ tự chọn nhập ở trang đầu tiên có nó.
              include: !!cut && (!isKhth || !khthTaken),
              name: "",
              nameAuto: false,
              status: "idle",
            });
            if (isKhth && cut) khthTaken = true;
          }

          // Nhận dạng chữ (OCR) tên khoa/phòng ở đầu giấy và tên in dưới từng chữ ký. Lỗi OCR không làm hỏng trang: nhập tay như cũ.
          let ocr: PageOcr = { text: null, matchedName: null, failed: false };
          let departmentId = "";
          try {
            const headerLines = await ocrPageRegion(canvas, DEPARTMENT_OCR_BOX, "block");
            if (run !== runRef.current) return;
            const text = departmentLineFromOcr(headerLines);
            const match = text ? matchDepartment(text, deptRef.current) : null;
            departmentId = match?.department._id ?? "";
            ocr = { text, matchedName: match ? match.department.name : null, failed: false };
            for (let i = 0; i < slots.length; i++) {
              const rect = rects[i];
              if (!rect) continue;
              const guess = await ocrSignerName(canvas, rect);
              if (run !== runRef.current) return;
              if (guess) {
                slots[i].name = guess.name;
                slots[i].nameAuto = true;
              }
            }
          } catch {
            ocr = { ...ocr, failed: true };
          }
          if (run !== runRef.current) return;
          setPages((prev) =>
            prev.map((p) => (p.page === n ? { ...p, loading: false, headerUrl, confidence: layout.confidence, departmentId, ocr, slots } : p)),
          );
        } catch (e) {
          if (run !== runRef.current) return;
          setPages((prev) => prev.map((p) => (p.page === n ? { ...p, loading: false, error: e instanceof Error ? e.message : "Lỗi đọc trang" } : p)));
        }
      }
      setProgress(null);
    } catch {
      if (run !== runRef.current) return;
      setLoadError("Không đọc được file PDF. Hãy chọn đúng file PDF scan (không đặt mật khẩu).");
    }
  };

  const applyAdjust = async (box: NormBox) => {
    if (!adjust || !pdf) return;
    const { pageIndex, slotIndex } = adjust;
    setAdjust(null);
    try {
      const canvas = await renderPageToCanvas(pdf, pages[pageIndex].page);
      const cut = await cutSignature(canvas, box);
      const old = pages[pageIndex].slots[slotIndex];
      releaseUrl(old.previewUrl);
      updateSlot(pageIndex, slotIndex, {
        box,
        blob: cut?.blob ?? null,
        previewUrl: cut ? trackUrl(cut.blob) : null,
        include: !!cut,
        status: "idle",
        message: cut ? undefined : "Vùng đã chọn không có nét mực",
      });
    } catch {
      toast.error("Không cắt lại được vùng này");
    }
  };

  const departmentFor = (page: PageState, slot: SlotState) => (slot.role === "KHTH" ? khthDepartment?._id ?? "" : page.departmentId);

  /** Các chữ ký sẽ nhập: đã tick, có ảnh, đủ khoa/phòng và tên người ký. */
  const readiness = (page: PageState, slot: SlotState) => {
    if (!slot.include || !slot.blob) return null;
    if (slot.status === "saved") return "saved";
    if (!departmentFor(page, slot)) return slot.role === "KHTH" ? "Chưa có phòng KHTH-VTTBYT trong danh sách khoa/phòng" : "Chưa chọn khoa/phòng";
    if (slot.name.trim().length < 2) return "Chưa nhập tên người ký";
    return "ok";
  };

  const totals = useMemo(() => {
    let ready = 0;
    let incomplete = 0;
    let unchecked = 0;
    pages.forEach((p) =>
      p.slots.forEach((s) => {
        const r = readiness(p, s);
        if (r === "ok") {
          ready++;
          if (s.nameAuto) unchecked++;
        } else if (r && r !== "saved") incomplete++;
      }),
    );
    return { ready, incomplete, unchecked };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, khthDepartment]);

  const saveAll = async () => {
    if (!file) return;
    setSaving(true);
    let ok = 0;
    let dup = 0;
    let failed = 0;
    for (let i = 0; i < pages.length; i++) {
      for (let j = 0; j < pages[i].slots.length; j++) {
        const page = pages[i];
        const slot = page.slots[j];
        if (readiness(page, slot) !== "ok") continue;
        updateSlot(i, j, { status: "saving", message: undefined });
        try {
          await createMutation.mutateAsync({
            image: slot.blob!,
            department: departmentFor(page, slot),
            role: slot.role,
            signerName: slot.name.trim(),
            sourceFile: file.name.slice(0, 200),
            sourcePage: page.page,
          });
          updateSlot(i, j, { status: "saved", message: undefined });
          ok++;
        } catch (e) {
          const parsed = parseApiError(e);
          const isDup = (e as { response?: { status?: number } })?.response?.status === 409;
          updateSlot(i, j, { status: isDup ? "duplicate" : "error", message: parsed.message });
          if (isDup) dup++;
          else failed++;
        }
      }
    }
    setSaving(false);
    if (failed > 0) toast.error(`Đã nhập ${ok} chữ ký, ${dup} trùng, ${failed} lỗi — xem từng dòng bên dưới`);
    else toast.success(`Đã nhập ${ok} chữ ký${dup ? `, ${dup} chữ ký đã có sẵn (bỏ qua)` : ""}`);
  };

  const sameAsPrevious = (index: number) => {
    if (index === 0) return;
    updatePage(index, { departmentId: pages[index - 1].departmentId });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Nhập chữ ký từ bản scan"
        breadcrumb={[{ label: "Chữ ký khoa/phòng", to: "/app/signatures" }, { label: "Nhập từ bản scan" }]}
        description="Chọn file PDF scan các giấy đề xuất đã ký. Hệ thống tự cắt từng ô ký, tự đọc tên khoa/phòng và tên người ký (bạn kiểm tra lại, sửa nếu sai) rồi lưu."
      />

      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-4 shadow-xs">
        <Button asChild variant="secondary" size="sm">
          <label className="cursor-pointer">
            <FileUp /> Chọn file PDF
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              data-testid="scan-file-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void processFile(f);
                e.target.value = "";
              }}
            />
          </label>
        </Button>
        <span className="text-sm text-muted-foreground">
          {file ? file.name : "File scan được xử lý ngay trên máy bạn, không gửi lên máy chủ — chỉ ảnh chữ ký bạn duyệt mới được lưu."}
        </span>
        {progress && (
          <span className="text-sm" role="status">
            Đang đọc trang {Math.min(progress.done + 1, progress.total)}/{progress.total}…
          </span>
        )}
      </div>

      {loadError && <p className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">{loadError}</p>}

      {pages.length > 0 && (
        <>
          <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card/95 p-3 shadow-sm backdrop-blur">
            <p className="text-sm">
              Sẵn sàng nhập: <b>{totals.ready}</b> chữ ký
              {totals.unchecked > 0 && (
                <span className="text-warning-foreground dark:text-warning" data-testid="auto-names-note">
                  {" "}
                  · {totals.unchecked} tên do máy tự đọc, chưa chắc đúng — hãy kiểm tra (sửa ngay ở ô tên)
                </span>
              )}
              {totals.incomplete > 0 && <span className="text-warning-foreground dark:text-warning"> · {totals.incomplete} chữ ký còn thiếu khoa/phòng hoặc tên (sẽ bỏ qua)</span>}
            </p>
            <div className="flex gap-2">
              <Button asChild variant="ghost" size="sm">
                <Link to="/app/signatures">Về thư viện</Link>
              </Button>
              <Button type="button" size="sm" onClick={saveAll} loading={saving} disabled={saving || totals.ready === 0 || !!progress}>
                <Save /> Lưu {totals.ready} chữ ký
              </Button>
            </div>
          </div>

          <datalist id="signature-known-names">
            {knownNames.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>

          <ul className="space-y-4">
            {pages.map((p, pageIndex) => (
              <li key={p.page} className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-xs" data-testid={`scan-page-${p.page}`}>
                <div className="flex flex-wrap items-start gap-4">
                  <div className="w-64 shrink-0 space-y-1">
                    <p className="text-sm font-medium">Trang {p.page}</p>
                    {p.headerUrl ? (
                      <img src={p.headerUrl} alt={`Đầu giấy trang ${p.page}`} className="w-full rounded border border-border" />
                    ) : (
                      <div className="h-16 rounded border border-dashed border-border text-center text-xs leading-[4rem] text-muted-foreground">
                        {p.loading ? "Đang đọc…" : "—"}
                      </div>
                    )}
                  </div>
                  <div className="min-w-60 flex-1 space-y-2">
                    <label className="flex flex-col gap-1 text-sm">
                      Khoa/phòng của giấy này
                      <div className="flex gap-2">
                        <select
                          className={INPUT_CLASS}
                          value={p.departmentId}
                          onChange={(e) => updatePage(pageIndex, { departmentId: e.target.value })}
                          disabled={p.loading}
                          aria-label={`Khoa/phòng trang ${p.page}`}
                        >
                          <option value="">— Chọn khoa/phòng —</option>
                          {deptList.map((d) => (
                            <option key={d._id} value={d._id}>
                              {d.shortName || d.name}
                            </option>
                          ))}
                        </select>
                        {pageIndex > 0 && (
                          <Button type="button" variant="secondary" size="sm" onClick={() => sameAsPrevious(pageIndex)} className="shrink-0">
                            Giống trang trước
                          </Button>
                        )}
                      </div>
                    </label>
                    {p.ocr && !p.loading && <OcrNote ocr={p.ocr} />}
                    {p.confidence === "low" && !p.loading && !p.error && (
                      <StatusBadge variant="warning">Dò ô ký chưa chắc chắn — hãy kiểm tra, cắt lại nếu cần</StatusBadge>
                    )}
                    {p.error && <StatusBadge variant="destructive">{p.error}</StatusBadge>}
                  </div>
                </div>

                <div className="grid gap-3 md:grid-cols-3">
                  {p.slots.map((s, slotIndex) => {
                    const r = readiness(p, s);
                    return (
                      <div key={`${s.role}-${slotIndex}`} className="space-y-2 rounded-md border border-border p-3">
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 text-sm font-medium">
                            <input
                              type="checkbox"
                              checked={s.include}
                              disabled={!s.blob || s.status === "saved"}
                              onChange={(e) => updateSlot(pageIndex, slotIndex, { include: e.target.checked })}
                            />
                            {SIGNATURE_ROLE_LABEL[s.role]}
                          </label>
                          <Button type="button" variant="ghost" size="sm" onClick={() => setAdjust({ pageIndex, slotIndex })} disabled={saving}>
                            <Crop /> Cắt lại
                          </Button>
                        </div>
                        <div className="flex h-28 items-center justify-center overflow-hidden rounded border border-border bg-white" style={CHECKER_STYLE}>
                          {s.previewUrl ? (
                            <img src={s.previewUrl} alt={`Chữ ký ${SIGNATURE_ROLE_LABEL[s.role]} trang ${p.page}`} className="max-h-full max-w-full object-contain" />
                          ) : (
                            <span className="text-xs text-muted-foreground">Ô ký trống</span>
                          )}
                        </div>
                        {s.role === "KHTH" ? (
                          <p className="text-xs text-muted-foreground">Lưu vào phòng {khthDepartment ? khthDepartment.shortName || khthDepartment.name : "KHTH-VTTBYT (chưa tìm thấy)"}</p>
                        ) : null}
                        <input
                          className={`${INPUT_CLASS} ${s.nameAuto && s.status !== "saved" ? "border-warning" : ""}`}
                          list="signature-known-names"
                          placeholder="Tên người ký"
                          value={s.name}
                          maxLength={120}
                          disabled={!s.blob || s.status === "saved"}
                          aria-label={`Tên người ký ${SIGNATURE_ROLE_LABEL[s.role]} trang ${p.page}`}
                          onChange={(e) => updateSlot(pageIndex, slotIndex, { name: e.target.value, nameAuto: false })}
                        />
                        {s.nameAuto && s.name && s.status !== "saved" && <p className="text-xs text-warning-foreground dark:text-warning">Tự đọc từ ảnh — hãy kiểm tra lại tên.</p>}
                        <SlotStatus status={s.status} message={s.message} hint={s.include && r !== "ok" && r !== "saved" ? r : null} />
                      </div>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {adjust && pdf && (
        <CropAdjustModal
          pdf={pdf}
          pageNumber={pages[adjust.pageIndex].page}
          title={`Cắt lại — ${SIGNATURE_ROLE_LABEL[pages[adjust.pageIndex].slots[adjust.slotIndex].role]} (trang ${pages[adjust.pageIndex].page})`}
          initialBox={pages[adjust.pageIndex].slots[adjust.slotIndex].box}
          onApply={applyAdjust}
          onClose={() => setAdjust(null)}
        />
      )}
    </div>
  );
}

function OcrNote({ ocr }: { ocr: PageOcr }) {
  if (ocr.failed) return <p className="text-xs text-muted-foreground">Không chạy được nhận dạng chữ — hãy chọn khoa/phòng và nhập tên tay.</p>;
  if (ocr.matchedName) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="ocr-note">
        Tự nhận dạng đầu giấy: «{ocr.text}» → đã chọn <b>{ocr.matchedName}</b>. Hãy kiểm tra lại.
      </p>
    );
  }
  if (ocr.text) {
    return (
      <p className="text-xs text-warning-foreground dark:text-warning" data-testid="ocr-note">
        Đọc được «{ocr.text}» nhưng không khớp khoa/phòng nào trong danh sách — hãy chọn tay.
      </p>
    );
  }
  return <p className="text-xs text-warning-foreground dark:text-warning" data-testid="ocr-note">Không đọc được tên khoa/phòng ở đầu giấy — hãy chọn tay.</p>;
}

function SlotStatus({ status, message, hint }: { status: SaveStatus; message?: string; hint: string | null }) {
  if (status === "saving") return <p className="text-xs text-muted-foreground">Đang lưu…</p>;
  if (status === "saved") return <StatusBadge variant="success">Đã lưu</StatusBadge>;
  if (status === "duplicate") return <StatusBadge variant="info" title={message}>Đã có trong thư viện</StatusBadge>;
  if (status === "error") return <p className="text-xs text-destructive">{message ?? "Lỗi khi lưu"}</p>;
  if (message) return <p className="text-xs text-destructive">{message}</p>;
  if (hint) return <p className="text-xs text-warning-foreground dark:text-warning">{hint}</p>;
  return null;
}
