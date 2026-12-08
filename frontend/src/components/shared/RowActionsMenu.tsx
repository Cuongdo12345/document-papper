import type { ComponentType, ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface RowActionsMenuProps {
  /** Tên nút mở menu cho trình đọc màn hình. */
  label?: string;
  children: ReactNode;
}

/**
 * [FE-58 GĐ8] Menu "⋯" cho dòng bảng có QUÁ NHIỀU thao tác (vd Người dùng: 8 nút icon xếp hàng làm cột Hành động rộng ~300px).
 * Nút chính (Sửa…) vẫn để icon riêng ngoài menu; thao tác phụ/hiếm gọn vào đây. Caller TỰ lọc theo permission
 * (`PermissionGuard` bọc từng `RowMenuItem`) và chỉ render menu khi còn ít nhất 1 mục (kiểm bằng `hasAnyPermission`).
 * Nội dung menu là portal nhưng sự kiện React vẫn nổi bọt lên `<tr>` → chặn ở đây để không kích hoạt `onRowClick`.
 */
export function RowActionsMenu({ label = "Thao tác khác", children }: RowActionsMenuProps) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="sm" aria-label={label}>
          <MoreHorizontal />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "z-50 min-w-52 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-lg",
            "data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95",
          )}
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

interface RowMenuItemProps {
  icon: ComponentType<{ className?: string }>;
  onSelect: () => void;
  /** Thao tác nguy hiểm (vô hiệu hoá/xoá): chữ đỏ. */
  destructive?: boolean;
  children: ReactNode;
}

export function RowMenuItem({ icon: Icon, onSelect, destructive, children }: RowMenuItemProps) {
  return (
    <DropdownMenu.Item
      onSelect={onSelect}
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-sm px-3 py-2 text-sm outline-none hover:bg-muted focus:bg-muted",
        destructive && "text-destructive",
      )}
    >
      <Icon className="size-4" /> {children}
    </DropdownMenu.Item>
  );
}

/** Vạch ngăn nhóm thao tác thường / nguy hiểm trong menu. */
export function RowMenuSeparator() {
  return <DropdownMenu.Separator className="-mx-1 my-1 h-px bg-border" />;
}
