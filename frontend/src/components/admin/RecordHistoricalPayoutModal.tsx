"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";

interface AccountHit {
  _id: string;
  accountNumber: string;
  accountSize: number;
  profitSplit: number;
  phase: string;
  status: string;
  userId: { fullName: string; email: string } | null;
}

/** The date input needs yyyy-mm-dd; today is the latest a past payment can be. */
function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

export function RecordHistoricalPayoutModal({
  open,
  onClose,
  onRecorded,
}: {
  open: boolean;
  onClose: () => void;
  onRecorded: () => void;
}) {
  const [search, setSearch] = useState("");
  const [hits, setHits] = useState<AccountHit[]>([]);
  const [account, setAccount] = useState<AccountHit | null>(null);
  const [amount, setAmount] = useState("");
  const [paidAt, setPaidAt] = useState(todayIso());
  const [method, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // No reset-on-open effect: the parent mounts this only while open, so
  // every open starts from fresh state. That avoids a previous entry being
  // resubmitted against a different account without needing an effect that
  // writes state during render.
  const searching = !account && search.trim().length >= 2;

  useEffect(() => {
    if (!searching) return;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get<{ items: AccountHit[] }>(
          `/accounts?search=${encodeURIComponent(search.trim())}&limit=8`,
        );
        setHits(res.items ?? []);
      } catch {
        setHits([]);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [search, searching]);

  // Derived, not stored: clearing the box hides stale results immediately
  // without a second state write.
  const visibleHits = searching ? hits : [];

  const parsedAmount = Number(amount);
  const canSubmit =
    Boolean(account) && parsedAmount > 0 && reference.trim().length >= 4 && Boolean(paidAt) && !submitting;

  async function submit() {
    if (!account) return;
    setSubmitting(true);
    try {
      const res = await api.post<{
        exceedsAvailableProfit: boolean;
        certificate: { certId: string } | null;
      }>("/payouts/historical", {
        tradingAccountId: account._id,
        requestedAmount: parsedAmount,
        // Send as an instant: the API rejects future dates, and a bare
        // yyyy-mm-dd parses to UTC midnight, which is "in the future" for
        // anyone west of UTC recording a payment made today.
        paidAt: new Date(`${paidAt}T12:00:00`).toISOString(),
        payoutMethod: method,
        paymentReference: reference.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });

      toast.success(
        "Historical payout recorded",
        res.certificate
          ? `Certificate ${res.certificate.certId} issued — publish it from the showcase below.`
          : undefined,
      );
      if (res.exceedsAvailableProfit) {
        toast.error(
          "Recorded, but flagged",
          "This amount exceeds the account's currently available profit. It has been logged for review.",
        );
      }
      onRecorded();
      onClose();
    } catch (err) {
      toast.error("Couldn't record payout", err instanceof ApiError ? err.message : undefined);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Record a historical payout">
      <div className="space-y-4">
        <p className="text-sm text-muted">
          For money you actually sent a trader outside the app. It enters the ledger, counts against that account&apos;s
          remaining withdrawable profit, and earns a real certificate you can publish.
        </p>

        <div>
          <Label htmlFor="hp-account">Trading account</Label>
          {account ? (
            <div className="flex items-center justify-between rounded-[var(--radius)] border border-surface-border bg-surface-2 px-3.5 py-2.5">
              <div>
                <p className="text-sm font-medium text-foreground">
                  {account.userId?.fullName ?? "Unknown trader"} · {account.accountNumber}
                </p>
                <p className="text-xs text-muted">
                  ${account.accountSize.toLocaleString()} · {account.profitSplit}% split · {account.phase} ·{" "}
                  {account.status}
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => setAccount(null)}>
                Change
              </Button>
            </div>
          ) : (
            <>
              <Input
                id="hp-account"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by account number, trader name, or email"
                autoComplete="off"
              />
              {visibleHits.length > 0 && (
                <ul className="mt-2 max-h-48 overflow-y-auto rounded-[var(--radius)] border border-surface-border">
                  {visibleHits.map((h) => (
                    <li key={h._id}>
                      <button
                        type="button"
                        onClick={() => setAccount(h)}
                        className="w-full border-b border-surface-border/50 px-3 py-2 text-left last:border-0 hover:bg-surface-2"
                      >
                        <p className="text-sm text-foreground">
                          {h.userId?.fullName ?? "Unknown"} · {h.accountNumber}
                        </p>
                        <p className="text-xs text-muted">
                          ${h.accountSize.toLocaleString()} · {h.phase}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="hp-amount">Gross payout amount (USD)</Label>
            {/* Plain text, not type=number: number inputs silently swallow
                partial entries and reject pasted values with symbols. */}
            <Input
              id="hp-amount"
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
              placeholder="500"
            />
            {account && parsedAmount > 0 && (
              <p className="mt-1 text-xs text-muted">
                Trader keeps ${((parsedAmount * account.profitSplit) / 100).toFixed(2)} at {account.profitSplit}%
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="hp-date">Date the money was sent</Label>
            <Input
              id="hp-date"
              type="date"
              value={paidAt}
              max={todayIso()}
              onChange={(e) => setPaidAt(e.target.value)}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="hp-method">Method</Label>
            <Select id="hp-method" value={method} onChange={(e) => setMethod(e.target.value)}>
              <option value="bank_transfer">Bank transfer</option>
              <option value="crypto_wallet">Crypto wallet</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="hp-ref">Payment reference</Label>
            <Input
              id="hp-ref"
              type="text"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="Bank UTR, UPI ref, or txid"
            />
          </div>
        </div>

        <div>
          <Label htmlFor="hp-notes">Notes (optional)</Label>
          <Textarea id="hp-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 px-3.5 py-2.5">
          <Badge tone="neutral">Audit logged</Badge>
          <p className="mt-1.5 text-xs text-muted">
            The reference must be unique — the same transfer can&apos;t be recorded twice. The certificate stays private
            until you publish it with the trader&apos;s consent.
          </p>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!canSubmit}>
            {submitting ? "Recording…" : "Record payout"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
