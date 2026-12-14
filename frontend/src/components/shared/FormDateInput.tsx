import { useController, type Control, type FieldValues, type Path } from "react-hook-form";
import { DateInput, type DateInputProps } from "@/components/shared/DateInput";

type FormDateInputProps<T extends FieldValues> = Omit<DateInputProps, "value" | "onChange" | "onBlur"> & {
  control: Control<T>;
  name: Path<T>;
};

/**
 * `DateInput` (hiển thị `dd/mm/yyyy`) nối với `react-hook-form` — thay cho
 * `<input type="date" {...register("x")} />`. Giá trị trong form vẫn là chuỗi ISO `yyyy-mm-dd` (hoặc `""`),
 * nên schema zod và payload gửi API không đổi. (FE-71)
 */
export function FormDateInput<T extends FieldValues>({ control, name, ...rest }: FormDateInputProps<T>) {
  const { field } = useController({ control, name });
  return <DateInput {...rest} value={typeof field.value === "string" ? field.value : ""} onChange={field.onChange} onBlur={field.onBlur} />;
}
