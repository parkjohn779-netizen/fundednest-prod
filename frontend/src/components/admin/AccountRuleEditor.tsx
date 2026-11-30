"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { sanitizeDecimal } from "@/lib/numericInput";

interface EffectiveRule {
  rule: string;
  productValue: unknown;
  effectiveValue: unknown;
  overridden: boolean;
  divergesFromProduct: boolean;
}

interface OverrideRecord {
  _id: string;
  rule: string;
  oldValue: unknown;
  newValue: unknown;
  reason: string;
  createdAt: string;
}

interface EffectiveRulesView {
  accountNumber: string;
  ruleSetKey: string;
  accountKind: string;
  accountLevel: { leverage: number; profitSplit: number };
  rules: EffectiveRule[];
  overrides: OverrideRecord[];
}

/** Editable fields and their input treatment - mirrors the backend allowlist exactly. */
const NUMERIC_RULES = [
  "profitTargetPhase1",
  "profitTargetPhase2",
  "dailyLossPercent",
  "totalLossPercent",
  "minTradingDays",
  "consistencyRulePercent",
  "maxPositions",
  "maxLotSize",
  "maxAggregateLots",
  "minimumHoldingSeconds",
  "newsBufferMinutes",
] as const;

const BOOLEAN_RULES = ["hedgingAllowed", "newsTradingAllowed", "weekendHoldingAllowed", "lotSizeConsistency"] as const;

const ACCOUNT_NUMERIC = ["leverage", "profitSplit"] as const;

const LABELS: Record<string, string> = {
  profitTargetPhase1: "Profit Target — Phase 1 (%)",
  profitTargetPhase2: "Profit Target — Phase 2 (%)",
  dailyLossPercent: "Daily Loss Limit (%)",
  totalLossPercent: "Total Loss Limit (%)",
  drawdownMode: "Drawdown Method",
  minTradingDays: "Minimum Trading Days",
  consistencyRulePercent: "Consistency Rule (%)",
  maxPositions: "Maximum Open Positions",
  maxLotSize: "Maximum Lot Size",
  maxAggregateLots: "Maximum Aggregate Lots",
  minimumHoldingSeconds: "Minimum Holding (seconds)",
  newsBufferMinutes: "News Buffer (minutes)",
  hedgingAllowed: "Hedging Allowed",
  newsTradingAllowed: "News Trading Allowed",
  weekendHoldingAllowed: "Weekend Holding Allowed",
  lotSizeConsistency: "Lot Size Consistency Check",
  leverage: "Leverage (1:x)",
  profitSplit: "Profit Split (%)",
};

function displayValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

export function AccountRuleEditor({ accountId, onClose }: { accountId: string | null; onClose: () => void }) {
  const [view, setView] = useState<EffectiveRulesView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [changes, setChanges] = useState<Record<string, unknown>>({});
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Render-phase reset rather than an effect: the modal closing is a prop
  // change, not an external-system sync, and doing it in an effect costs an
  // extra render (and trips react-hooks/set-state-in-effect).
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  if (accountId !== loadedFor) {
    setLoadedFor(accountId);
    setView(null);
    setChanges({});
    setReason("");
    setError(null);
    setLoadError(null);
  }

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    api
      .get<EffectiveRulesView>(`/accounts/${accountId}/effective-rules`)
      .then((data) => {
        if (!cancelled) {
          setView(data);
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof ApiError ? err.message : "Couldn't load rules");
      });
    return () => {
      cancelled = true;
    };
  }, [accountId]);

  function effective(rule: string): unknown {
    if (!view) return undefined;
    if ((ACCOUNT_NUMERIC as readonly string[]).includes(rule)) {
      return view.accountLevel[rule as keyof typeof view.accountLevel];
    }
    return view.rules.find((r) => r.rule === rule)?.effectiveValue;
  }

  function stage(rule: string, value: unknown) {
    setChanges((prev) => {
      const next = { ...prev };
      // Re-entering the current value un-stages the change rather than
      // sending a redundant no-op the backend would discard anyway.
      if (JSON.stringify(value) === JSON.stringify(effective(rule))) delete next[rule];
      else next[rule] = value;
      return next;
    });
  }

  async function save() {
    if (!accountId) return;
    setError(null);
    if (Object.keys(changes).length === 0) return setError("No changes to apply");
    if (reason.trim().length < 5) return setError("A reason of at least 5 characters is required");

    setSaving(true);
    try {
      await api.patch(`/accounts/${accountId}/rules`, { changes, reason: reason.trim() });
      toast.success("Rules updated", "The trader has been notified and the change is audited");
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update rules");
    } finally {
      setSaving(false);
    }
  }

  const pending = Object.entries(changes);

  return (
    <Modal open={accountId !== null} onClose={onClose} title={view ? `Rules — ${view.accountNumber}` : "Account Rules"}>
      {loadError ? (
        <p className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-3.5 py-2.5 text-sm text-danger">{loadError}</p>
      ) : !view ? (
        <p className="py-6 text-center text-sm text-muted">Loading effective rules…</p>
      ) : (
        <div className="space-y-5">
          <p className="text-xs text-muted">
            Editing applies an account-specific override. The product template ({view.ruleSetKey} / {view.accountKind}) is
            shown for comparison only — a value differing from it without an override badge means this account is running
            the terms it was purchased under, which is expected and must not be &quot;corrected&quot;.
          </p>

          <div className="max-h-[45vh] space-y-3 overflow-y-auto pr-1">
            {[...ACCOUNT_NUMERIC, ...NUMERIC_RULES].map((rule) => {
              const meta = view.rules.find((r) => r.rule === rule);
              const current = effective(rule);
              if (current === undefined && !(ACCOUNT_NUMERIC as readonly string[]).includes(rule)) return null;
              return (
                <div key={rule} className="grid grid-cols-[1fr_auto] items-center gap-3">
                  <div className="min-w-0">
                    <Label htmlFor={`rule-${rule}`}>{LABELS[rule] ?? rule}</Label>
                    <p className="text-[10px] text-muted-2">
                      product {displayValue(meta?.productValue)} · effective{" "}
                      <span className="font-mono tabular-nums">{displayValue(current)}</span>{" "}
                      {meta?.overridden && <Badge tone="warning">overridden</Badge>}
                    </p>
                  </div>
                  <Input
                    id={`rule-${rule}`}
                    type="text"
                    inputMode="decimal"
                    className="w-28"
                    defaultValue={current === null || current === undefined ? "" : String(current)}
                    onChange={(e) => {
                      const raw = sanitizeDecimal(e.target.value);
                      stage(rule, raw === "" ? undefined : Number(raw));
                      if (raw === "") setChanges((p) => { const n = { ...p }; delete n[rule]; return n; });
                    }}
                  />
                </div>
              );
            })}

            <div className="grid grid-cols-[1fr_auto] items-center gap-3">
              <div>
                <Label htmlFor="rule-drawdownMode">{LABELS.drawdownMode}</Label>
                <p className="text-[10px] text-muted-2">
                  effective <span className="font-mono">{displayValue(effective("drawdownMode") ?? "static")}</span>
                </p>
              </div>
              <Select
                id="rule-drawdownMode"
                className="w-28"
                defaultValue={String(effective("drawdownMode") ?? "static")}
                onChange={(e) => stage("drawdownMode", e.target.value)}
              >
                <option value="static">static</option>
                <option value="trailing">trailing</option>
              </Select>
            </div>

            {BOOLEAN_RULES.map((rule) => {
              const meta = view.rules.find((r) => r.rule === rule);
              const current = effective(rule);
              return (
                <div key={rule} className="grid grid-cols-[1fr_auto] items-center gap-3">
                  <div>
                    <Label htmlFor={`rule-${rule}`}>{LABELS[rule] ?? rule}</Label>
                    <p className="text-[10px] text-muted-2">
                      effective <span className="font-mono">{displayValue(current)}</span>{" "}
                      {meta?.overridden && <Badge tone="warning">overridden</Badge>}
                    </p>
                  </div>
                  <Select
                    id={`rule-${rule}`}
                    className="w-28"
                    defaultValue={current === undefined || current === null ? "unset" : current ? "true" : "false"}
                    onChange={(e) => stage(rule, e.target.value === "true")}
                  >
                    {(current === undefined || current === null) && <option value="unset">unset (legacy)</option>}
                    <option value="true">yes</option>
                    <option value="false">no</option>
                  </Select>
                </div>
              );
            })}
          </div>

          {pending.length > 0 && (
            <div className="rounded-[var(--radius)] border border-warning/30 bg-warning/5 px-3.5 py-2.5">
              <p className="text-xs font-semibold text-foreground">Pending changes ({pending.length})</p>
              <ul className="mt-1 space-y-0.5 text-xs text-muted">
                {pending.map(([rule, value]) => (
                  <li key={rule}>
                    {LABELS[rule] ?? rule}: <span className="font-mono">{displayValue(effective(rule))}</span> →{" "}
                    <span className="font-mono font-semibold text-foreground">{displayValue(value)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <Label htmlFor="ruleReason">Reason (recorded permanently, shown to the trader)</Label>
            <Textarea id="ruleReason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>

          {view.overrides.length > 0 && (
            <details className="rounded-[var(--radius)] border border-surface-border bg-surface-2 px-3.5 py-2.5">
              <summary className="cursor-pointer text-xs font-semibold text-foreground">
                Override history ({view.overrides.length})
              </summary>
              <ul className="mt-2 space-y-1 text-xs text-muted">
                {view.overrides.map((o) => (
                  <li key={o._id}>
                    {new Date(o.createdAt).toLocaleString()} · {LABELS[o.rule] ?? o.rule}:{" "}
                    <span className="font-mono">{displayValue(o.oldValue)}</span> →{" "}
                    <span className="font-mono">{displayValue(o.newValue)}</span> — {o.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {error && <p className="text-sm text-danger">{error}</p>}

          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || pending.length === 0}>
              {saving ? "Applying…" : `Apply ${pending.length || ""} Change${pending.length === 1 ? "" : "s"}`}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
