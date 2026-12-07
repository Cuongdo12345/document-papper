import { useFieldArray, type Control, type FieldErrors, type UseFormRegister, type UseFormSetValue } from "react-hook-form";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePermission } from "@/hooks/usePermission";
import {
  EMPTY_ITEM,
  PROPOSAL_FOURTH_COLUMN_LABEL,
  REMEDY_SUGGESTIONS,
  currentUserAsParticipant,
  getMetaShape,
  type MetaFormValues,
} from "@/features/documents/utils/documentMeta";
import type { DocumentSubType } from "@/types/document.types";

interface DocumentMetaFieldsProps {
  /**
   * Cast 1 LẦN duy nhất ở nơi gọi (`form.register as unknown as
   * UseFormRegister<MetaFormValues>`) — form cha (`DocumentCreatePage`/
   * `DocumentEditModal`) có type LÀ `{...field riêng} & MetaFormValues`
   * (`.merge(metaFieldsSchema)`, xem `documentMeta.ts`), nên các path
   * "items"/"participants"/... luôn tồn tại thật trong form cha; cast ở ranh giới
   * này để tránh generic `Path<T>`/`ArrayPath<T>` không suy luận được với
   * `useFieldArray` khi T chỉ bị ràng buộc lỏng (lỗi build thật đã gặp).
   */
  register: UseFormRegister<MetaFormValues>;
  control: Control<MetaFormValues>;
  /** Cùng cách cast với `register`. Có thì mới hiện nút gợi ý điền nhanh "hướng khắc phục". */
  setValue?: UseFormSetValue<MetaFormValues>;
  subType: DocumentSubType;
  errors?: FieldErrors<MetaFormValues>;
}

const INPUT =
  "w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const LABEL = "text-sm font-medium text-foreground";
const HINT = "text-xs text-muted-foreground";

/**
 * Form nhập `meta` — DÙNG CHUNG cho Create (`DocumentCreatePage`) và Edit
 * (`DocumentEditModal`). Bố cục theo mẫu giấy thật (DEV-125/FE-48): khuôn A
 * giấy đề xuất, khuôn B biên bản — xem `documentMeta.ts`.
 */
export function DocumentMetaFields({ register, control, setValue, subType, errors }: DocumentMetaFieldsProps) {
  const shape = getMetaShape(subType);
  const { user } = usePermission();
  const items = useFieldArray({ control, name: "items" });
  const participants = useFieldArray({ control, name: "participants" });
  const devices = useFieldArray({ control, name: "inspectedDevices" });

  if (shape === "proposal") {
    const fourthColumn = PROPOSAL_FOURTH_COLUMN_LABEL[subType] ?? "Ghi chú";
    return (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="meta-reportingUnit" className={LABEL}>
            Đơn vị báo (in trong câu dẫn)
          </label>
          <input
            id="meta-reportingUnit"
            placeholder="Để trống: dùng tên viết tắt của khoa/phòng"
            className={INPUT}
            {...register("reportingUnit")}
          />
          <p className={HINT}>VD "Bộ phận công nghệ thông tin" → "Bộ phận công nghệ thông tin báo phòng KHTH-VTTBYT xem xét…"</p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className={LABEL}>Thiết bị</span>
            <Button type="button" variant="secondary" size="sm" onClick={() => items.append({ ...EMPTY_ITEM })}>
              <Plus /> Thêm dòng
            </Button>
          </div>

          <div className="hidden grid-cols-12 gap-2 px-2 text-xs font-medium text-muted-foreground sm:grid">
            <span className="col-span-4">Tên thiết bị</span>
            <span className="col-span-2">Số lượng</span>
            <span className="col-span-3">{fourthColumn}</span>
            <span className="col-span-2">Đơn giá dự kiến (không in)</span>
          </div>

          {items.fields.map((field, index) => {
            const rowErrors = errors?.items?.[index];
            return (
              <div key={field.id} className="grid grid-cols-12 gap-2 rounded-md border border-border p-2">
                <div className="col-span-12 sm:col-span-4">
                  <input
                    placeholder="Tên thiết bị"
                    aria-label={`Tên thiết bị dòng ${index + 1}`}
                    aria-invalid={!!rowErrors?.name}
                    className={INPUT}
                    {...register(`items.${index}.name`)}
                  />
                  {rowErrors?.name && <p className="text-xs text-destructive">{rowErrors.name.message}</p>}
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <input
                    type="number"
                    min={1}
                    placeholder="SL"
                    aria-label={`Số lượng dòng ${index + 1}`}
                    className={INPUT}
                    {...register(`items.${index}.quantity`, { valueAsNumber: true })}
                  />
                  {rowErrors?.quantity && <p className="text-xs text-destructive">{rowErrors.quantity.message}</p>}
                </div>
                <div className="col-span-8 sm:col-span-3">
                  <input
                    placeholder={fourthColumn}
                    aria-label={`${fourthColumn} dòng ${index + 1}`}
                    className={INPUT}
                    {...register(`items.${index}.note`)}
                  />
                </div>
                <div className="col-span-10 sm:col-span-2">
                  <input
                    type="number"
                    min={0}
                    placeholder="Đơn giá"
                    aria-label={`Đơn giá dự kiến dòng ${index + 1}`}
                    className={INPUT}
                    {...register(`items.${index}.unitPrice`, { valueAsNumber: true })}
                  />
                </div>
                <div className="col-span-2 flex items-center justify-end sm:col-span-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="Xoá dòng"
                    onClick={() => items.remove(index)}
                    disabled={items.fields.length <= 1}
                  >
                    <Trash2 className="text-destructive" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  if (shape === "report") {
    return (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="meta-location" className={LABEL}>
            Địa điểm lập biên bản
          </label>
          <input id="meta-location" placeholder="VD: phòng TCKT, khoa VLTL-PHCN" className={INPUT} {...register("location")} />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className={LABEL}>Thành phần tham gia</span>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => participants.append(currentUserAsParticipant(user))}>
                <Plus /> Thêm tôi
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => participants.append({ salutation: "", fullName: "", position: "" })}>
                <Plus /> Thêm người
              </Button>
            </div>
          </div>
          {participants.fields.length === 0 && <p className={HINT}>Chưa có ai: bản in sẽ để dòng chấm để điền tay.</p>}
          {participants.fields.map((field, index) => (
            <div key={field.id} className="grid grid-cols-12 gap-2 rounded-md border border-border p-2">
              <div className="col-span-4 sm:col-span-2">
                <select aria-label={`Danh xưng người ${index + 1}`} className={INPUT} {...register(`participants.${index}.salutation`)}>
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
                  {...register(`participants.${index}.fullName`)}
                />
              </div>
              <div className="col-span-10 sm:col-span-5">
                <input
                  placeholder="Chức danh, đơn vị (VD: nhân viên phòng KHTH - VTTBYT)"
                  aria-label={`Chức danh người ${index + 1}`}
                  className={INPUT}
                  {...register(`participants.${index}.position`)}
                />
              </div>
              <div className="col-span-2 flex items-center justify-end sm:col-span-1">
                <Button type="button" variant="ghost" size="sm" aria-label="Xoá người" onClick={() => participants.remove(index)}>
                  <Trash2 className="text-destructive" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className={LABEL}>Tên thiết bị kiểm tra</span>
            <Button type="button" variant="secondary" size="sm" onClick={() => devices.append({ name: "" })}>
              <Plus /> Thêm thiết bị
            </Button>
          </div>
          {devices.fields.length === 0 && (
            <p className={HINT}>Để trống: bản in lấy tên thiết bị từ giấy đề xuất mà biên bản tham chiếu.</p>
          )}
          {devices.fields.map((field, index) => (
            <div key={field.id} className="flex gap-2">
              <input
                placeholder="Tên thiết bị"
                aria-label={`Thiết bị kiểm tra ${index + 1}`}
                className={INPUT}
                {...register(`inspectedDevices.${index}.name`)}
              />
              <Button type="button" variant="ghost" size="sm" aria-label="Xoá thiết bị" onClick={() => devices.remove(index)}>
                <Trash2 className="text-destructive" />
              </Button>
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="meta-deviceUser" className={LABEL}>
            Họ và tên người sử dụng
          </label>
          <input id="meta-deviceUser" className={INPUT} {...register("deviceUser")} />
          <p className={HINT}>Chỉ in ở biên bản của khoa/phòng (không in ở biên bản của Phòng KHTH-VTTBYT).</p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="meta-inspectionResult" className={LABEL}>
            Kết quả kiểm tra
          </label>
          <textarea id="meta-inspectionResult" rows={2} className={INPUT} {...register("inspectionResult")} />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="meta-remedy" className={LABEL}>
            Hướng khắc phục
          </label>
          <textarea
            id="meta-remedy"
            rows={2}
            placeholder="VD: Đề xuất liên hệ với công ty để sửa chữa thay thế thiết bị"
            className={INPUT}
            {...register("remedy")}
          />
          {setValue && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={HINT}>Gợi ý:</span>
              {REMEDY_SUGGESTIONS.map((phrase) => (
                <Button
                  key={phrase}
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setValue("remedy", phrase, { shouldDirty: true })}
                >
                  {phrase}
                </Button>
              ))}
            </div>
          )}
        </div>

        <details className="rounded-md border border-border p-3" open={items.fields.length > 0}>
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            Linh kiện, vật tư thay thế và chi phí (không in lên biên bản)
          </summary>
          <div className="mt-3 space-y-2">
            <p className={HINT}>Dùng cho thống kê chi phí ở Dashboard và file Excel.</p>
            {items.fields.map((field, index) => {
              const rowErrors = errors?.items?.[index];
              return (
                <div key={field.id} className="grid grid-cols-12 gap-2 rounded-md border border-border p-2">
                  <div className="col-span-12 sm:col-span-5">
                    <input
                      placeholder="Linh kiện / hạng mục"
                      aria-label={`Linh kiện dòng ${index + 1}`}
                      aria-invalid={!!rowErrors?.name}
                      className={INPUT}
                      {...register(`items.${index}.name`)}
                    />
                    {rowErrors?.name && <p className="text-xs text-destructive">{rowErrors.name.message}</p>}
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="number"
                      min={1}
                      placeholder="SL"
                      aria-label={`Số lượng linh kiện dòng ${index + 1}`}
                      className={INPUT}
                      {...register(`items.${index}.quantity`, { valueAsNumber: true })}
                    />
                  </div>
                  <div className="col-span-6 sm:col-span-4">
                    <input
                      type="number"
                      min={0}
                      placeholder="Đơn giá"
                      aria-label={`Đơn giá linh kiện dòng ${index + 1}`}
                      className={INPUT}
                      {...register(`items.${index}.unitPrice`, { valueAsNumber: true })}
                    />
                  </div>
                  <div className="col-span-2 flex items-center justify-end sm:col-span-1">
                    <Button type="button" variant="ghost" size="sm" aria-label="Xoá dòng" onClick={() => items.remove(index)}>
                      <Trash2 className="text-destructive" />
                    </Button>
                  </div>
                </div>
              );
            })}
            <Button type="button" variant="secondary" size="sm" onClick={() => items.append({ ...EMPTY_ITEM })}>
              <Plus /> Thêm linh kiện
            </Button>
          </div>
        </details>
      </div>
    );
  }

  // "raw" — MANUAL, fallback JSON thô.
  return (
    <div className="space-y-1.5">
      <label htmlFor="meta-raw" className={LABEL}>
        Dữ liệu bổ sung (JSON)
      </label>
      <textarea
        id="meta-raw"
        rows={6}
        className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
        {...register("rawMetaJson")}
      />
      <p className={HINT}>Loại tài liệu này không có mẫu giấy — nhập trực tiếp JSON.</p>
    </div>
  );
}
