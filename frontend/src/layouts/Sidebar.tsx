import { useState } from "react";
import { Link, NavLink } from "react-router-dom";
import { ChevronsLeft, ChevronsRight, ChevronDown, Building2, Search } from "lucide-react";
import { useUIStore } from "@/stores/uiStore";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";
import { Avatar } from "@/components/shared/Avatar";
import { usePendingApprovalCount } from "@/features/documents/hooks/usePendingApprovalCount";
import { NAV_ITEMS, type NavItem } from "@/config/navigation";
import { cn } from "@/lib/utils";

type NavBlock = { type: "single"; item: NavItem } | { type: "group"; group: string; items: NavItem[] };

/**
 * FE-32 — map tường minh (KHÔNG ghép chuỗi `text-module-${...}`) vì Tailwind
 * v4 quét class name TĨNH trong source, không chạy runtime — class ghép động
 * sẽ không được sinh ra trong CSS output (cùng lý do `StatusBadge`/
 * `ASSET_STATUS_MAP` dùng bảng tra cứu literal, không nội suy chuỗi).
 */
const MODULE_COLOR_CLASS: Record<NonNullable<NavItem["moduleColor"]>, string> = {
  overview: "text-module-overview",
  documents: "text-module-documents",
  assets: "text-module-assets",
  vendors: "text-module-vendors",
  admin: "text-module-admin",
};

/**
 * FE-21 — gom `visibleItems` (ĐÃ lọc permission, thứ tự KHÔNG đổi) thành khối
 * đơn lẻ/nhóm liền kề, phục vụ accordion thu gọn/mở riêng từng nhóm. Không
 * sắp xếp lại — `NAV_ITEMS` vốn đã liền kề theo domain (xem `navigation.ts`).
 */
/**
 * `id`/`aria-controls` KHÔNG được chứa khoảng trắng (IDREF token) — tên nhóm
 * tiếng Việt có dấu + khoảng trắng ("Tài sản & Vật tư") phải slugify trước.
 * axe-core `aria-valid-attr-value` bắt lỗi này (phát hiện qua FE-17 a11y scan).
 */
function slugifyGroupId(group: string): string {
  const ascii = group
    .replace(/đ/gi, "d")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-+|-+$)/g, "");
  return `sidebar-group-${ascii}`;
}

function buildNavBlocks(items: NavItem[]): NavBlock[] {
  const blocks: NavBlock[] = [];
  for (const item of items) {
    if (!item.group) {
      blocks.push({ type: "single", item });
      continue;
    }
    const last = blocks[blocks.length - 1];
    if (last?.type === "group" && last.group === item.group) {
      last.items.push(item);
    } else {
      blocks.push({ type: "group", group: item.group, items: [item] });
    }
  }
  return blocks;
}

interface SidebarProps {
  /** Render dạng drawer mobile (không có nút collapse riêng, đóng bằng overlay) — Mục 22/23 FE-01. */
  variant?: "desktop" | "mobile";
  onNavigate?: () => void;
}

/**
 * App Shell — Sidebar (Mục 14/19 FE-01). Navigation lọc theo
 * `hasPermission()` (DEV-026 effective permission), KHÔNG hard-code menu
 * theo role. Hỗ trợ expanded/collapsed (desktop, persist qua `uiStore`) và
 * mobile drawer (Mục 22/23).
 */
export function Sidebar({ variant = "desktop", onNavigate }: SidebarProps) {
  const collapsed = useUIStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const { hasPermission, isLoading, user } = usePermission();
  const setQuickSearchOpen = useUIStore((s) => s.setQuickSearchOpen);
  // FE-21 — thu gọn/mở riêng từng NHÓM (accordion), mặc định RỖNG = mọi nhóm
  // đang mở. State cục bộ (không persist qua uiStore) — chỉ là tiện ích thị
  // giác, không phải trạng thái cần nhớ giữa các phiên (tránh over-engineer).
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  function toggleGroup(group: string) {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }

  const isCollapsed = variant === "desktop" && collapsed;
  // Trong lúc user CHƯA load xong (session restore), tạm ẩn toàn bộ nav có
  // permission (tránh flash menu sai) — chỉ mục KHÔNG cần permission vẫn hiện.
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (!item.permission) return true;
    if (isLoading) return false;
    return hasPermission(item.permission);
  });
  const navBlocks = buildNavBlocks(visibleItems);
  // [FE-58] Số tài liệu chờ duyệt — chỉ gọi API khi user thấy mục "Duyệt tài liệu" (cùng điều kiện WORKFLOW_VIEW).
  const pendingCount = usePendingApprovalCount(!isLoading && hasPermission(PERMISSIONS.WORKFLOW_VIEW)).data ?? 0;

  function renderNavItem(item: NavItem) {
    const Icon = item.icon;
    const badgeCount = item.badge === "pendingApprovals" ? pendingCount : 0;
    // FE-32 — icon giữ MÀU RIÊNG theo module bất kể active/hover (đè lên
    // `currentColor` kế thừa từ NavLink cha), text label GIỮ NGUYÊN màu
    // trung tính (dataviz skill: "text wears text tokens, never the series
    // color") — chỉ icon mang identity màu, không đổi cách đọc label.
    const iconColorClass = item.moduleColor ? MODULE_COLOR_CLASS[item.moduleColor] : undefined;
    return (
      <NavLink
        key={item.path}
        to={item.path}
        end={item.path === "/app"}
        onClick={onNavigate}
        className={({ isActive }) =>
          cn(
            "group/nav relative flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
            isActive
              ? "bg-sidebar-accent text-sidebar-accent-foreground before:absolute before:-left-2 before:bottom-2 before:top-2 before:w-[3px] before:rounded-r before:bg-primary"
              : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
            isCollapsed && "justify-center px-0",
          )
        }
        title={isCollapsed ? item.label : undefined}
      >
        {/* FE-21 — `transition-colors` riêng trên icon (KHÔNG chỉ ở NavLink
            cha) để đổi màu MƯỢT thay vì tức thì. [FE-32] Icon nay dùng màu cố
            định theo module (`iconColorClass`, token `--module-*`) thay vì kế
            thừa `currentColor` — vẫn giữ `transition-colors` cho hiệu ứng khi
            active/hover chạm border/bg xung quanh. */}
        {/* [FE-59] Rê chuột: icon phóng nhẹ, nhãn trượt sang phải 1px (chỉ khi cho phép chuyển động). */}
        <Icon className={cn("size-4 shrink-0 transition-[color,scale] motion-safe:group-hover/nav:scale-110", iconColorClass)} aria-hidden="true" />
        {!isCollapsed && <span className="truncate transition-[translate] motion-safe:group-hover/nav:translate-x-px">{item.label}</span>}
        {badgeCount > 0 &&
          (isCollapsed ? (
            <span className="absolute right-2 top-1.5 size-2 rounded-full bg-primary">
              <span className="sr-only">{badgeCount} đang chờ duyệt</span>
            </span>
          ) : (
            <span className="ml-auto rounded-full bg-primary px-2 py-px text-[11px] font-bold leading-4 text-primary-foreground">
              {badgeCount > 99 ? "99+" : badgeCount}
              <span className="sr-only"> đang chờ duyệt</span>
            </span>
          ))}
      </NavLink>
    );
  }

  return (
    // [FE-58] Class `dark` LUÔN gắn trên sidebar: nền tối ở cả giao diện sáng, và icon module dùng bộ màu `.dark`
    // (đã đo tương phản trên nền này). Chỉ ảnh hưởng phần tử con của <aside>, phần còn lại của trang theo theme user chọn.
    <aside
      className={cn(
        "dark flex h-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200",
        variant === "desktop" && (isCollapsed ? "w-16" : "w-64"),
        variant === "mobile" && "w-64",
      )}
    >
      <div className={cn("flex h-16 items-center gap-3 px-4", isCollapsed && "justify-center px-0")}>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Building2 className="size-[18px]" aria-hidden="true" />
        </span>
        {!isCollapsed && <span className="truncate text-[15px] font-bold tracking-tight text-sidebar-accent-foreground">Document Papper</span>}
      </div>

      <div className={cn("px-3 pb-2", isCollapsed && "px-2")}>
        <button
          type="button"
          onClick={() => {
            onNavigate?.();
            setQuickSearchOpen(true);
          }}
          className={cn(
            "flex w-full items-center gap-2 rounded-lg bg-sidebar-accent/70 px-3 py-2 text-sm text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
            isCollapsed && "justify-center px-0",
          )}
          aria-label="Tìm nhanh (Ctrl K)"
          aria-keyshortcuts="Control+K Meta+K"
          title={isCollapsed ? "Tìm nhanh (Ctrl K)" : undefined}
        >
          <Search className="size-4 shrink-0" aria-hidden="true" />
          {!isCollapsed && (
            <>
              <span className="truncate">Tìm nhanh</span>
              <kbd className="ml-auto rounded bg-sidebar-border px-1.5 py-0.5 font-sans text-[11px] font-semibold text-sidebar-foreground/80">Ctrl K</kbd>
            </>
          )}
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Điều hướng chính">
        {navBlocks.map((block, blockIndex) => {
          if (block.type === "single") return renderNavItem(block.item);

          const isGroupCollapsed = collapsedGroups.has(block.group);
          const groupId = slugifyGroupId(block.group);
          return (
            <div key={block.group}>
              {!isCollapsed && (
                <button
                  type="button"
                  onClick={() => toggleGroup(block.group)}
                  aria-expanded={!isGroupCollapsed}
                  aria-controls={groupId}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md px-3 pb-1 text-xs font-semibold text-sidebar-foreground/60 transition-colors hover:text-sidebar-foreground",
                    blockIndex > 0 && "pt-4",
                  )}
                >
                  <span>{block.group}</span>
                  <ChevronDown
                    className={cn("size-3.5 shrink-0 transition-transform duration-200", isGroupCollapsed && "-rotate-90")}
                    aria-hidden="true"
                  />
                </button>
              )}
              {/* Ở chế độ thu gọn toàn bộ sidebar (icon-rail), LUÔN hiện đủ
                  icon bất kể trạng thái accordion — nút thu gọn nhóm bị ẩn
                  nên user không có cách nào mở lại nhóm nếu ẩn icon ở đây. */}
              {(isCollapsed || !isGroupCollapsed) && (
                <div id={groupId} role="group" className="space-y-0.5">
                  {block.items.map(renderNavItem)}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* [FE-58] Thẻ người dùng ghim ở đáy — chỉ là lối tắt tới Hồ sơ cá nhân, menu tài khoản/đăng xuất vẫn ở Header. */}
      <Link
        to="/app/profile"
        onClick={onNavigate}
        className={cn(
          "mx-2 mb-2 flex items-center gap-3 rounded-lg border-t border-sidebar-border px-2 pt-3 text-sm transition-colors hover:bg-sidebar-accent/50",
          isCollapsed && "justify-center px-0",
        )}
        title={isCollapsed ? (user?.fullName ?? "Hồ sơ cá nhân") : undefined}
        aria-label={`Hồ sơ cá nhân${user?.fullName ? `: ${user.fullName}` : ""}`}
      >
        <Avatar avatar={user?.avatar} fullName={user?.fullName} size="sm" />
        {!isCollapsed && (
          <span className="min-w-0 leading-tight">
            <span className="block truncate font-semibold text-sidebar-accent-foreground">{user?.fullName ?? "..."}</span>
            <span className="block truncate text-xs text-sidebar-foreground/70">{user?.role?.name}</span>
          </span>
        )}
      </Link>

      {variant === "desktop" && (
        <button
          type="button"
          onClick={toggleSidebar}
          className="group/collapse flex items-center gap-2 border-t border-sidebar-border px-4 py-3 text-xs text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/40 hover:text-sidebar-accent-foreground"
          aria-label={isCollapsed ? "Mở rộng sidebar" : "Thu gọn sidebar"}
        >
          {isCollapsed ? (
            <ChevronsRight className="size-4 transition-[translate] motion-safe:group-hover/collapse:translate-x-px" />
          ) : (
            <ChevronsLeft className="size-4 transition-[translate] motion-safe:group-hover/collapse:-translate-x-px" />
          )}
          {!isCollapsed && <span>Thu gọn</span>}
        </button>
      )}
    </aside>
  );
}
