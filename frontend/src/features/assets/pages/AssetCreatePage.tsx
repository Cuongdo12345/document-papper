import type { ReactNode } from "react";
import { Check, Circle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useForm, useWatch } from "react-hook-form";
import { FormDateInput } from "@/components/shared/FormDateInput";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/shared/LoadingState";
import { useCreateAsset } from "@/features/assets/hooks/useCreateAsset";
import { useAssetCategories } from "@/features/assets/hooks/useAssetCategories";
import { AssetCategoryOptions } from "@/features/assets/components/AssetCategoryOptions";
import { getCategoryAncestorNames } from "@/features/assets/utils/categoryTree";
import { useDepartments } from "@/features/departments/hooks/useDepartments";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import { useAssetModule } from "@/features/assets/hooks/useAssetModule";

const createAssetSchema = z.object({
  category: z.string().min(1, "Vui lòng chọn danh mục"),
  department: z.string().min(1, "Vui lòng chọn khoa/phòng"),
  name: z.string().trim().min(1, "Tên tài sản không được để trống"),
  serialNumber: z.string().trim().optional(),
  model: z.string().trim().optional(),
  manufacturer: z.string().trim().optional(),
  location: z.string().trim().optional(),
  purchaseDate: z.string().optional(),
  // `z.string()` thuần (KHÔNG `z.coerce.number()`) — tránh input/output type
  // lệch nhau trong `zodResolver` (cùng lý do `AssetEditModal.tsx`).
  purchasePrice: z
    .string()
    .optional()
    .refine((v) => !v || (!Number.isNaN(Number(v)) && Number(v) >= 0), "Giá mua phải là số không âm"),
  warrantyExpiredAt: z.string().optional(),
  supplier: z.string().trim().optional(),
});

type CreateAssetFormValues = z.infer<typeof createAssetSchema>;

/**
 * `${assetModule.routeBase}/create` — trang riêng (khớp `DocumentCreatePage`, nhiều field
 * hơn 1 `AppDrawer` phù hợp). Áp dụng CÙNG pattern khoá "Khoa/Phòng" như
 * DEV-033 (`DocumentCreatePage`): role `PHONG_VAT_TU_TTB` có `MEDICAL_ASSET_CREATE`
 * NHƯNG KHÔNG có `DEPARTMENT_VIEW` (`rolePermission.map.ts`) — khoá field về
 * đúng khoa của người tạo thay vì nới RBAC. Khác Document: đây là hạn chế
 * CHƯA lý tưởng cho role này (Phòng Vật tư-TTB thực tế trang bị tài sản cho
 * CÁC khoa khác, không chỉ khoa của chính họ) — ghi nhận ở FE-06.md Remaining
 * Issues thay vì tự ý mở rộng RBAC ngoài phạm vi 1 task UI.
 */
export function AssetCreatePage() {
  const assetModule = useAssetModule();
  const navigate = useNavigate();
  const createMutation = useCreateAsset();
  const { user, hasPermission } = usePermission();
  const canBrowseDepartments = hasPermission(PERMISSIONS.DEPARTMENT_VIEW);
  const canBrowseCategories = hasPermission(assetModule.permissions.categoryView);
  const departmentsQuery = useDepartments({ limit: 100 }, { enabled: canBrowseDepartments });
  // DEV-080: limit 300 — dựng cây cần ĐỦ mọi danh mục (thiếu cha thì con bị đẩy lên gốc).
  const categoriesQuery = useAssetCategories({ limit: 300 }, { enabled: canBrowseCategories });

  const form = useForm<CreateAssetFormValues>({
    resolver: zodResolver(createAssetSchema),
    defaultValues: {
      category: "",
      department: canBrowseDepartments ? "" : (user?.department?._id ?? ""),
      name: "",
      serialNumber: "",
      model: "",
      manufacturer: "",
      location: "",
      purchaseDate: "",
      purchasePrice: "",
      warrantyExpiredAt: "",
      supplier: "",
    },
  });

  const { register, handleSubmit, formState, control } = form;
  // DEV-082: chú thích nhóm của danh mục đang chọn (chỉ hiển thị).
  const selectedCategory = useWatch({ control, name: "category" });
  const categoryGroupPath = getCategoryAncestorNames(categoriesQuery.data?.data ?? [], selectedCategory);
  // FE-70: ô số không hiện dấu phân tách nghìn → gợi ý số tiền đã định dạng bên dưới ô.
  const purchasePriceValue = Number(useWatch({ control, name: "purchasePrice" }));
  const purchasePriceHint = purchasePriceValue > 0 ? `${purchasePriceValue.toLocaleString("vi-VN")} ₫` : undefined;
  // FE-70: dữ liệu cho khung tóm tắt bên phải (chỉ hiển thị, không ảnh hưởng gửi form).
  const watchedName = useWatch({ control, name: "name" });
  const watchedDepartment = useWatch({ control, name: "department" });
  const watchedLocation = useWatch({ control, name: "location" });
  const selectedCategoryName = categoriesQuery.data?.data.find((c) => c._id === selectedCategory)?.name;
  const selectedDepartmentName = canBrowseDepartments
    ? departmentsQuery.data?.data.find((d) => d._id === watchedDepartment)?.name
    : user?.department?.name;
  const submitDisabled = (!canBrowseDepartments && !user?.department) || !canBrowseCategories;
  const apiError = createMutation.error ? parseApiError(createMutation.error) : null;
  const isLoadingRefData = (canBrowseDepartments && departmentsQuery.isLoading) || (canBrowseCategories && categoriesQuery.isLoading);

  function onSubmit(values: CreateAssetFormValues) {
    createMutation.mutate(
      {
        category: values.category,
        department: values.department,
        name: values.name,
        serialNumber: values.serialNumber || undefined,
        model: values.model || undefined,
        manufacturer: values.manufacturer || undefined,
        location: values.location || undefined,
        purchaseDate: values.purchaseDate || undefined,
        purchasePrice: values.purchasePrice === "" ? undefined : Number(values.purchasePrice),
        warrantyExpiredAt: values.warrantyExpiredAt || undefined,
        supplier: values.supplier || undefined,
      },
      {
        onSuccess: (response) => {
          toast.success("Đã thêm tài sản mới");
          navigate(`${assetModule.routeBase}/${response.data.data._id}`);
        },
      },
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Thêm tài sản mới" description="Khai báo tài sản mới vào hệ thống quản lý." />

      {isLoadingRefData ? (
        <LoadingState label="Đang tải dữ liệu tham chiếu..." />
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          {/* FE-70: 2 cột từ màn `xl` — trái: 3 thẻ nhóm ô nhập; phải: khung tóm tắt dính khi cuộn (dưới `xl` xếp xuống cuối form). */}
          <div className="grid max-w-7xl gap-4 xl:grid-cols-[minmax(0,1fr)_20rem] xl:items-start">
            <div className="space-y-4">
              <FormSection title="Thông tin chung" gridClassName="sm:grid-cols-2">
                <Field id="asset-name" label="Tên tài sản" required error={formState.errors.name?.message} className="sm:col-span-2">
                  <input id="asset-name" autoFocus aria-required="true" aria-invalid={!!formState.errors.name} className={INPUT_CLASS} {...register("name")} />
                </Field>

                <Field
                  id="asset-category"
                  label="Danh mục"
                  required
                  error={formState.errors.category?.message}
                  hint={canBrowseCategories && categoryGroupPath.length > 0 ? `Nhóm: ${categoryGroupPath.join(" › ")}` : undefined}
                  hintId="asset-category-group"
                >
                  {canBrowseCategories ? (
                    <select
                      id="asset-category"
                      aria-required="true"
                      aria-invalid={!!formState.errors.category}
                      aria-describedby={categoryGroupPath.length ? "asset-category-group" : undefined}
                      className={INPUT_CLASS}
                      {...register("category")}
                    >
                      <option value="">-- Chọn danh mục --</option>
                      <AssetCategoryOptions categories={categoriesQuery.data?.data ?? []} mode="leaf" />
                    </select>
                  ) : (
                    <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                      Tài khoản của bạn không có quyền xem danh mục tài sản — liên hệ quản trị viên.
                    </p>
                  )}
                </Field>

                <Field id="asset-department" label="Khoa/Phòng" required error={formState.errors.department?.message}>
                  {canBrowseDepartments ? (
                    <select id="asset-department" aria-required="true" aria-invalid={!!formState.errors.department} className={INPUT_CLASS} {...register("department")}>
                      <option value="">-- Chọn khoa/phòng --</option>
                      {departmentsQuery.data?.data.map((d) => (
                        <option key={d._id} value={d._id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  ) : user?.department ? (
                    <>
                      <input type="hidden" {...register("department")} />
                      <div className="w-full rounded-md border border-input bg-muted px-3 py-2 text-sm text-muted-foreground">
                        {user.department.name} ({user.department.code})
                      </div>
                    </>
                  ) : (
                    <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                      Tài khoản của bạn chưa được gán khoa/phòng.
                    </p>
                  )}
                </Field>

                <Field id="asset-location" label="Vị trí">
                  <input id="asset-location" className={INPUT_CLASS} {...register("location")} />
                </Field>
              </FormSection>

              <FormSection title="Thiết bị" gridClassName="sm:grid-cols-2 2xl:grid-cols-3">
                <Field id="asset-serial" label="Số serial">
                  <input id="asset-serial" className={INPUT_CLASS} {...register("serialNumber")} />
                </Field>
                <Field id="asset-model" label="Model">
                  <input id="asset-model" className={INPUT_CLASS} {...register("model")} />
                </Field>
                <Field id="asset-manufacturer" label="Hãng sản xuất">
                  <input id="asset-manufacturer" className={INPUT_CLASS} {...register("manufacturer")} />
                </Field>
              </FormSection>

              <FormSection title="Mua sắm & bảo hành" gridClassName="sm:grid-cols-2">
                <Field id="asset-purchaseDate" label="Ngày mua">
                  <FormDateInput id="asset-purchaseDate" control={control} name="purchaseDate" />
                </Field>
                <Field id="asset-purchasePrice" label="Giá mua" error={formState.errors.purchasePrice?.message} hint={purchasePriceHint}>
                  <div className="relative">
                    <input
                      id="asset-purchasePrice"
                      type="number"
                      min={0}
                      aria-invalid={!!formState.errors.purchasePrice}
                      className={`${INPUT_CLASS} pr-8`}
                      {...register("purchasePrice")}
                    />
                    <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
                      ₫
                    </span>
                  </div>
                </Field>
                <Field id="asset-warranty" label="Hết bảo hành">
                  <FormDateInput id="asset-warranty" control={control} name="warrantyExpiredAt" />
                </Field>
                <Field id="asset-supplier" label="Nhà cung cấp">
                  <input id="asset-supplier" className={INPUT_CLASS} {...register("supplier")} />
                </Field>
              </FormSection>
          </div>

          <aside aria-label="Tóm tắt tài sản" className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card shadow-xs xl:sticky xl:top-0">
            <div className="space-y-2 p-4">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Xem trước</p>
              <p className={`break-words text-base font-semibold ${watchedName?.trim() ? "text-foreground" : "text-muted-foreground"}`}>
                {watchedName?.trim() || "Chưa đặt tên"}
              </p>
              <dl className="space-y-1.5 text-sm">
                <SummaryRow label="Danh mục" value={selectedCategoryName ? [...categoryGroupPath, selectedCategoryName].join(" › ") : undefined} />
                <SummaryRow label="Khoa/Phòng" value={selectedDepartmentName} />
                <SummaryRow label="Vị trí" value={watchedLocation?.trim() || undefined} />
                <SummaryRow label="Giá mua" value={purchasePriceHint} />
              </dl>
            </div>

            <div className="space-y-2 p-4">
              <p className="text-sm font-medium text-foreground">Thông tin bắt buộc</p>
              <ul className="space-y-1.5">
                <ChecklistItem done={!!watchedName?.trim()} label="Tên tài sản" />
                <ChecklistItem done={!!selectedCategory} label="Danh mục" />
                <ChecklistItem done={!!watchedDepartment} label="Khoa/Phòng" />
              </ul>
              <p className="text-xs text-muted-foreground">Các ô còn lại có thể bổ sung sau.</p>
            </div>

            <div className="space-y-3 p-4">
              {apiError && (
                <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {apiError.message}
                </p>
              )}
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="flex-1"
                  onClick={() => navigate(assetModule.routeBase)}
                  disabled={createMutation.isPending}
                >
                  Huỷ
                </Button>
                <Button type="submit" size="sm" className="flex-1" loading={createMutation.isPending} disabled={submitDisabled}>
                  Tạo mới
                </Button>
              </div>
            </div>
          </aside>
          </div>
        </form>
      )}
    </div>
  );
}

const INPUT_CLASS =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Thẻ nhóm ô nhập — cùng khung với `TableCard` (nền thẻ + viền + bóng nhẹ). */
function FormSection({ title, gridClassName, children }: { title: string; gridClassName: string; children: ReactNode }) {
  return (
    <section className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card shadow-xs">
      <h2 className="px-4 py-3 text-base font-semibold text-foreground">{title}</h2>
      <div className={`grid grid-cols-1 gap-4 p-4 ${gridClassName}`}>{children}</div>
    </section>
  );
}

interface FieldProps {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  hintId?: string;
  className?: string;
  children: ReactNode;
}

/** Nhãn + ô nhập + gợi ý/lỗi. Dấu `*` chỉ để nhìn (`aria-hidden`), tên truy cập của ô vẫn là nhãn gốc. */
function Field({ id, label, required, error, hint, hintId, className, children }: FieldProps) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-destructive">
            *
          </span>
        )}
      </label>
      {children}
      {hint && (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Một dòng "nhãn: giá trị" của khung tóm tắt; chưa có giá trị thì hiện dấu gạch. */
function SummaryRow({ label, value }: { label: string; value?: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className={`min-w-0 break-words text-right ${value ? "text-foreground" : "text-muted-foreground"}`}>{value || "—"}</dd>
    </div>
  );
}

/** Dòng kiểm tra ô bắt buộc: đã điền thì hiện dấu tích. */
function ChecklistItem({ done, label }: { done: boolean; label: string }) {
  return (
    <li className={`flex items-center gap-2 text-sm ${done ? "text-foreground" : "text-muted-foreground"}`}>
      {done ? <Check aria-hidden="true" className="size-4 text-success" /> : <Circle aria-hidden="true" className="size-4" />}
      <span>{label}</span>
      <span className="sr-only">{done ? "(đã điền)" : "(chưa điền)"}</span>
    </li>
  );
}
