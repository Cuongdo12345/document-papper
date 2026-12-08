import { useState } from "react";
import { LoadingState } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import { EmptyState } from "@/components/shared/EmptyState";
import { RankedBarList } from "@/features/dashboard/components/RankedBarList";
import { Pagination } from "@/components/shared/Pagination";
import { useProposalConversion } from "@/features/dashboard/hooks/useProposalConversion";
import { parseApiError } from "@/utils/parseApiError";

/** FE-09 — `GET /dashboard/kpi/proposal-conversion`: "Đề xuất nào đã có Báo cáo (`referenceTo`) đi kèm?" theo khoa/phòng. */
export function ProposalConversionWidget() {
  const [page, setPage] = useState(1);
  const query = useProposalConversion({ page, limit: 10, sortBy: "conversionRate", sortOrder: "desc" });
  const items = query.data?.items ?? [];

  return (
    <div className="space-y-3">
      {query.isLoading ? (
        <LoadingState variant="skeleton-table" />
      ) : query.isError ? (
        <ErrorState message={query.error ? parseApiError(query.error).message : undefined} onRetry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState title="Chưa có đề xuất nào" />
      ) : (
        <RankedBarList
          label="Tỷ lệ chuyển đổi đề xuất sang báo cáo theo khoa/phòng"
          max={100}
          items={items.map((row) => ({
            id: row.departmentId,
            label: row.departmentName,
            value: row.conversionRate,
            valueText: `${row.conversionRate}%`,
            sub: `${row.converted}/${row.totalProposals} đề xuất đã có báo cáo`,
          }))}
        />
      )}
      {query.data?.pagination && query.data.pagination.totalPages > 1 && (
        <Pagination
          page={query.data.pagination.page}
          limit={query.data.pagination.limit}
          total={query.data.pagination.total}
          totalPages={query.data.pagination.totalPages}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
