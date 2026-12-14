import type { ComponentType, ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, History, TrendingUp } from "lucide-react";
import { DashboardPanel } from "@/features/dashboard/components/DashboardPanel";
import { KpiCard } from "@/features/dashboard/components/KpiCard";
import { MonthlyTrendBars } from "@/features/dashboard/components/MonthlyTrendBars";
import { RecentDocumentsList } from "@/features/dashboard/components/RecentDocumentsList";
import type { Document } from "@/types/document.types";
import { buildMonthlyTrend } from "@/features/dashboard/utils/monthlyTrend";
import type { MonthCount } from "@/types/dashboard.types";

interface KpiCardInput {
  label: string;
  value: ReactNode;
  icon?: ComponentType<{ className?: string }>;
  tone?: "primary" | "chart" | "success" | "warning" | "destructive" | "info" | "default";
  /**
   * [MỚI FE-18, UI_DESIGN_SYSTEM.md Mục 4] Nhóm dữ liệu THẬT — 2 card liền
   * kề cùng `group` không có divider giữa; đổi `group` mới chèn 1 border
   * phân nhóm (VD tách "Đề xuất"/"Báo cáo" — con số THUỘC VỀ Document — khỏi
   * "Khoa/Phòng"/"Người dùng" — con số THUỘC VỀ tổ chức). CHỈ áp dụng cho
   * card từ vị trí thứ 2 trở đi — card ĐẦU TIÊN (`kpiCards[0]`) LUÔN là KPI
   * chính (`size="display"`), field này bị bỏ qua với card đó.
   */
  group?: string;
  /** [FE-37] Đường dẫn danh sách tương ứng (caller tự bỏ trống nếu user không có quyền mở trang đích). */
  to?: string;
  /** [FE-58 GĐ3] Thẻ này vẽ xu hướng theo tháng của: đề xuất, báo cáo, hoặc cả hai (tổng). Bỏ trống = không vẽ. */
  trendOf?: "proposals" | "reports" | "total";
}

interface DashboardSummaryLayoutProps {
  kpiCards: KpiCardInput[];
  proposalsByMonth: MonthCount[];
  reportsByMonth: MonthCount[];
  recentDocuments: Document[];
  /** Widget phụ chèn giữa trend chart và recent documents — VD "Tài liệu theo khoa/phòng" (chỉ Admin Summary có). */
  extra?: ReactNode;
  /** [FE-58] Link "Xem tất cả" ở khối Tài liệu mới nhất — caller bỏ trống nếu user không có quyền mở trang Tài liệu. */
  viewAllLink?: string;
  /** [FE-67] Số liệu của đúng 1 khoa/phòng → bảng Tài liệu mới nhất bỏ cột Khoa/Phòng. */
  hideDepartmentColumn?: boolean;
}

const MONTH_LABELS = Array.from({ length: 12 }, (_, i) => `Th${i + 1}`);

/** Merge `MonthCount[]` (sparse, chỉ tháng có dữ liệu) thành mảng đủ 12 tháng, tháng thiếu = 0 — cần cho trend chart không bị lệch trục. */
function fillMonths(data: MonthCount[]) {
  const byMonth = new Map(data.map((d) => [d._id, d.count]));
  return Array.from({ length: 12 }, (_, i) => ({ label: MONTH_LABELS[i], value: byMonth.get(i + 1) ?? 0 }));
}

/**
 * FE-09 — layout dùng chung cho Admin Summary + Department Summary (2 API
 * khác nhau nhưng CÙNG shape `{totalDocuments,totalProposals,totalReports,
 * proposalsByMonth,reportsByMonth,recentDocuments}` — chỉ khác `totalUsers`/
 * `totalDepartments` xử lý ở KPI cards do caller tự truyền vào).
 */
export function DashboardSummaryLayout({ kpiCards, proposalsByMonth, reportsByMonth, recentDocuments, extra, viewAllLink, hideDepartmentColumn }: DashboardSummaryLayoutProps) {
  const [primary, ...secondary] = kpiCards;
  // Tháng hiện tại theo giờ máy người dùng (ở VN trùng APP_TIMEZONE của backend dùng để gom tháng).
  const currentMonth = new Date().getMonth() + 1;
  // Gom thẻ phụ liên tiếp cùng `group` (thẻ không khai báo group coi như 1 nhóm riêng theo thứ tự).
  const secondaryGroups = secondary.reduce<KpiCardInput[][]>((groups, card) => {
    const last = groups[groups.length - 1];
    if (last && last[0].group !== undefined && last[0].group === card.group) last.push(card);
    else groups.push([card]);
    return groups;
  }, []);
  const trendSources = { proposals: [proposalsByMonth], reports: [reportsByMonth], total: [proposalsByMonth, reportsByMonth] };
  let revealCounter = 0; // so le thời điểm hiện dần theo thứ tự thẻ (thẻ chính = 0)
  const trendFor = (of: KpiCardInput["trendOf"]) => (of ? buildMonthlyTrend(trendSources[of], currentMonth) : undefined);

  return (
    <div className="space-y-4">
      {/*
        FE-18 (UI_DESIGN_SYSTEM.md Mục 4, thí điểm CHỈ Dashboard): 1 KPI chính đứng riêng, to hơn rõ rệt (`size="display"`);
        KPI phụ xếp theo nhóm dữ liệu THẬT (`group`).
        [FE-58] Mỗi KPI là một thẻ riêng (thay cho khối xám gộp): thẻ chính nền teal; nhóm có đường xu hướng (Đề xuất/Báo cáo)
        mỗi thẻ 1 ô; nhóm chỉ có số (Khoa/Phòng, Người dùng) xếp DỌC trong 1 cột hẹp để cùng chiều cao với các thẻ bên cạnh.
        Màn nhỏ: thẻ chính chiếm cả hàng, còn lại 2 cột rồi 1 cột.
      */}
      <div className="grid gap-4 sm:grid-cols-2 lg:flex">
        {primary && (
          <KpiCard
            label={primary.label}
            value={primary.value}
            icon={primary.icon}
            tone={primary.tone}
            size="display"
            to={primary.to}
            countUp
            trend={trendFor(primary.trendOf)}
            revealIndex={0}
            className="sm:col-span-2 lg:min-w-0 lg:flex-[1.25]"
          />
        )}

        {secondaryGroups.map((cards, gi) => {
          const hasTrend = cards.some((c) => c.trendOf); // theo KHAI BÁO (không theo có dữ liệu hay chưa) để bố cục không đổi hình khi năm mới chưa có gì
          const renderCard = (card: KpiCardInput, className?: string) => (
            <KpiCard
              key={card.label}
              label={card.label}
              value={card.value}
              icon={card.icon}
              tone={card.tone}
              to={card.to}
              countUp
              trend={trendFor(card.trendOf)}
              revealIndex={++revealCounter}
              className={className}
            />
          );
          if (hasTrend) return cards.map((card) => renderCard(card, "lg:min-w-0 lg:flex-1"));
          return (
            <div key={cards[0].group ?? gi} className="grid gap-4 sm:col-span-2 sm:grid-cols-2 lg:flex lg:min-w-0 lg:flex-[0.8] lg:flex-col">
              {cards.map((card) => renderCard(card, "lg:flex-1"))}
            </div>
          );
        })}
      </div>

      <DashboardPanel
        icon={TrendingUp}
        revealIndex={kpiCards.length}
        title="Xu hướng Đề xuất / Báo cáo theo tháng (năm nay)"
        description="Số tài liệu tạo mới mỗi tháng. Rê chuột hoặc chạm vào cột để xem số liệu."
      >
        <MonthlyTrendBars
          label="Số đề xuất và báo cáo theo tháng, năm nay"
          emptyMessage="Năm nay chưa có đề xuất hay báo cáo nào."
          categories={MONTH_LABELS}
          highlightIndex={currentMonth - 1}
          series={[
            { label: "Đề xuất", color: "primary", data: fillMonths(proposalsByMonth) },
            { label: "Báo cáo", color: "chart-2", data: fillMonths(reportsByMonth) },
          ]}
        />
      </DashboardPanel>

      {extra}

      <DashboardPanel
        icon={History}
        title="Tài liệu mới nhất"
        description="5 tài liệu tạo gần đây nhất."
        action={
          viewAllLink && (
            <Link to={viewAllLink} className="group/all flex items-center gap-1 text-xs font-medium text-primary link-hover">
              Xem tất cả <ArrowRight className="size-3.5 transition-transform motion-safe:group-hover/all:translate-x-px" aria-hidden="true" />
            </Link>
          )
        }
      >
        <RecentDocumentsList documents={recentDocuments} hideDepartment={hideDepartmentColumn} />
      </DashboardPanel>
    </div>
  );
}
