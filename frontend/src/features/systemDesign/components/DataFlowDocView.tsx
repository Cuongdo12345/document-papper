import { LoadingState } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import { parseApiError } from "@/utils/parseApiError";
import { ProjectDocMarkdown, type CodeBlockRenderer } from "@/features/projectDocs/components/ProjectDocMarkdown";
import { MermaidDiagram } from "@/features/systemDesign/components/MermaidDiagram";
import { useDataFlowDoc } from "@/features/systemDesign/hooks/useDataFlowDoc";

/** Khối ```mermaid → sơ đồ; khối code khác giữ hiển thị mặc định. Khai báo ngoài component để giữ identity ổn định. */
const renderMermaidBlock: CodeBlockRenderer = (language, code) =>
  language === "mermaid" ? <MermaidDiagram code={code} /> : null;

interface DataFlowDocViewProps {
  /** Chỉ tải tài liệu khi tab đang mở. */
  active: boolean;
}

/**
 * DEV-124 — tab "Luồng dữ liệu" của trang System Design: hiển thị
 * `docs/DATA_FLOW_DIAGRAMS.md` (đọc qua `GET /api/system-design/data-flows`),
 * khối ```mermaid được vẽ thành sơ đồ. Không có bản sao nội dung nào ở FE:
 * sửa file markdown là tab này đúng theo.
 */
export function DataFlowDocView({ active }: DataFlowDocViewProps) {
  const query = useDataFlowDoc(active);

  return (
    <div className="h-full overflow-y-auto rounded-lg border border-border bg-card p-6">
      {query.isLoading && <LoadingState variant="spinner" label="Đang tải tài liệu luồng dữ liệu..." />}
      {query.isError && <ErrorState message={parseApiError(query.error).message} onRetry={() => query.refetch()} />}
      {query.data && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>
              Nguồn: <code className="font-mono">{query.data.path}</code> (sửa file là trang này tự cập nhật)
            </span>
            <span>Sửa lần cuối: {new Date(query.data.updatedAt).toLocaleString("vi-VN")}</span>
            <a
              href={query.data.url}
              target="_blank"
              rel="noreferrer"
              className="underline-offset-2 hover:text-primary hover:underline"
            >
              Xem trên GitHub
            </a>
          </div>
          <ProjectDocMarkdown content={query.data.content} renderCodeBlock={renderMermaidBlock} />
        </>
      )}
    </div>
  );
}
