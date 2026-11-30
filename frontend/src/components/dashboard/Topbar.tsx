"use client";

import { useState } from "react";
import { Bell, ChevronDown, Menu } from "lucide-react";
import { useAuthStore } from "@/store/authStore";
import { useAccountStore } from "@/store/accountStore";
import { TradingAccount } from "@/lib/types";
import { useFetch } from "@/hooks/useFetch";
import { useSocketEvent } from "@/hooks/useSocketEvent";
import { Notification } from "@/lib/types";
import { Badge, statusTone } from "@/components/ui/Badge";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";

export function Topbar({ accounts, onMenuClick }: { accounts: TradingAccount[]; onMenuClick?: () => void }) {
  const user = useAuthStore((s) => s.user);
  const { selectedAccountId, setSelectedAccountId } = useAccountStore();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  // The bell only ever prepends/patches a handful of recent items in place
  // (a new real-time notification, marking one read) rather than paging -
  // useFetch's bare-array shape plus its own setter fits that better than
  // usePaginatedFetch, which owns its list via page state instead.
  const { data: notificationsPage, setData: setNotificationsPage } = useFetch<{ items: Notification[] }>("/notifications");
  const notifications = notificationsPage?.items ?? [];
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  // Every connected socket auto-joins its own user room server-side - no
  // subscribe call needed, unlike the per-account rooms.
  useSocketEvent<Notification>("notification:new", (notification) => {
    setNotificationsPage((prev) => (prev ? { ...prev, items: [notification, ...prev.items] } : prev));
  });

  const selectedAccount = accounts.find((a) => a._id === selectedAccountId) ?? accounts[0];

  async function markRead(id: string) {
    await api.patch(`/notifications/${id}/read`);
    setNotificationsPage((prev) => (prev ? { ...prev, items: prev.items.map((n) => (n._id === id ? { ...n, isRead: true } : n)) } : prev));
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/[0.06] bg-background px-4 lg:px-8 print:hidden">
      <button className="text-muted hover:text-foreground lg:hidden" onClick={onMenuClick} aria-label="Open menu">
        <Menu size={20} />
      </button>

      <div className="relative">
        <button
          onClick={() => setAccountMenuOpen((v) => !v)}
          aria-haspopup="true"
          aria-expanded={accountMenuOpen}
          aria-label="Switch trading account"
          className="flex h-9 items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 text-[13px] text-foreground hover:border-white/20"
        >
          {selectedAccount ? (
            <>
              <span className="font-medium">{selectedAccount.accountNumber}</span>
              <Badge tone={statusTone(selectedAccount.status)}>{selectedAccount.status}</Badge>
            </>
          ) : (
            <span className="text-muted">No accounts</span>
          )}
          <ChevronDown size={16} className="text-muted-2" />
        </button>

        {accountMenuOpen && accounts.length > 0 && (
          <div className="panel animate-fade-in-up absolute left-0 z-40 mt-2 w-72 p-2">
            {accounts.map((acc) => (
              <button
                key={acc._id}
                onClick={() => {
                  setSelectedAccountId(acc._id);
                  setAccountMenuOpen(false);
                }}
                className={cn(
                  "flex w-full items-center justify-between rounded-[var(--radius)] px-3 py-2 text-left text-[13px] hover:bg-surface-2",
                  acc._id === selectedAccountId && "bg-surface-2",
                )}
              >
                <span>
                  <span className="block font-medium text-foreground">{acc.accountNumber}</span>
                  <span className="block text-xs text-muted-2">${acc.accountSize.toLocaleString()} · {acc.accountKind.replace(/_/g, " ")}</span>
                </span>
                <Badge tone={statusTone(acc.status)}>{acc.status}</Badge>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-4">
        <div className="relative">
          <button
            onClick={() => setNotifOpen((v) => !v)}
            aria-haspopup="true"
            aria-expanded={notifOpen}
            aria-label="Notifications"
            className="relative text-muted hover:text-foreground"
          >
            <Bell size={20} />
            {unreadCount > 0 && (
              <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-danger text-[10px] font-semibold text-white">
                {unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="panel animate-fade-in-up absolute right-0 z-40 mt-2 w-80 p-2">
              <p className="px-2 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-2">Notifications</p>
              <div className="max-h-80 overflow-y-auto">
                {(notifications ?? []).length === 0 && <p className="px-2 py-4 text-center text-sm text-muted-2">No notifications yet</p>}
                {(notifications ?? []).map((n) => (
                  <button
                    key={n._id}
                    onClick={() => markRead(n._id)}
                    className={cn("block w-full rounded-[var(--radius)] px-3 py-2 text-left hover:bg-white/[0.04]", !n.isRead && "bg-brand/10")}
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
            {user?.fullName?.charAt(0)?.toUpperCase() ?? "U"}
          </div>
          <span className="hidden text-sm font-medium text-foreground sm:block">{user?.fullName}</span>
        </div>
      </div>
    </header>
  );
}
