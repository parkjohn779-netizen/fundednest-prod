"use client";

import { useState } from "react";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card } from "@/components/ui/Card";
import { Badge, statusTone } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { Button } from "@/components/ui/Button";
import { AccountRuleEditor } from "@/components/admin/AccountRuleEditor";
import { Modal } from "@/components/ui/Modal";
import { Input, Label, Select } from "@/components/ui/Input";
import { SkeletonTable } from "@/components/ui/Skeleton";
import { ProvisionAccountForm } from "@/components/admin/ProvisionAccountForm";
import { TradingAccount } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";
import { sanitizeDecimal } from "@/lib/numericInput";
import { Search } from "lucide-react";

interface AdminAccountRow extends Omit<TradingAccount, "userId"> {
  userId: { fullName: string; email: string };
}

const ACCOUNT_SIZES = [5000, 10000, 25000, 50000, 100000, 200000];
const PAST_TENSE: Record<"suspend" | "freeze" | "restore", string> = {
  suspend: "suspended",
  freeze: "frozen",
  restore: "restored",
};

export default function AdminAccountsPage() {
  const [modalOpen, setModalOpen] = useState(false);
  const [modifyTarget, setModifyTarget] = useState<AdminAccountRow | null>(null);
  const [newSize, setNewSize] = useState<number>(10000);
  const [modifying, setModifying] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<AdminAccountRow | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<"credit" | "debit">("credit");
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjusting, setAdjusting] = useState(false);
  const [ruleEditorAccountId, setRuleEditorAccountId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const {
    items: accounts,
    pagination,
    page,
    setPage,
    loading,
    error,
    reload,
  } = usePaginatedFetch<AdminAccountRow>(search.trim() ? `/accounts?search=${encodeURIComponent(search)}` : "/accounts", 20, [search]);

  function openModify(account: AdminAccountRow) {
    setModifyTarget(account);
    setNewSize(account.accountSize);
  }

  async function submitModify() {
    if (!modifyTarget) return;
    if (newSize === modifyTarget.accountSize) {
      toast.warning("Pick a different size to change");
      return;
    }
    const result = await confirmAction({
      title: `Resize ${modifyTarget.accountNumber} to $${newSize.toLocaleString()}?`,
      description: "Balance, equity, and every other dollar figure on this account scale proportionally. This is logged to the audit trail.",
      confirmLabel: "Resize Account",
    });
    if (!result.confirmed) return;

    setModifying(true);
    try {
      await api.patch(`/accounts/${modifyTarget._id}/upgrade-downgrade`, { newAccountSize: newSize });
      toast.success("Account resized");
      setModifyTarget(null);
      reload();
    } catch (err) {
      toast.error("Failed to resize account", err instanceof ApiError ? err.message : undefined);
    } finally {
      setModifying(false);
    }
  }

  function openAdjust(account: AdminAccountRow) {
    setAdjustTarget(account);
    setAdjustDirection("credit");
    setAdjustAmount("");
    setAdjustReason("");
  }

  async function submitAdjust() {
    if (!adjustTarget) return;
    const magnitude = Number(adjustAmount);
    if (!(magnitude > 0)) {
      toast.warning("Enter a positive amount");
      return;
    }
    if (adjustReason.trim().length < 5) {
      toast.warning("A reason (at least 5 characters) is required - it goes on the audit trail and to the trader");
      return;
    }
    const signed = adjustDirection === "credit" ? magnitude : -magnitude;
    const result = await confirmAction({
      title: `${adjustDirection === "credit" ? "Credit" : "Debit"} $${magnitude.toLocaleString()} ${adjustDirection === "credit" ? "to" : "from"} ${adjustTarget.accountNumber}?`,
      description: `Balance and equity move together. This is recorded on the audit trail with your admin ID and the reason, and the trader is notified.`,
      confirmLabel: "Apply Adjustment",
      tone: adjustDirection === "debit" ? "danger" : "default",
    });
    if (!result.confirmed) return;

    setAdjusting(true);
    try {
      await api.post(`/accounts/${adjustTarget._id}/adjust-balance`, { amount: signed, reason: adjustReason.trim() });
      toast.success("Adjustment applied");
      setAdjustTarget(null);
      reload();
    } catch (err) {
      toast.error("Failed to apply adjustment", err instanceof ApiError ? err.message : undefined);
    } finally {
      setAdjusting(false);
    }
  }

  async function performAction(id: string, action: "suspend" | "freeze" | "restore") {
    const needsReason = action !== "restore";
    const result = await confirmAction({
      title: `${action.charAt(0).toUpperCase() + action.slice(1)} this account?`,
      description: needsReason ? "This action is logged to the audit trail." : undefined,
      confirmLabel: action.charAt(0).toUpperCase() + action.slice(1),
      tone: action === "suspend" ? "danger" : "default",
      requireReason: needsReason,
    });
    if (!result.confirmed) return;

    try {
      await api.post(`/accounts/${id}/${action}`, { reason: result.reason ?? "" });
      toast.success(`Account ${PAST_TENSE[action]}`);
      reload();
    } catch (err) {
      toast.error("Action failed", err instanceof ApiError ? err.message : undefined);
    }
  }

  const columns: Column<AdminAccountRow>[] = [
    { header: "Account", cell: (a) => a.accountNumber },
    { header: "Trader", cell: (a) => a.userId?.fullName ?? "—" },
    { header: "Type", cell: (a) => <span className="capitalize">{a.accountKind.replace(/_/g, " ")}</span> },
    { header: "Size", cell: (a) => `$${a.accountSize.toLocaleString()}` },
    { header: "Status", cell: (a) => <Badge tone={statusTone(a.status)}>{a.status}</Badge> },
    { header: "Equity", cell: (a) => `$${a.equity.toLocaleString(undefined, { maximumFractionDigits: 2 })}` },
    {
      header: "Actions",
      cell: (a) => (
        <div className="flex gap-2">
          {a.status !== "suspended" && (
            <Button size="sm" variant="secondary" onClick={() => performAction(a._id, "suspend")}>
              Suspend
            </Button>
          )}
          {a.status !== "active" && (
            <Button size="sm" variant="secondary" onClick={() => performAction(a._id, "restore")}>
              Restore
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => openModify(a)}>
            Modify
          </Button>
          <Button size="sm" variant="secondary" onClick={() => openAdjust(a)}>
            Adjust
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setRuleEditorAccountId(a._id)}>
            Rules
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-foreground">Accounts</h1>
        <Button onClick={() => setModalOpen(true)}>+ Provision Account</Button>
      </div>

      <div className="relative max-w-md">
        <Search size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-2" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by account number, trader name, or email..."
          className="pl-9"
        />
      </div>

      <Card>
        {error && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load accounts ({error}).
          </div>
        )}
        {loading ? (
          <SkeletonTable rows={6} />
        ) : (
          <>
            <DataTable columns={columns} rows={accounts} emptyLabel="No accounts yet" />
            <Pager pagination={pagination} page={page} onPageChange={setPage} />
          </>
        )}
      </Card>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Provision New Trading Account">
        <ProvisionAccountForm
          onCreated={() => {
            toast.success("Account provisioned");
            reload();
            setModalOpen(false);
          }}
        />
      </Modal>

      <Modal open={!!modifyTarget} onClose={() => setModifyTarget(null)} title="Modify Account">
        {modifyTarget && (
          <div className="space-y-5">
            <p className="text-sm text-muted">
              Resizing <span className="font-medium text-foreground">{modifyTarget.accountNumber}</span> scales its balance, equity, and
              every other dollar figure by the ratio between the old and new size - it doesn&apos;t just relabel the account.
            </p>
            <div>
              <Label htmlFor="newSize">New Account Size ($)</Label>
              <Select id="newSize" value={newSize} onChange={(e) => setNewSize(Number(e.target.value))}>
                {ACCOUNT_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size.toLocaleString()}
                    {size === modifyTarget.accountSize ? " (current)" : ""}
                  </option>
                ))}
              </Select>
            </div>
            <Button className="w-full" onClick={submitModify} disabled={modifying}>
              {modifying ? "Resizing..." : "Resize Account"}
            </Button>
          </div>
        )}
      </Modal>

      <Modal open={!!adjustTarget} onClose={() => setAdjustTarget(null)} title="Balance Adjustment">
        {adjustTarget && (
          <div className="space-y-5">
            <p className="text-sm text-muted">
              Applies a documented administrative {adjustDirection} to{" "}
              <span className="font-medium text-foreground">{adjustTarget.accountNumber}</span>. Every adjustment is
              recorded on the audit trail with your admin ID, the reason, and the before/after balances — and the
              trader receives a notification stating the amount and reason.
            </p>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="adjustDirection">Direction</Label>
                <Select id="adjustDirection" value={adjustDirection} onChange={(e) => setAdjustDirection(e.target.value as "credit" | "debit")}>
                  <option value="credit">Credit (add funds)</option>
                  <option value="debit">Debit (remove funds)</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="adjustAmount">Amount (USD)</Label>
                <Input
                  id="adjustAmount"
                  type="text"
                  inputMode="decimal"
                  value={adjustAmount}
                  onChange={(e) => setAdjustAmount(sanitizeDecimal(e.target.value))}
                  placeholder="100"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="adjustReason">Reason (shown to the trader)</Label>
              <Input
                id="adjustReason"
                type="text"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="e.g. Goodwill correction for the Aug 13 GBPJPY outage slippage"
              />
            </div>
            <Button className="w-full" onClick={submitAdjust} disabled={adjusting}>
              {adjusting ? "Applying..." : "Apply Adjustment"}
            </Button>
          </div>
        )}
      </Modal>

      <AccountRuleEditor
        accountId={ruleEditorAccountId}
        onClose={() => {
          setRuleEditorAccountId(null);
          reload();
        }}
      />
    </div>
  );
}
