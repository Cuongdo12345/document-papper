import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AppModal } from "@/components/shared/AppModal";
import { Button } from "@/components/ui/button";
import { useBulkFillReports } from "@/features/documents/hooks/useBulkFillReports";
import {
  DEFAULT_REPORT_INSPECTOR,
  REMEDY_SUGGESTIONS,
  currentUserAsParticipant,
  type ParticipantFormValue,
} from "@/features/documents/utils/documentMeta";
import { usePermission } from "@/hooks/usePermission";
import { parseApiError } from "@/utils/parseApiError";
import type { BulkFillReportsResult } from "@/types/document.types";

const INPUT =
  "w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const LABEL = "text-sm font-medium text-foreground";
const HINT = "text-xs text-muted-foreground";

interface BulkFillReportsModalProps {
  open: boolean;
  onClose: () => void;
  /** Id các biên bản (REPORT, đang hoạt động) trong số dòng đã chọn. */
  reportIds: string[];
  /** Số dòng đã chọn nhưng KHÔNG phải biên bản — chỉ để báo cho người dùng biết sẽ bị bỏ qua. */
  skippedCount: number;
  /** Gọi khi đã điền xong ít nhất 1 biên bản (để bỏ chọn dòng). */
  onDone?: () => void;
}

/**
 * [DEV-126/FE-49] Điền hàng loạt thông tin biên bản (địa điểm, thành phần tham gia, hướng khắc phục) — dành cho
 * biên bản nhập từ Excel còn trống các trường này. Mặc định CHỈ điền chỗ còn trống, không ghi đè dữ liệu đã nhập.
 * Quyền theo khoa kiểm ở backend cho TỪNG biên bản (không đủ quyền thì biên bản đó nằm trong danh sách lỗi).
 */
export function BulkFillReportsModal({ open, onClose, reportIds, skippedCount, onDone }: BulkFillReportsModalProps) {
  const { user } = usePermission();
  const mutation = useBulkFillReports();

  const [location, setLocation] = useState("");
  // [DEV-134/FE-54] Điền sẵn người kiểm tra mặc định; địa điểm để trống thì tự lấy theo khoa/phòng của từng biên bản.
  const [locationFromDepartment, setLocationFromDepartment] = useState(true);
  // [DEV-135/FE-55] Biên bản của khoa/phòng tự thêm người đại diện khoa + "người sử dụng"; biên bản của Phòng KHTH-VTTBYT không đổi.
  const [representativeFromDepartment, setRepresentativeFromDepartment] = useState(true);
  const [participants, setParticipants] = useState<ParticipantFormValue[]>([{ ...DEFAULT_REPORT_INSPECTOR }]);
  const [remedy, setRemedy] = useState("");
  const [fillBlankOnly, setFillBlankOnly] = useState(true);
  const [result, setResult] = useState<BulkFillReportsResult | null>(null);

  const hasContent =
    !!location.trim() || locationFromDepartment || representativeFromDepartment || !!remedy.trim() || participants.some((p) => p.fullName?.trim());
  const apiError = mutation.error ? parseApiError(mutation.error) : null;

  function updateParticipant(index: number, patch: Partial<ParticipantFormValue>) {
    setParticipants((list) => list.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  }

  function handleClose() {
    if (mutation.isPending) return;
    onClose();
    // Xoá trạng thái sau khi đóng để lần mở sau bắt đầu sạch.
    setResult(null);
    mutation.reset();
  }

  function handleSubmit() {
    const filled = participants
      .filter((p) => p.fullName?.trim())
      .map((p) => ({
        ...(p.salutation ? { salutation: p.salutation } : {}),
        fullName: p.fullName!.trim(),
        ...(p.position?.trim() ? { position: p.position.trim() } : {}),
      }));
    mutation.mutate(
      {
        ids: reportIds,
        fillBlankOnly,
        ...(location.trim() ? { location: location.trim() } : locationFromDepartment ? { locationFromDepartment: true } : {}),
        ...(representativeFromDepartment ? { representativeFromDepartment: true } : {}),
        ...(filled.length > 0 ? { participants: filled } : {}),
        ...(remedy.trim() ? { remedy: remedy.trim() } : {}),
      },
      {
        onSuccess: (data) => {
          setResult(data);
          if (data.updatedIds.length > 0) onDone?.();
        },
      },
    );
  }

  return (
    <AppModal
      open={open}
      onClose={handleClose}
      title="Điền thông tin biên bản"
      size="lg"
      footer={
        result ? (
          <Button type="button" size="sm" onClick={handleClose}>
            Đóng
          </Button>
        ) : (
          <>
            <Button type="button" variant="secondary" size="sm" onClick={handleClose} disabled={mutation.isPending}>
              Huỷ
            </Button>
            <Button type="button" size="sm" onClick={handleSubmit} loading={mutation.isPending} disabled={!hasContent}>
              Điền cho {reportIds.length} biên bản
            </Button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-3" data-testid="bulk-fill-result">
          <p className="text-sm text-foreground">
            Đã điền <strong>{result.updatedIds.length}</strong> biên bản
            {result.unchangedIds.length > 0 && <>, {result.unchangedIds.length} biên bản không có gì để điền (đã có dữ liệu)</>}
            {result.failed.length > 0 && <>, {result.failed.length} biên bản không điền được</>}.
          </p>
          {result.failed.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
              {Array.from(new Set(result.failed.map((f) => f.message))).map((message) => (
                <li key={message}>
                  {message} ({result.failed.filter((f) => f.message === message).length} biên bản)
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Áp dụng cho <strong className="text-foreground">{reportIds.length}</strong> biên bản đã chọn.
            {skippedCount > 0 && <> {skippedCount} mục đã chọn không phải biên bản sẽ bị bỏ qua.</>} Chỉ điền các ô có nội dung bên dưới (người kiểm tra mặc định đã điền sẵn, sửa hoặc xoá được).
          </p>

          <div className="space-y-1.5">
            <label htmlFor="bulk-location" className={LABEL}>
              Địa điểm lập biên bản
            </label>
            <input
              id="bulk-location"
              className={INPUT}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Để trống = theo phòng/khoa của từng biên bản (VD: phòng TCKT)"
            />
            <label className="flex items-start gap-2 text-sm text-foreground">
              <input type="checkbox" className="mt-1" checked={locationFromDepartment} onChange={(e) => setLocationFromDepartment(e.target.checked)} />
              <span>
                Ô trên để trống thì tự lấy theo phòng/khoa của từng biên bản
                <span className={`block ${HINT}`}>VD biên bản của Phòng TCKT điền "phòng TCKT".</span>
              </span>
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className={LABEL}>Thành phần tham gia</span>
              <div className="flex gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setParticipants((l) => [...l, currentUserAsParticipant(user)])}>
                  <Plus /> Thêm tôi
                </Button>
                <Button type="button" variant="secondary" size="sm" onClick={() => setParticipants((l) => [...l, { salutation: "", fullName: "", position: "" }])}>
                  <Plus /> Thêm người
                </Button>
              </div>
            </div>
            <label className="flex items-start gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                className="mt-1"
                checked={representativeFromDepartment}
                onChange={(e) => setRepresentativeFromDepartment(e.target.checked)}
              />
              <span>
                Biên bản của khoa/phòng: tự thêm người đại diện khoa và "Họ và tên người sử dụng"
                <span className={`block ${HINT}`}>
                  Lấy theo người đại diện đã nhập ở trang Khoa/phòng; khoa nào chưa nhập thì bỏ qua. Biên bản của Phòng KHTH-VTTBYT không đổi.
                </span>
              </span>
            </label>
            {participants.map((p, index) => (
              <div key={index} className="grid grid-cols-12 gap-2 rounded-md border border-border p-2">
                <div className="col-span-4 sm:col-span-2">
                  <select
                    aria-label={`Danh xưng người ${index + 1}`}
                    className={INPUT}
                    value={p.salutation ?? ""}
                    onChange={(e) => updateParticipant(index, { salutation: e.target.value })}
                  >
                    <option value="">(chọn)</option>
                    <option value="Ông">Ông</option>
                    <option value="Bà">Bà</option>
                  </select>
                </div>
                <div className="col-span-8 sm:col-span-4">
                  <input
                    placeholder="Họ tên"
                    aria-label={`Họ tên người ${index + 1}`}
                    className={INPUT}
                    value={p.fullName ?? ""}
                    onChange={(e) => updateParticipant(index, { fullName: e.target.value })}
                  />
                </div>
                <div className="col-span-10 sm:col-span-5">
                  <input
                    placeholder="Chức danh, đơn vị"
                    aria-label={`Chức danh người ${index + 1}`}
                    className={INPUT}
                    value={p.position ?? ""}
                    onChange={(e) => updateParticipant(index, { position: e.target.value })}
                  />
                </div>
                <div className="col-span-2 flex items-center justify-end sm:col-span-1">
                  <Button type="button" variant="ghost" size="sm" aria-label="Xoá người" onClick={() => setParticipants((l) => l.filter((_, i) => i !== index))}>
                    <Trash2 className="text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="bulk-remedy" className={LABEL}>
              Hướng khắc phục
            </label>
            <textarea id="bulk-remedy" rows={2} className={INPUT} value={remedy} onChange={(e) => setRemedy(e.target.value)} />
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={HINT}>Gợi ý:</span>
              {REMEDY_SUGGESTIONS.map((phrase) => (
                <Button key={phrase} type="button" variant="secondary" size="sm" onClick={() => setRemedy(phrase)}>
                  {phrase}
                </Button>
              ))}
            </div>
          </div>

          <label className="flex items-start gap-2 text-sm text-foreground">
            <input type="checkbox" className="mt-1" checked={fillBlankOnly} onChange={(e) => setFillBlankOnly(e.target.checked)} />
            <span>
              Chỉ điền chỗ còn trống (khuyên dùng)
              <span className={`block ${HINT}`}>Bỏ chọn nếu muốn ghi đè cả những biên bản đã có thông tin này.</span>
            </span>
          </label>

          {apiError && (
            <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {apiError.message}
            </p>
          )}
        </div>
      )}
    </AppModal>
  );
}
