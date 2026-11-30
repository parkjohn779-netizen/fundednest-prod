"use client";

import { useEffect, useState } from "react";
import { useAccounts } from "@/hooks/useAccounts";
import { usePaginatedFetch } from "@/hooks/usePaginatedFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge, statusTone } from "@/components/ui/Badge";
import { DataTable, Column } from "@/components/ui/DataTable";
import { Pager } from "@/components/ui/Pager";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { EmptyAccountState } from "@/components/dashboard/EmptyAccountState";
import { PageLoadingSkeleton } from "@/components/ui/PageLoadingSkeleton";
import { Payout, PayoutEligibility } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { confirmAction } from "@/store/confirmStore";
import { isAccountBlocked, accountBlockReason } from "@/lib/accountStatus";
import { sanitizeDecimal } from "@/lib/numericInput";

const METHODS = [
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "crypto_wallet", label: "Crypto Wallet (USDT)" },
] as const;

export default function PayoutsPage() {
  const { accounts, selectedAccount, loading, error: accountsError } = useAccounts();
  const {
    items: payouts,
    pagination,
    page,
    setPage,
    reload,
    error: payoutsError,
  } = usePaginatedFetch<Payout>("/payouts/me");
  const [eligibility, setEligibility] = useState<PayoutEligibility | null>(null);
  const [eligibilityError, setEligibilityError] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<(typeof METHODS)[number]["value"]>("bank_transfer");
  const [destination, setDestination] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formAccountId, setFormAccountId] = useState(selectedAccount?._id);

  // The account switcher lives in the dashboard shell and can change
  // selectedAccount without navigating away from this page - without this,
  // an amount/destination typed for one account would silently carry over
  // and get submitted against whichever account is selected at click time.
  if (selectedAccount && selectedAccount._id !== formAccountId) {
    setFormAccountId(selectedAccount._id);
    setAmount("");
    setDestination("");
    setError(null);
  }

  useEffect(() => {
    if (!selectedAccount) return;
    api
      .get<PayoutEligibility>(`/payouts/eligibility/${selectedAccount._id}`)
      .then((data) => {
        setEligibility(data);
        setEligibilityError(null);
      })
      .catch((err) => {
        setEligibility(null);
        setEligibilityError(err instanceof ApiError ? err.message : "Couldn't load payout eligibility");
      });
  }, [selectedAccount]);

  if (loading) return <PageLoadingSkeleton withStats={false} />;
  if (accountsError) {
    return (
      <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
        Couldn&apos;t load your accounts ({accountsError}).
      </div>
    );
  }
  if (accounts.length === 0 || !selectedAccount) return <EmptyAccountState />;

  async function submitRequest() {
    setError(null);
    // Matches the backend's payoutDestination min(4) (payout.validation.ts) -
    // catching it here gives a specific message instead of a raw validation
    // error surfacing after the round trip.
    if (destination.trim().length < 4) {
      setError(method === "bank_transfer" ? "Enter your full bank account details" : "Enter your full wallet address");
      return;
    }

    // A payout moves real money to a destination the trader just typed by
    // hand with no server-side verification beyond a length check - a typo
    // here isn't recoverable the way most other confirmed actions in the
    // dashboard are, so this gets the same confirm-before-submit treatment
    // as the app's other consequential actions instead of firing on the
    // first click.
    const result = await confirmAction({
      title: `Request $${amount || "0"} payout from ${selectedAccount!.accountNumber}?`,
      description: `Sent via ${method === "bank_transfer" ? "bank transfer" : "crypto wallet"} to the destination you entered below. Double-check it - this can't be undone once approved.`,
      confirmLabel: "Request Payout",
    });
    if (!result.confirmed) return;

    setSubmitting(true);
    try {
      await api.post("/payouts", {
        tradingAccountId: selectedAccount!._id,
        requestedAmount: Number(amount),
        payoutMethod: method,
        payoutDestination: destination,
      });
      setAmount("");
      setDestination("");
      reload();
      const refreshed = await api.get<PayoutEligibility>(`/payouts/eligibility/${selectedAccount!._id}`);
      setEligibility(refreshed);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to request payout");
    } finally {
      setSubmitting(false);
    }
  }

  const columns: Column<Payout>[] = [
    { header: "Date", cell: (p) => new Date(p.createdAt).toLocaleDateString() },
    { header: "Requested", cell: (p) => `$${p.requestedAmount.toLocaleString()}` },
    { header: "Your Share", cell: (p) => `$${p.traderShare.toLocaleString()}` },
    { header: "Method", cell: (p) => (p.payoutMethod === "crypto_wallet" ? "Crypto Wallet" : p.payoutMethod === "bank_transfer" ? "Bank Transfer" : "—") },
    { header: "Status", cell: (p) => <Badge tone={statusTone(p.status)}>{p.status.replace("_", " ")}</Badge> },
  ];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Payouts</h1>

      <Card>
        <CardHeader>
          <CardTitle>Request A Payout</CardTitle>
          <Badge tone={selectedAccount.payoutEligible ? "success" : "neutral"}>
            {selectedAccount.payoutEligible ? "Eligible" : "Not eligible"}
          </Badge>
        </CardHeader>
        {selectedAccount.status === "passed" ? (
          <div className="rounded-[var(--radius)] border border-success/30 bg-success/5 px-3.5 py-2.5 text-sm text-foreground">
            <p className="font-semibold">Evaluation passed</p>
            <p className="mt-1">{accountBlockReason(selectedAccount)}</p>
          </div>
        ) : isAccountBlocked(selectedAccount.status) ? (
          <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            <p className="font-semibold capitalize">Account {selectedAccount.status}</p>
            <p className="mt-1">{accountBlockReason(selectedAccount) ?? "Payouts are disabled while this account is under review."}</p>
            <p className="mt-1 text-xs">
              Contact{" "}
              <a className="underline" href="mailto:support@fundednest.in">
                Support
              </a>{" "}
              — only an admin can restore this account.
            </p>
          </div>
        ) : !selectedAccount.payoutEligible ? (
          <p className="text-sm text-muted">This account must be funded before requesting a payout.</p>
        ) : (
          <div className="space-y-5">
            {eligibilityError && (
              <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">{eligibilityError}</div>
            )}
            {eligibility && (
              <div className="rounded-[var(--radius)] border border-surface-border bg-surface-2 p-4 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted">Available to withdraw</span>
                  <span className="font-semibold text-foreground">${eligibility.availableProfit.toLocaleString()}</span>
                </div>
                <p className="mt-1 text-xs text-muted-2">
                  {eligibility.reservePercent}% of your account size (${eligibility.reserveAmount.toLocaleString()}) stays in the account as a
                  reserve — only profit above that is payable out.
                </p>
                {eligibility.blockedReason && <p className="mt-2 text-xs text-danger">{eligibility.blockedReason}</p>}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="amount">Amount (USD)</Label>
                <Input
                  id="amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(sanitizeDecimal(e.target.value))}
                  placeholder="50"
                />
              </div>
              <div>
                <Label htmlFor="method">Payout Method</Label>
                <Select id="method" value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
                  {METHODS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div>
              <Label htmlFor="destination">
                {method === "bank_transfer" ? "Bank Account Details" : "Wallet Address"}
              </Label>
              {method === "bank_transfer" ? (
                <Textarea
                  id="destination"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="Account holder name, account number, IFSC/SWIFT code, bank name"
                  rows={3}
                />
              ) : (
                <Input
                  id="destination"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  placeholder="USDT (TRC20) wallet address"
                />
              )}
            </div>

            <Button onClick={submitRequest} disabled={submitting || !amount}>
              {submitting ? "Submitting..." : "Request Payout"}
            </Button>
          </div>
        )}
        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Payout History</CardTitle>
        </CardHeader>
        {payoutsError && (
          <div className="mb-3 rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">
            Couldn&apos;t load payout history ({payoutsError}).
          </div>
        )}
        <DataTable columns={columns} rows={payouts} emptyLabel="No payout requests yet" />
        <Pager pagination={pagination} page={page} onPageChange={setPage} />
      </Card>
    </div>
  );
}
