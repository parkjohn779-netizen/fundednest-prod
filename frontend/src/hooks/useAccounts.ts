"use client";

import { useEffect, useRef } from "react";
import { useFetch } from "./useFetch";
import { useAccountStore } from "@/store/accountStore";
import { TradingAccount } from "@/lib/types";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/authStore";

/**
 * This hook runs in the dashboard shell and on several pages at once, and room
 * membership is per connection, so leaving a room is only right once nothing
 * on screen still needs it.
 */
const roomUsers = new Map<string, number>();

function joinRoom(id: string): void {
  roomUsers.set(id, (roomUsers.get(id) ?? 0) + 1);
}

function leaveRoom(id: string): boolean {
  const remaining = (roomUsers.get(id) ?? 1) - 1;
  if (remaining > 0) {
    roomUsers.set(id, remaining);
    return false;
  }
  roomUsers.delete(id);
  return true;
}

/**
 * Single source of truth for the trader's accounts - consumed via
 * DashboardShell on every dashboard page, so the room-join and live-update
 * subscription set up here apply everywhere, not just on pages that
 * individually opt in.
 */
export function useAccounts() {
  const { data, loading, error, reload } = useFetch<TradingAccount[]>("/accounts/me");
  const { selectedAccountId, setSelectedAccountId } = useAccountStore();
  const accessToken = useAuthStore((s) => s.accessToken);
  const reloadRef = useRef(reload);

  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  useEffect(() => {
    if (data && data.length > 0 && !selectedAccountId) {
      setSelectedAccountId(data[0]._id);
    }
  }, [data, selectedAccountId, setSelectedAccountId]);

  // Join every account's room so status/rule updates reach the client no
  // matter which dashboard page is active, then reload from the server on
  // any status or rule change - a breach, funded promotion, or phase advance
  // must be reflected without a manual refresh. This hook lives at the
  // DashboardShell layout level, so it's mounted for the entire dashboard
  // session (Next.js layouts persist across route changes within the same
  // segment) - it is the single, session-long owner of this room membership.
  // It must not be duplicated by a page-scoped hook: room membership is
  // per-socket-connection, not per-hook, so a shorter-lived subscriber that
  // unsubscribes on its own unmount (e.g. leaving the terminal page) would
  // rip the room out from under every other page for the rest of the
  // session, since nothing here would know to rejoin.
  const accountIds = (data ?? []).map((a) => a._id).join(",");
  useEffect(() => {
    if (!accessToken || !accountIds) return;
    const socket = getSocket(accessToken);
    const ids = accountIds.split(",");

    function subscribeAll() {
      ids.forEach((id) => socket.emit("subscribe:account", id));
    }

    // Room membership lives on the underlying connection, not the client-
    // side Socket object - it does not survive a reconnect (system sleep,
    // dropped wifi, an expired-token reconnect). Rejoining on every
    // 'connect' (first connect and every reconnect) is what keeps this
    // alive for the life of the session instead of just until the first
    // disconnect.
    ids.forEach(joinRoom);
    subscribeAll();
    socket.on("connect", subscribeAll);

    const onStatusChange = (payload: { accountId: string }) => {
      if (ids.includes(payload.accountId)) reloadRef.current();
    };
    const onRuleUpdate = (payload: { accountId: string }) => {
      if (ids.includes(payload.accountId)) reloadRef.current();
    };
    socket.on("account:status_change", onStatusChange);
    socket.on("account:rule_update", onRuleUpdate);

    return () => {
      socket.off("connect", subscribeAll);
      ids.forEach((id) => {
        if (leaveRoom(id)) socket.emit("unsubscribe:account", id);
      });
      socket.off("account:status_change", onStatusChange);
      socket.off("account:rule_update", onRuleUpdate);
    };
  }, [accessToken, accountIds]);

  const selectedAccount = data?.find((a) => a._id === selectedAccountId) ?? data?.[0] ?? null;

  return { accounts: data ?? [], selectedAccount, loading, error, reload };
}
