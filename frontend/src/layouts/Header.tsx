import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useNavigate } from "react-router-dom";
import { Menu, LogOut, UserCog, Sun, Moon, Plus, Search, FilePlus2, Monitor, Stethoscope } from "lucide-react";
import { useUIStore } from "@/stores/uiStore";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePermission } from "@/hooks/usePermission";
import { PERMISSIONS } from "@/constants/permissions";
import { ASSET_MODULES } from "@/features/assets/constants/assetModule.constants";
import { Button } from "@/components/ui/button";
import { useLogout } from "@/features/auth/hooks/useLogout";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { Avatar } from "@/components/shared/Avatar";
import { NotificationBell } from "@/features/notifications/components/NotificationBell";
import { cn } from "@/lib/utils";

/**
 * App Shell — Header (Mục 20/21 FE-01): breadcrumb đã có riêng ở
 * `PageHeader` (trong nội dung từng trang, không lặp lại ở Header toàn cục).
 * Header giữ vai trò: mở sidebar mobile, notification center (`NotificationBell`
 * — FE-12, thay placeholder disabled cũ), user menu (profile + logout).
 */
export function Header() {
  const navigate = useNavigate();
  const openMobileNav = useUIStore((s) => s.openMobileNav);
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const { data: user } = useCurrentUser();
  const { hasPermission, isLoading: permissionLoading } = usePermission();
  const setQuickSearchOpen = useUIStore((s) => s.setQuickSearchOpen);
  const logout = useLogout();

  // [FE-58] Menu "Thêm mới": lối tắt tới các màn tạo mới, CHỈ liệt kê mục user có quyền tạo (route đích vẫn có ProtectedRoute).
  const createItems = permissionLoading
    ? []
    : [
        hasPermission(PERMISSIONS.DOCUMENT_CREATE) && { label: "Tạo tài liệu", to: "/app/documents/create", icon: FilePlus2 },
        hasPermission(ASSET_MODULES.IT.permissions.create) && { label: "Thêm thiết bị CNTT", to: `${ASSET_MODULES.IT.routeBase}/create`, icon: Monitor },
        hasPermission(ASSET_MODULES.MEDICAL.permissions.create) && { label: "Thêm thiết bị y tế", to: `${ASSET_MODULES.MEDICAL.routeBase}/create`, icon: Stethoscope },
      ].filter((item): item is { label: string; to: string; icon: typeof Plus } => Boolean(item));

  return (
    <header className="flex h-16 shrink-0 items-center justify-between border-b border-border bg-card px-4 lg:px-6">
      <button
        type="button"
        onClick={openMobileNav}
        className="rounded-md p-2 text-muted-foreground hover:bg-muted lg:hidden"
        aria-label="Mở menu điều hướng"
      >
        <Menu className="size-5" />
      </button>

      {createItems.length > 0 ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button size="sm" className="rounded-full px-4">
              <Plus aria-hidden="true" />
              Thêm mới
            </Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="start"
              sideOffset={8}
              className={cn(
                "z-50 w-56 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg",
                "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
              )}
            >
              {createItems.map((item) => {
                const Icon = item.icon;
                return (
                  <DropdownMenu.Item
                    key={item.to}
                    onSelect={() => navigate(item.to)}
                    className="flex cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-sm outline-none hover:bg-muted focus:bg-muted"
                  >
                    <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                    {item.label}
                  </DropdownMenu.Item>
                );
              })}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : (
        <div className="hidden lg:block" />
      )}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setQuickSearchOpen(true)}
          className="rounded-md p-2 text-muted-foreground hover:bg-muted lg:hidden"
          aria-label="Mở tìm nhanh"
        >
          <Search className="size-5" />
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          className="group/theme rounded-md p-2 text-muted-foreground transition-[color,background-color,scale] hover:bg-muted hover:text-foreground motion-safe:active:scale-95"
          aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
        >
          {/* [FE-59] Mặt trời xoay 45°, mặt trăng nghiêng nhẹ khi rê chuột. */}
          {theme === "dark" ? (
            <Sun className="size-5 transition-transform duration-500 motion-safe:group-hover/theme:rotate-45" />
          ) : (
            <Moon className="size-5 transition-transform duration-500 motion-safe:group-hover/theme:-rotate-6" />
          )}
        </button>

        <NotificationBell />

        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 rounded-md p-1.5 pr-2 text-sm transition-[background-color,scale] hover:bg-muted motion-safe:active:scale-[0.98]"
              aria-label="Menu tài khoản"
            >
              <Avatar avatar={user?.avatar} fullName={user?.fullName} size="sm" />
              <span className="hidden max-w-[10rem] truncate font-medium sm:inline">{user?.fullName ?? "..."}</span>
            </button>
          </DropdownMenu.Trigger>

          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={8}
              className={cn(
                "z-50 w-64 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg",
                "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
              )}
            >
              <div className="px-3 py-2">
                <p className="truncate text-sm font-semibold">{user?.fullName}</p>
                <p className="truncate text-xs text-muted-foreground">@{user?.username}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  <StatusBadge variant="primary">{user?.role?.name}</StatusBadge>
                  {user?.role?.isSystemRole && <StatusBadge variant="info">System Role</StatusBadge>}
                  {user?.department && <StatusBadge variant="default">{user.department.name}</StatusBadge>}
                </div>
              </div>

              <DropdownMenu.Separator className="my-1 h-px bg-border" />

              <DropdownMenu.Item
                onSelect={() => navigate("/app/profile")}
                className="flex cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-sm outline-none hover:bg-muted focus:bg-muted"
              >
                <UserCog className="size-4" />
                Hồ sơ cá nhân
              </DropdownMenu.Item>

              <DropdownMenu.Separator className="my-1 h-px bg-border" />

              <DropdownMenu.Item
                onSelect={() => logout.mutate()}
                className="flex cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-sm text-destructive outline-none hover:bg-destructive/10 focus:bg-destructive/10"
              >
                <LogOut className="size-4" />
                Đăng xuất
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </header>
  );
}
