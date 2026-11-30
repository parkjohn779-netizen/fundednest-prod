"use client";

import { useState } from "react";
import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { AccountPicker, PickableAccount } from "@/components/admin/AccountPicker";
import { RuleStatus } from "@/lib/ruleStatusTypes";
import { RuleViolation } from "@/lib/types";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default function AdminRuleBreachesPage() {
  const [account, setAccount] = useState<PickableAccount | null>(null);
  const {
    data: ruleStatus,
    error: ruleStatusError,
    reload: reloadRuleStatus,
  } = useFetch<RuleStatus>(account ? `/rule-engine/accounts/${account._id}/status` : null, [account?._id]);
  const {
    data: violations,
    error: violationsError,
    reload: reloadViolations,
  } = useFetch<RuleViolation[]>(account ? `/rule-engine/accounts/${account._id}/violations` : null, [account?._id]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold text-foreground">Rule Breaches</h1>
        {account && (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              reloadRuleStatus();
              reloadViolations();
            }}
          >
            <RefreshCw size={15} className="mr-1.5" />
            Refresh
          </Button>
        )}
      </div>

      <AccountPicker selected={account} onSelect={setAccount} />

      {!account && (
        <Card>
          <p className="py-10 text-center text-sm text-muted-2">Search for an account above to see which rules it&apos;s breaching.</p>
        </Card>
      )}

      {account && ruleStatusError && (
        <div className="rounded-[var(--radius)] border border-danger/30 bg-danger/5 px-4 py-3 text-sm text-danger">
          Couldn&apos;t load rule status ({ruleStatusError}).
        </div>
      )}

      {account && ruleStatus && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <RuleCard title="Daily Loss" used={ruleStatus.dailyLoss.usedPercent} limit={ruleStatus.dailyLoss.limitPercent} />
          <RuleCard title="Total Loss" used={ruleStatus.totalLoss.usedPercent} limit={ruleStatus.totalLoss.limitPercent} />
          <RuleCard
            title="Profit Target"
            used={ruleStatus.profitTarget.currentProfitPercent}
            limit={ruleStatus.profitTarget.targetPercent}
            invert
          />
          <Card>
            <CardHeader>
              <CardTitle>Consistency Rule</CardTitle>
              {/* limitPercent >= 100 is the backend's "no consistency rule" sentinel
                  (see ruleSets.ts's NO_CONSISTENCY_RULE). */}
              {ruleStatus.consistency.limitPercent < 100 && (
                <Badge tone={ruleStatus.consistency.violated ? "danger" : "success"}>
                  {ruleStatus.consistency.violated ? "Violated" : "OK"}
                </Badge>
              )}
            </CardHeader>
            <p className="text-sm text-muted">
              {ruleStatus.consistency.limitPercent < 100 ? (
                <>
                  No single day may exceed {ruleStatus.consistency.limitPercent}% of total profit. Current best day:{" "}
                  {ruleStatus.consistency.bestDayShare.toFixed(1)}%.
                </>
              ) : (
                "This account has no consistency rule — no single day's profit is capped."
              )}
            </p>
          </Card>
        </div>
      )}

      {account && (
        <Card>
          <CardHeader>
            <CardTitle>Violation History</CardTitle>
          </CardHeader>
          {violationsError ? (
            <p className="text-sm text-danger">Couldn&apos;t load violation history ({violationsError}).</p>
          ) : (violations ?? []).length === 0 ? (
            <p className="text-sm text-muted-2">No rule violations recorded for this account.</p>
          ) : (
            <div className="space-y-3">
              {(violations ?? []).map((v) => (
                <div key={v._id} className="flex items-start gap-3 rounded-[var(--radius)] border border-surface-border bg-surface-2 p-3">
                  <AlertTriangle size={16} className={v.severity === "breach" ? "text-danger" : "text-warning"} />
                  <div className="flex-1">
                    <p className="text-sm font-medium text-foreground capitalize">{v.type.replace(/_/g, " ")}</p>
                    <p className="text-xs text-muted-2">{new Date(v.triggeredAt).toLocaleString()}</p>
                  </div>
                  <Badge tone={v.severity === "breach" ? "danger" : "warning"}>{v.severity}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function RuleCard({ title, used, limit, invert }: { title: string; used: number; limit: number; invert?: boolean }) {
  const ratio = (used / limit) * 100;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <span className="text-sm text-muted">
          {used.toFixed(2)}% / {limit}%
        </span>
      </CardHeader>
      <ProgressBar percent={ratio} tone={!invert && ratio > 80 ? "danger" : "accent"} />
    </Card>
  );
}
