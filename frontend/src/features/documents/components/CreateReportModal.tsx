import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm, type Control, type FieldErrors, type UseFormRegister, type UseFormSetValue } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AppModal } from "@/components/shared/AppModal";
import { Button } from "@/components/ui/button";
import { CreateReportPaper } from "@/features/documents/components/CreateReportPaper";
import { DocumentMetaFields } from "@/features/documents/components/DocumentMetaFields";
import { useCreateDocument } from "@/features/documents/hooks/useCreateDocument";
import {
  REPORT_DEFAULT_TITLE,
  REPORT_SUBTYPE_FOR_PROPOSAL,
  formValuesToMeta,
  metaFieldsSchema,
  reportDefaultsFromProposal,
  type MetaFormValues,
} from "@/features/documents/utils/documentMeta";
import { parseApiError } from "@/utils/parseApiError";
import { toast } from "@/stores/toastStore";
import type { Document } from "@/types/document.types";

/** `.merge(metaFieldsSchema)` DÙNG CHUNG 1 schema `meta` với trang tạo/sửa — xem giải thích ở `documentMeta.ts`. */
const createReportSchema = z
  .object({
    title: z.string().trim().min(1, "Tiêu đề không được để trống"),
  })
  .merge(metaFieldsSchema);

type CreateReportFormValues = z.infer<typeof createReportSchema>;

interface CreateReportModalProps {
  open: boolean;
  onClose: () => void;
  /** Giấy đề xuất được lập biên bản (PROPOSE_REPAIR → biên bản kiểm tra hư hỏng, PROPOSE_INK → biên bản xác nhận tình trạng). */
  proposal: Document;
}

/**
 * [DEV-127/FE-50] Lập biên bản ngay trên web từ trang chi tiết giấy đề xuất. Tên thiết bị lấy từ giấy đề xuất; từ
 * DEV-134/FE-54 người kiểm tra mặc định (`DEFAULT_REPORT_INSPECTOR`) và địa điểm (khoa/phòng của giấy đề xuất) cũng
 * điền sẵn — người dùng chỉ điền kết quả, hướng khắc phục rồi lưu (sửa được mọi ô điền sẵn).
 * Gọi `POST /documents/proposal` với `category: "REPORT"` + `referenceTo`. Biên bản thuộc cùng khoa với giấy đề xuất
 * (backend bắt buộc); người khoa khác cần `DOCUMENT_CREATE_ALL_DEPARTMENTS`, thiếu quyền thì backend trả 403.
 * Biên bản tạo ra là bản nháp, chưa gửi workflow. `key={proposal._id}` ở nơi gọi để remount khi đổi tài liệu.
 * [DEV-139/FE-56] Mặc định gõ thẳng lên tờ biên bản ("Bản giấy", `CreateReportPaper`); form cũ giữ làm "Biểu mẫu".
 */
export function CreateReportModal({ open, onClose, proposal }: CreateReportModalProps) {
  const navigate = useNavigate();
  const createMutation = useCreateDocument();
  const [mode, setMode] = useState<"paper" | "form">("paper");

  const reportSubType = REPORT_SUBTYPE_FOR_PROPOSAL[proposal.subType];

  const form = useForm<CreateReportFormValues>({
    resolver: zodResolver(createReportSchema),
    defaultValues: {
      title: (reportSubType && REPORT_DEFAULT_TITLE[reportSubType]) || "",
      ...reportDefaultsFromProposal(proposal.meta, proposal.department),
    },
  });

  const { register, handleSubmit, control, setValue, formState } = form;
  const apiError = createMutation.error ? parseApiError(createMutation.error) : null;

  if (!reportSubType || !proposal.department) return null;

  function onSubmit(values: CreateReportFormValues) {
    createMutation.mutate(
      {
        category: "REPORT",
        subType: reportSubType!,
        title: values.title,
        department: proposal.department!._id,
        referenceTo: proposal._id,
        meta: formValuesToMeta(reportSubType!, values),
      },
      {
        onSuccess: (response) => {
          toast.success("Đã lập biên bản");
          onClose();
          navigate(`/app/documents/${response.data.data._id}`);
        },
      },
    );
  }

  return (
    <AppModal open={open} onClose={onClose} title="Lập biên bản" size={mode === "paper" ? "xl" : "lg"}>
      <div role="tablist" aria-label="Cách nhập" className="mb-3 flex w-fit gap-1 rounded-md border border-border bg-muted p-1">
        {(
          [
            ["paper", "Bản giấy"],
            ["form", "Biểu mẫu"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            onClick={() => setMode(value)}
            className={`rounded px-3 py-1 text-sm ${mode === value ? "bg-background font-medium text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "paper" ? (
        <>
          <p className="mb-3 text-sm text-muted-foreground">
            Lập biên bản cho giấy đề xuất <strong className="text-foreground">{proposal.documentCode}</strong> của {proposal.department?.name}. Gõ thẳng lên tờ biên bản:
            thiết bị, người kiểm tra và địa điểm đã điền sẵn (sửa được); điền kết quả kiểm tra và hướng khắc phục.
          </p>
          <CreateReportPaper
            proposal={proposal}
            reportSubType={reportSubType}
            onCancel={onClose}
            onCreated={(reportId) => {
              onClose();
              navigate(`/app/documents/${reportId}`);
            }}
          />
        </>
      ) : (
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Lập biên bản cho giấy đề xuất <strong className="text-foreground">{proposal.documentCode}</strong> của{" "}
          {proposal.department?.name}. Thiết bị, người kiểm tra và địa điểm đã điền sẵn (sửa được); điền thêm kết quả kiểm tra và hướng khắc phục.
          Biên bản được lưu dạng bản nháp.
        </p>

        <div className="space-y-1.5">
          <label htmlFor="create-report-title" className="text-sm font-medium text-foreground">
            Tiêu đề
          </label>
          <input
            id="create-report-title"
            aria-invalid={!!formState.errors.title}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            {...register("title")}
          />
          {formState.errors.title && <p className="text-xs text-destructive">{formState.errors.title.message}</p>}
        </div>

        <DocumentMetaFields
          register={register as unknown as UseFormRegister<MetaFormValues>}
          control={control as unknown as Control<MetaFormValues>}
          setValue={setValue as unknown as UseFormSetValue<MetaFormValues>}
          subType={reportSubType}
          errors={formState.errors as FieldErrors<MetaFormValues>}
        />

        {apiError && (
          <p role="alert" className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {apiError.message}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={createMutation.isPending}>
            Huỷ
          </Button>
          <Button type="submit" size="sm" loading={createMutation.isPending}>
            Lập biên bản
          </Button>
        </div>
      </form>
      )}
    </AppModal>
  );
}
