import { useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "react-router-dom";
import { CornerDownLeft, FilePlus2, FileText, Moon, Search, Sun, UserCog, Stethoscope, Monitor } from "lucide-react";
import { NAV_ITEMS } from "@/config/navigation";
import { PERMISSIONS } from "@/constants/permissions";
import { ASSET_MODULES } from "@/features/assets/constants/assetModule.constants";
import { QUICK_SEARCH_MIN_LENGTH, useDocumentQuickSearch } from "@/features/documents/hooks/useDocumentQuickSearch";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermission } from "@/hooks/usePermission";
import { useUIStore } from "@/stores/uiStore";
import { matchesSearch } from "@/utils/searchText";
import { cn } from "@/lib/utils";

type ItemGroup = "Thao tác" | "Trang" | "Tài liệu";

interface QuickItem {
  id: string;
  group: ItemGroup;
  label: string;
  hint?: string;
  icon: ComponentType<{ className?: string }>;
  run: () => void;
}

const LISTBOX_ID = "quick-search-listbox";
const GROUP_ORDER: ItemGroup[] = ["Thao tác", "Trang", "Tài liệu"];

/**
 * [FE-58] Ô tìm nhanh (Ctrl K / Cmd K) — hộp thoại gõ để nhảy tới trang, thao tác hay tài liệu.
 * Không có route/endpoint mới và không cấp thêm quyền: trang + thao tác chỉ hiện khi user CÓ permission tương ứng
 * (cùng `hasPermission()` với Sidebar), đích đến vẫn đi qua `ProtectedRoute`; gợi ý tài liệu gọi lại
 * `GET /documents?keyword=` nên backend vẫn quyết định user thấy được tài liệu nào.
 * Mở/đóng qua `uiStore.quickSearchOpen`; phím tắt toàn cục đăng ký ở `AppLayout`.
 */
export function QuickSearch() {
  const open = useUIStore((s) => s.quickSearchOpen);
  const setOpen = useUIStore((s) => s.setQuickSearchOpen);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12%] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          <Dialog.Title className="sr-only">Tìm nhanh</Dialog.Title>
          <QuickSearchPanel onClose={() => setOpen(false)} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function QuickSearchPanel({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const { hasPermission, isLoading } = usePermission();
  const theme = useUIStore((s) => s.theme);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const debouncedQuery = useDebounce(query, 250);

  const canViewDocuments = !isLoading && hasPermission(PERMISSIONS.DOCUMENT_VIEW);
  const documentsQuery = useDocumentQuickSearch(debouncedQuery, canViewDocuments);

  const staticItems = useMemo<QuickItem[]>(() => {
    const go = (path: string) => () => {
      onClose();
      navigate(path);
    };
    const items: QuickItem[] = [];
    if (!isLoading) {
      if (hasPermission(PERMISSIONS.DOCUMENT_CREATE)) {
        items.push({ id: "act-doc", group: "Thao tác", label: "Tạo tài liệu", hint: "Đề xuất hoặc biên bản", icon: FilePlus2, run: go("/app/documents/create") });
      }
      if (hasPermission(ASSET_MODULES.IT.permissions.create)) {
        items.push({ id: "act-it", group: "Thao tác", label: "Thêm thiết bị CNTT", icon: Monitor, run: go(`${ASSET_MODULES.IT.routeBase}/create`) });
      }
      if (hasPermission(ASSET_MODULES.MEDICAL.permissions.create)) {
        items.push({ id: "act-med", group: "Thao tác", label: "Thêm thiết bị y tế", icon: Stethoscope, run: go(`${ASSET_MODULES.MEDICAL.routeBase}/create`) });
      }
    }
    items.push({
      id: "act-theme",
      group: "Thao tác",
      label: theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối",
      icon: theme === "dark" ? Sun : Moon,
      run: () => {
        toggleTheme();
        onClose();
      },
    });
    for (const nav of NAV_ITEMS) {
      if (nav.permission && (isLoading || !hasPermission(nav.permission))) continue;
      items.push({ id: `nav-${nav.path}`, group: "Trang", label: nav.label, hint: nav.group, icon: nav.icon, run: go(nav.path) });
    }
    items.push({ id: "nav-profile", group: "Trang", label: "Hồ sơ cá nhân", icon: UserCog, run: go("/app/profile") });
    return items;
  }, [isLoading, hasPermission, theme, toggleTheme, navigate, onClose]);

  const items = useMemo<QuickItem[]>(() => {
    const filtered = staticItems.filter((item) => matchesSearch(`${item.label} ${item.hint ?? ""}`, query));
    const docs: QuickItem[] = (documentsQuery.data?.data ?? []).map((doc) => ({
      id: `doc-${doc._id}`,
      group: "Tài liệu",
      label: doc.title,
      hint: [doc.documentCode, doc.department?.name].filter(Boolean).join(" · "),
      icon: FileText,
      run: () => {
        onClose();
        navigate(`/app/documents/${doc._id}`);
      },
    }));
    return [...filtered, ...docs].sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
  }, [staticItems, documentsQuery.data, query, navigate, onClose]);

  const safeIndex = items.length === 0 ? -1 : Math.min(activeIndex, items.length - 1);
  const activeId = safeIndex >= 0 ? `qs-opt-${items[safeIndex].id}` : undefined;

  useEffect(() => {
    if (!activeId) return;
    listRef.current?.querySelector<HTMLElement>(`[id="${activeId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length === 0) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((safeIndex + step + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (safeIndex >= 0) items[safeIndex].run();
    }
  }

  const searchingDocuments = canViewDocuments && debouncedQuery.trim().length >= QUICK_SEARCH_MIN_LENGTH;
  const documentsLoading = searchingDocuments && documentsQuery.isFetching;

  return (
    <div>
      <div className="flex items-center gap-3 border-b border-border px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <input
          autoFocus
          role="combobox"
          aria-label="Tìm nhanh"
          aria-expanded="true"
          aria-controls={LISTBOX_ID}
          aria-activedescendant={activeId}
          aria-autocomplete="list"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Tìm trang, thao tác hoặc tài liệu…"
          className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <kbd className="rounded border border-border px-1.5 py-0.5 font-sans text-[11px] font-medium text-muted-foreground">Esc</kbd>
      </div>

      <div ref={listRef} className="max-h-[min(24rem,60dvh)] overflow-y-auto p-2">
        <div id={LISTBOX_ID} role="listbox" aria-label="Kết quả tìm nhanh">
          {GROUP_ORDER.map((group) => {
            const groupItems = items.filter((item) => item.group === group);
            if (groupItems.length === 0) return null;
            const headingId = `qs-group-${group}`;
            return (
              <div key={group} role="group" aria-labelledby={headingId} className="mb-1">
                <div id={headingId} className="px-2 pb-1 pt-2 text-xs font-semibold text-muted-foreground">
                  {group}
                </div>
                {groupItems.map((item) => {
                  const index = items.indexOf(item);
                  const active = index === safeIndex;
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.id}
                      id={`qs-opt-${item.id}`}
                      role="option"
                      aria-selected={active}
                      onMouseMove={() => setActiveIndex(index)}
                      onClick={item.run}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 text-sm",
                        active ? "bg-accent text-accent-foreground" : "text-foreground",
                      )}
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate font-medium">{item.label}</span>
                      {item.hint && <span className="truncate text-xs text-muted-foreground">{item.hint}</span>}
                      {active && <CornerDownLeft className="ml-auto size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        {documentsLoading && <p className="px-2 py-2 text-xs text-muted-foreground">Đang tìm tài liệu…</p>}
        {items.length === 0 && !documentsLoading && (
          <p className="px-2 py-6 text-center text-sm text-muted-foreground" role="status">
            Không tìm thấy kết quả cho “{query.trim()}”.
          </p>
        )}
      </div>

      <div className="flex items-center gap-4 border-t border-border bg-muted/40 px-4 py-2 text-xs text-muted-foreground">
        <span>↑↓ chọn</span>
        <span>Enter mở</span>
        <span>Esc đóng</span>
        {canViewDocuments && <span className="ml-auto hidden sm:inline">Gõ từ 2 ký tự để tìm tài liệu</span>}
      </div>
    </div>
  );
}
