"use client";

import { useState } from "react";
import { Bell, Menu } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useFetch } from "@/hooks/useFetch";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { Notification } from "@/lib/types";
import { cn } from "@/lib/cn";
import { api } from "@/lib/api";

export function AdminTopbar({ onMenuClick }: { onMenuClick?: () => void }) {
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);
  // See the trader Topbar's identical comment: the bell only prepends/patches
  // a handful of recent items in place, which fits useFetch's own setter
  // better than usePaginatedFetch's page-owned list.
  const { data: notificationsPage, setData } = useFetch<{ items: Notification[] }>("/notifications");
  const notifications = notificationsPage?.items ?? [];
  const unread = notifications.filter((n) => !n.isRead).length;

  // Staff sockets auto-join the shared admin room on connect.
  useSocketEvent<Notification>("notification:new", (notification) => {
    setData((prev) => (prev ? { ...prev, items: [notification, ...prev.items] } : prev));
  });

  async function markRead(id: string) {
    await api.patch(`/notifications/${id}/read`);
    setData((prev) => (prev ? { ...prev, items: prev.items.map((n) => (n._id === id ? { ...n, isRead: true } : n)) } : prev));
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.06] bg-background px-4 lg:px-8">
      <button className="text-muted hover:text-foreground lg:hidden" onClick={onMenuClick} aria-label="Open menu">
        <Menu size={20} />
      </button>
      <div className="flex items-center gap-4">
        <div className="relative">
          <button
            onClick={() => setOpen((v) => !v)}
            aria-haspopup="true"
            aria-expanded={open}
            aria-label="Notifications"
            className="relative text-muted hover:text-foreground"
          >
            <Bell size={20} />
            {unread > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-danger text-[10px] font-semibold text-white">
                {unread}
              </span>
            )}
          </button>
          {open && (
            <div className="panel animate-fade-in-up absolute right-0 z-40 mt-2 w-80 p-2">
              <p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-2">Admin Alerts</p>
              <div className="max-h-80 overflow-y-auto">
                {(notifications ?? []).length === 0 && <p className="px-2 py-4 text-center text-sm text-muted-2">No alerts</p>}
                {(notifications ?? []).map((n) => (
                  <button
                    key={n._id}
                    onClick={() => markRead(n._id)}
                    className={cn("block w-full rounded-[var(--radius)] px-3 py-2 text-left hover:bg-surface-2", !n.isRead && "bg-danger/5")}
                  >
                    <p className="text-sm font-medium text-foreground">{n.title}</p>
                    <p className="mt-0.5 text-xs text-muted">{n.message}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-white text-xs font-semibold">
            {user?.fullName?.charAt(0)?.toUpperCase() ?? "A"}
          </div>
          <span className="hidden text-sm font-medium text-foreground sm:block">{user?.fullName}</span>
        </div>
      </div>
    </header>
  );
}
