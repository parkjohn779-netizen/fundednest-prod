"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Input } from "@/components/ui/Input";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Search } from "lucide-react";

export interface PickableAccount {
  _id: string;
  accountNumber: string;
  accountKind: string;
  accountSize: number;
  status: string;
  userId: { fullName: string; email: string } | null;
}

/**
 * Shared "look up any trader's account" search box - an admin rarely has an
 * account number memorized, only who the trader is, so this matches on
 * account number OR the trader's own name/email (backend: accounts.service.ts's
 * listAccountsForAdmin `search` param). Used by both the admin Trade History
 * and Rule Breaches pages, which otherwise only differ in what they show
 * once an account is picked.
 */
export function AccountPicker({ onSelect, selected }: { onSelect: (account: PickableAccount) => void; selected: PickableAccount | null }) {
  const [query, setQuery] = useState("");
  const { items: results, loading } = usePaginatedFetch<PickableAccount>(query.trim() ? `/accounts?search=${encodeURIComponent(query)}` : null, 8, [
    query,
  ]);

  return (
    <div className="space-y-3">
      <div className="relative max-w-md">
        <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-2" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by account number, trader name, or email..."
          className="pl-9"
        />
      </div>

      {query.trim() && (
        <div className="max-w-md divide-y divide-surface-border rounded-[var(--radius)] border border-surface-border bg-surface">
          {loading && <p className="px-4 py-3 text-sm text-muted-2">Searching...</p>}
          {!loading && results.length === 0 && <p className="px-4 py-3 text-sm text-muted-2">No matching accounts</p>}
          {!loading &&
            results.map((account) => (
              <button
                key={account._id}
                onClick={() => {
                  onSelect(account);
                  setQuery("");
                }}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-surface-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{account.accountNumber}</p>
                  <p className="truncate text-xs text-muted-2">{account.userId?.fullName ?? "—"} · {account.userId?.email ?? "—"}</p>
                </div>
                <Badge tone={statusTone(account.status)}>{account.status}</Badge>
              </button>
            ))}
        </div>
      )}

      {selected && (
        <div className="flex max-w-md items-center justify-between gap-3 rounded-[var(--radius)] border border-accent-a/30 bg-accent-a/5 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground">{selected.accountNumber}</p>
            <p className="truncate text-xs text-muted-2">
              {selected.userId?.fullName ?? "—"} · ${selected.accountSize.toLocaleString()} · <span className="capitalize">{selected.accountKind.replace(/_/g, " ")}</span>
            </p>
          </div>
          <Badge tone={statusTone(selected.status)}>{selected.status}</Badge>
        </div>
      )}
    </div>
  );
}
