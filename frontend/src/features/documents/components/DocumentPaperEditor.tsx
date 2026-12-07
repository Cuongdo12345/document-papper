import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DocumentPaperPreview } from "@/features/documents/components/DocumentPaperPreview";
import { INDENT_STYLE } from "@/features/documents/utils/paperStyle";
import { useUpdateDocument } from "@/features/documents/hooks/useUpdateDocument";
import { REMEDY_SUGGESTIONS, currentUserAsParticipant } from "@/features/documents/utils/documentMeta";
import {
  emptyDevice,
  emptyParticipant,
  emptyRow,
  initPaperEditState,
  isPaperEditDirty,
  paperEditToMeta,
  type PaperEditState,
} from "@/features/documents/utils/paperEdit";
import { usePermission } from "@/hooks/usePermission";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { Document, PaperModel } from "@/types/document.types";

/** Ô gõ trên giấy: nền xanh nhạt + gạch chấm để thấy rõ chỗ điền được; chữ kế thừa font của giấy. */
const INK =
  "rounded-sm border-0 border-b border-dotted border-neutral-500 bg-sky-50 px-1 py-0 font-[inherit] text-[inherit] text-black outline-none placeholder:text-neutral-400 focus:border-solid focus:border-sky-600 focus:bg-sky-100";

function Ink({
  value,
  onChange,
  label,
  placeholder = "……………",
  className = "",
  width,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
  className?: string;
  /** Độ rộng theo số ký tự (ô nằm giữa dòng chữ); bỏ trống = giãn hết chỗ còn lại. */
  width?: number;
}) {
  return (
    <input
      aria-label={label}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      style={width ? { width: `${Math.max(width, value.length + 2)}ch` } : undefined}
      className={`${INK} ${width ? "" : "min-w-0 flex-1"} ${className}`}
    />
  );
}

/** Ô nhiều dòng (kết quả kiểm tra, hướng khắc phục): tự giãn chiều cao theo nội dung. */
function InkArea({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <textarea
      aria-label={label}
      value={value}
      placeholder="……………………………"
      rows={1}
      onChange={(e) => onChange(e.target.value)}
      ref={(el) => {
        if (el) {
          el.style.height = "auto";
          el.style.height = `${el.scrollHeight}px`;
        }
      }}
      className={`${INK} min-w-0 flex-1 resize-none overflow-hidden leading-relaxed`}
    />
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button type="button" variant="secondary" size="sm" onClick={onClick}>
      <Plus /> {children}
    </Button>
  );
}

interface DocumentPaperEditorProps {
  document: Document;
  paper: PaperModel;
  /** Đóng chế độ sửa (đã lưu hoặc huỷ). */
  onClose: () => void;
}

/**
 * [DEV-128/FE-51] Sửa trực tiếp trên bản giấy: gõ thẳng vào các ô nền xanh nằm đúng chỗ trên tờ giấy (địa điểm, người
 * tham gia, thiết bị, kết quả, hướng khắc phục; giấy đề xuất: đơn vị báo và bảng thiết bị). Câu chữ cố định của mẫu giấy,
 * ngày lập và khối ký KHÔNG sửa được ở đây (do mẫu của bệnh viện). Lưu qua `PUT /documents/:id` (cùng quyền theo khoa,
 * khoá "đã duyệt", lịch sử phiên bản như form Sửa); đơn giá, linh kiện/chi phí và các trường bản giấy không in được giữ nguyên.
 * Cha nên truyền \`key\` đổi theo \`document.updatedAt\` để dựng lại trạng thái khi dữ liệu đổi.
 */
export function DocumentPaperEditor({ document, paper, onClose }: DocumentPaperEditorProps) {
  const { user } = usePermission();
  const updateMutation = useUpdateDocument();
  const [initial] = useState(() => initPaperEditState(paper));
  const [state, setState] = useState<PaperEditState>(initial);
  const [errors, setErrors] = useState<string[]>([]);

  const dirty = isPaperEditDirty(initial, state);
  const apiError = updateMutation.error ? parseApiError(updateMutation.error) : null;

  const patch = (partial: Partial<PaperEditState>) => setState((s) => ({ ...s, ...partial }));

  function handleSave() {
    const result = paperEditToMeta(document, paper, state);
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors([]);
    updateMutation.mutate(
      { id: document._id, body: { meta: result.meta } },
      {
        onSuccess: () => {
          toast.success("Đã cập nhật bản giấy");
          onClose();
        },
      },
    );
  }

  function handleCancel() {
    if (updateMutation.isPending) return;
    if (dirty && !window.confirm("Bỏ các thay đổi chưa lưu trên bản giấy?")) return;
    onClose();
  }

  // Câu "tiến hành kiểm tra…" nằm ở suffix của người cuối trong mô hình; in lại sau người cuối của danh sách đang sửa.
  let participantSuffix = "";
  for (const b of paper.blocks) {
    if (b.type === "line" && b.edit?.field === "participant" && b.edit.suffix) participantSuffix = b.edit.suffix;
  }

  const blocks = paper.blocks.map((block, i) => {
    if (block.type === "table") {
      if (!block.editable) return null;
      return (
        <div key={i} className="my-3">
          <table className="w-full border-collapse text-[0.95em]">
            <thead>
              <tr>
                {block.headers.map((h, c) => (
                  <th key={c} className="border border-black px-2 py-1 text-center font-normal">
                    {h}
                  </th>
                ))}
                <th className="w-8 border-0" aria-label="Xoá dòng" />
              </tr>
            </thead>
            <tbody>
              {state.rows.map((row, r) => (
                <tr key={row.key}>
                  <td className="border border-black px-2 py-1 text-center">{r + 1}</td>
                  <td className="border border-black p-0.5">
                    <Ink
                      label={`Tên thiết bị dòng ${r + 1}`}
                      value={row.name}
                      onChange={(v) => patch({ rows: state.rows.map((x) => (x.key === row.key ? { ...x, name: v } : x)) })}
                      className="w-full"
                    />
                  </td>
                  <td className="border border-black p-0.5">
                    <input
                      aria-label={`Số lượng dòng ${r + 1}`}
                      type="number"
                      min={1}
                      value={row.quantity}
                      onChange={(e) => patch({ rows: state.rows.map((x) => (x.key === row.key ? { ...x, quantity: e.target.value } : x)) })}
                      className={`${INK} w-full text-center`}
                    />
                  </td>
                  <td className="border border-black p-0.5">
                    <Ink
                      label={`${block.headers[3]} dòng ${r + 1}`}
                      value={row.note}
                      onChange={(v) => patch({ rows: state.rows.map((x) => (x.key === row.key ? { ...x, note: v } : x)) })}
                      className="w-full"
                    />
                  </td>
                  <td className="border-0 pl-1">
                    <button
                      type="button"
                      aria-label={`Xoá dòng ${r + 1}`}
                      className="rounded p-1 text-red-600 hover:bg-red-50 disabled:opacity-30"
                      disabled={state.rows.length <= 1}
                      onClick={() => patch({ rows: state.rows.filter((x) => x.key !== row.key) })}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-1.5 font-sans">
            <AddButton onClick={() => patch({ rows: [...state.rows, emptyRow()] })}>Thêm dòng thiết bị</AddButton>
          </div>
        </div>
      );
    }

    const e = block.edit;
    const spacing = block.spaceBefore ? "mt-3" : "mt-0.5";
    if (!e) {
      return (
        <p key={i} style={INDENT_STYLE[block.indent]} className={spacing}>
          {block.text}
        </p>
      );
    }

    switch (e.field) {
      case "location":
        return (
          <p key={i} style={INDENT_STYLE[block.indent]} className={spacing}>
            {e.prefix}
            <Ink label="Địa điểm lập biên bản" value={state.location} onChange={(v) => patch({ location: v })} width={18} />
            {e.suffix}
          </p>
        );
      case "reportingUnit":
        return (
          <p key={i} style={INDENT_STYLE[block.indent]} className={spacing}>
            {e.prefix}
            <Ink label="Đơn vị báo (in trong câu dẫn)" value={state.reportingUnit} onChange={(v) => patch({ reportingUnit: v })} width={18} />
            {e.suffix}
          </p>
        );
      case "deviceUser":
        return (
          <p key={i} style={INDENT_STYLE[block.indent]} className={spacing}>
            {e.prefix}
            <Ink label="Họ và tên người sử dụng" value={state.deviceUser} onChange={(v) => patch({ deviceUser: v })} width={18} />
          </p>
        );
      case "inspectionResult":
        return (
          <div key={i} style={{ paddingLeft: "2rem" }} className={`${spacing} flex items-start gap-1`}>
            <span className="shrink-0">{e.prefix}</span>
            <InkArea label="Kết quả kiểm tra" value={state.inspectionResult} onChange={(v) => patch({ inspectionResult: v })} />
          </div>
        );
      case "remedy":
        return (
          <div key={i} className={spacing} style={{ paddingLeft: "2rem" }}>
            <div className="flex items-start gap-1">
              <span className="shrink-0">{e.prefix}</span>
              <InkArea label="Hướng khắc phục" value={state.remedy} onChange={(v) => patch({ remedy: v })} />
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 font-sans text-xs text-neutral-600">
              <span>Gợi ý:</span>
              {REMEDY_SUGGESTIONS.map((phrase) => (
                <Button key={phrase} type="button" variant="secondary" size="sm" onClick={() => patch({ remedy: phrase })}>
                  {phrase}
                </Button>
              ))}
            </div>
          </div>
        );
      case "participant":
        // Cả danh sách người vẽ MỘT lần ở dòng đầu (số dòng theo trạng thái, không theo mô hình lúc mở).
        if (e.index !== 0) return null;
        return (
          <div key={i} style={INDENT_STYLE[2]}>
            {state.participants.map((p, j) => (
              <div key={p.key} className={`${spacing} flex flex-wrap items-center gap-1`}>
                <span>- </span>
                <select
                  aria-label={`Danh xưng người ${j + 1}`}
                  value={p.salutation}
                  onChange={(ev) => patch({ participants: state.participants.map((x) => (x.key === p.key ? { ...x, salutation: ev.target.value } : x)) })}
                  className={`${INK} w-[4.5rem]`}
                >
                  <option value="">(chọn)</option>
                  <option value="Ông">Ông</option>
                  <option value="Bà">Bà</option>
                </select>
                <Ink
                  label={`Họ tên người ${j + 1}`}
                  placeholder="Họ tên"
                  value={p.fullName}
                  onChange={(v) => patch({ participants: state.participants.map((x) => (x.key === p.key ? { ...x, fullName: v } : x)) })}
                  width={16}
                />
                <span>-</span>
                <Ink
                  label={`Chức danh người ${j + 1}`}
                  placeholder="Chức danh, đơn vị"
                  value={p.position}
                  onChange={(v) => patch({ participants: state.participants.map((x) => (x.key === p.key ? { ...x, position: v } : x)) })}
                  width={18}
                />
                {j === state.participants.length - 1 && participantSuffix && <span>{participantSuffix.trim()}</span>}
                <button
                  type="button"
                  aria-label={`Xoá người ${j + 1}`}
                  className="rounded p-1 text-red-600 hover:bg-red-50"
                  onClick={() => patch({ participants: state.participants.filter((x) => x.key !== p.key) })}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
            <div className="mt-1.5 flex gap-2 font-sans">
              <AddButton onClick={() => patch({ participants: [...state.participants, { ...emptyParticipant(), ...currentUserAsParticipant(user) }] })}>Thêm tôi</AddButton>
              <AddButton onClick={() => patch({ participants: [...state.participants, emptyParticipant()] })}>Thêm người</AddButton>
            </div>
          </div>
        );
      case "device":
        if (e.index !== 0) return null;
        return (
          <div key={i} style={INDENT_STYLE[2]}>
            {state.devices.map((d, j) => (
              <div key={d.key} className={`${spacing} flex items-center gap-1`}>
                <span>- </span>
                <Ink
                  label={`Thiết bị kiểm tra ${j + 1}`}
                  placeholder="Tên thiết bị"
                  value={d.name}
                  onChange={(v) => patch({ devices: state.devices.map((x) => (x.key === d.key ? { ...x, name: v } : x)) })}
                />
                <button
                  type="button"
                  aria-label={`Xoá thiết bị ${j + 1}`}
                  className="rounded p-1 text-red-600 hover:bg-red-50"
                  onClick={() => patch({ devices: state.devices.filter((x) => x.key !== d.key) })}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
            <div className="mt-1.5 font-sans">
              <AddButton onClick={() => patch({ devices: [...state.devices, emptyDevice()] })}>Thêm thiết bị</AddButton>
            </div>
          </div>
        );
    }
  });

  return (
    <div className="space-y-3" data-testid="paper-editor">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2">
        <p className="text-sm text-foreground">
          <strong>Đang sửa trực tiếp trên giấy.</strong> Gõ vào các ô nền xanh. Câu chữ mẫu, ngày lập và khối ký không sửa ở đây.
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={handleCancel} disabled={updateMutation.isPending}>
            Huỷ
          </Button>
          <Button type="button" size="sm" onClick={handleSave} loading={updateMutation.isPending} disabled={!dirty}>
            Lưu bản giấy
          </Button>
        </div>
      </div>

      {(errors.length > 0 || apiError) && (
        <div role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {errors.map((m) => (
            <p key={m}>{m}</p>
          ))}
          {apiError && <p>{apiError.message}</p>}
        </div>
      )}

      <DocumentPaperPreview paper={paper}>{blocks}</DocumentPaperPreview>
    </div>
  );
}
