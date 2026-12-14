import { CHECKER_STYLE } from "@/features/signatures/components/checker";
import { useSignatureImage } from "@/features/signatures/hooks/useSignatures";
import { cn } from "@/lib/utils";

/** Ảnh chữ ký lấy qua API có xác thực (không có URL tĩnh). */
export function SignatureThumb({ id, alt, className }: { id: string; alt: string; className?: string }) {
  const { data: url, isLoading, isError } = useSignatureImage(id);

  return (
    <div className={cn("flex h-24 items-center justify-center overflow-hidden rounded-md border border-border bg-white", className)} style={CHECKER_STYLE}>
      {url ? (
        <img src={url} alt={alt} className="max-h-full max-w-full object-contain" />
      ) : (
        <span className="text-xs text-muted-foreground">{isError ? "Không tải được ảnh" : isLoading ? "Đang tải…" : ""}</span>
      )}
    </div>
  );
}
