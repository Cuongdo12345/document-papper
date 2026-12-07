import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AppModal } from "@/components/shared/AppModal";
import { Button } from "@/components/ui/button";
import { useCreateDepartment } from "@/features/departments/hooks/useCreateDepartment";
import { useUpdateDepartment } from "@/features/departments/hooks/useUpdateDepartment";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { Department } from "@/types/department.types";
import {
  ALIAS_MAX_COUNT,
  ALIAS_MAX_LENGTH,
  formatAliasesText,
  parseAliasesText,
} from "@/features/departments/utils/departmentAliases";

/**
 * Khớp `CreateDepartmentDTO`/`UpdateDepartmentDTO` — `name`, `code`, `shortName` (FE-48, tên viết tắt in
 * trên giấy tờ), `aliases` (DEV-130 đợt 2, gõ dạng văn bản nhiều dòng rồi tách ra mảng khi gửi).
 */
const departmentSchema = z.object({
  name: z.string().trim().min(1, "Tên phòng ban không được để trống"),
  code: z.string().trim().min(1, "Mã phòng ban không được để trống"),
  shortName: z.string().trim().max(80, "Tối đa 80 ký tự"),
  // [DEV-135] Người đại diện khoa/phòng in trên biên bản. Để trống = biên bản của khoa không có dòng đại diện.
  representativeSalutation: z.string().trim().max(10, "Tối đa 10 ký tự"),
  representativeName: z.string().trim().max(80, "Tối đa 80 ký tự"),
  aliasesText: z
    .string()
    .refine((t) => parseAliasesText(t).length <= ALIAS_MAX_COUNT, `Tối đa ${ALIAS_MAX_COUNT} tên`)
    .refine(
      (t) => parseAliasesText(t).every((a) => a.length <= ALIAS_MAX_LENGTH),
      `Mỗi tên tối đa ${ALIAS_MAX_LENGTH} ký tự`,
    ),
});

type DepartmentFormValues = z.infer<typeof departmentSchema>;

interface DepartmentFormModalProps {
  open: boolean;
  onClose: () => void;
  /** Có giá trị -> chế độ Sửa; `undefined` -> chế độ Tạo mới. */
  department?: Department;
}

export function DepartmentFormModal({ open, onClose, department }: DepartmentFormModalProps) {
  const isEdit = !!department;
  const createMutation = useCreateDepartment();
  const updateMutation = useUpdateDepartment();
  const mutation = isEdit ? updateMutation : createMutation;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<DepartmentFormValues>({ resolver: zodResolver(departmentSchema) });

  // Reset form mỗi khi modal mở lại (tạo mới -> rỗng, sửa -> prefill đúng bản ghi đang mở).
  useEffect(() => {
    if (open) {
      reset({
        name: department?.name ?? "",
        code: department?.code ?? "",
        shortName: department?.shortName ?? "",
        representativeSalutation: department?.representativeSalutation ?? "",
        representativeName: department?.representativeName ?? "",
        aliasesText: formatAliasesText(department?.aliases),
      });
    }
  }, [open, department, reset]);

  const apiError = mutation.error ? parseApiError(mutation.error) : null;

  function onSubmit({ aliasesText, ...rest }: DepartmentFormValues) {
    // Gửi luôn cả danh sách (kể cả rỗng) — server thay toàn bộ, `[]` = xoá hết tên gọi khác.
    const values = { ...rest, aliases: parseAliasesText(aliasesText) };
    if (isEdit) {
      updateMutation.mutate(
        { id: department._id, body: values },
        {
          onSuccess: () => {
            toast.success("Đã cập nhật khoa/phòng");
            onClose();
          },
        },
      );
    } else {
      createMutation.mutate(values, {
        onSuccess: () => {
          toast.success("Đã tạo khoa/phòng mới");
          onClose();
        },
      });
    }
  }

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title={isEdit ? "Sửa khoa/phòng" : "Tạo khoa/phòng"}
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={mutation.isPending}>
            Huỷ
          </Button>
          <Button type="submit" form="department-form" size="sm" loading={mutation.isPending}>
            {isEdit ? "Lưu thay đổi" : "Tạo mới"}
          </Button>
        </>
      }
    >
      <form id="department-form" onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="dept-name" className="text-sm font-medium text-foreground">
            Tên phòng ban
          </label>
          <input
            id="dept-name"
            autoFocus
            aria-invalid={!!errors.name}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...register("name")}
          />
          {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="dept-code" className="text-sm font-medium text-foreground">
            Mã phòng ban
          </label>
          <input
            id="dept-code"
            aria-invalid={!!errors.code}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...register("code")}
          />
          {errors.code && <p className="text-xs text-destructive">{errors.code.message}</p>}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="dept-shortName" className="text-sm font-medium text-foreground">
            Tên viết tắt (in trên giấy tờ)
          </label>
          <input
            id="dept-shortName"
            placeholder="VD: Phòng TCKT, Khoa KBĐK-HSCC"
            aria-invalid={!!errors.shortName}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...register("shortName")}
          />
          <p className="text-xs text-muted-foreground">
            Đầu trang giấy in chữ hoa ("PHÒNG TCKT"), câu dẫn in nguyên văn. Để trống thì giấy in tên đầy đủ.
          </p>
          {errors.shortName && <p className="text-xs text-destructive">{errors.shortName.message}</p>}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="dept-representativeName" className="text-sm font-medium text-foreground">
            Người đại diện khoa/phòng (in trên biên bản)
          </label>
          <div className="flex gap-2">
            <select
              id="dept-representativeSalutation"
              aria-label="Danh xưng người đại diện"
              className="w-24 rounded-md border border-input bg-background px-2 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...register("representativeSalutation")}
            >
              <option value="">—</option>
              <option value="Ông">Ông</option>
              <option value="Bà">Bà</option>
            </select>
            <input
              id="dept-representativeName"
              placeholder="VD: Mai Nhã Uyên"
              aria-invalid={!!errors.representativeName}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...register("representativeName")}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Biên bản của khoa/phòng này tự có dòng "- Bà … - đại diện …" và điền sẵn "Họ và tên người sử dụng". Không áp dụng cho
            biên bản của Phòng KHTH-VTTBYT. Để trống thì không có dòng đại diện.
          </p>
          {errors.representativeName && <p className="text-xs text-destructive">{errors.representativeName.message}</p>}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="dept-aliases" className="text-sm font-medium text-foreground">
            Tên gọi khác trên bảng kê
          </label>
          <textarea
            id="dept-aliases"
            rows={4}
            placeholder={"VD:\nBNCT\nLão Học"}
            aria-invalid={!!errors.aliasesText}
            aria-describedby="dept-aliases-hint"
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...register("aliasesText")}
          />
          <p id="dept-aliases-hint" className="text-xs text-muted-foreground">
            Cách nhà cung cấp ghi tên khoa/phòng này trên bảng kê công nợ. Mỗi dòng một tên; không phân biệt
            hoa/thường. Một tên chỉ được thuộc một khoa.
          </p>
          {errors.aliasesText && <p className="text-xs text-destructive">{errors.aliasesText.message}</p>}
        </div>

        {apiError && (
          <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {apiError.message}
          </p>
        )}
      </form>
    </AppModal>
  );
}
