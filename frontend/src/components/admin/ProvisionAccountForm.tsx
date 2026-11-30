"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { Input, Label, Select } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { api, ApiError } from "@/lib/api";

interface ProvisionFormValues {
  fullName: string;
  email: string;
  mobile?: string;
  country?: string;
  address?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  accountKind: string;
  accountSize: number;
  ruleSetKey: string;
  initialBalance?: number;
  leverage: number;
  profitSplit: number;
  profitTargetPhase1?: number;
  profitTargetPhase2?: number;
  dailyLossPercent?: number;
  totalLossPercent?: number;
  minTradingDays?: number;
  consistencyRulePercent?: number;
  maxPositions?: number;
  maxLotSize?: number;
  newsTradingAllowed: boolean;
  weekendHoldingAllowed: boolean;
  scalingEnabled: boolean;
  resetAllowed: boolean;
  lossProtection: boolean;
  fastTrack: boolean;
  isGift: boolean;
  adminNotes?: string;
}

export function ProvisionAccountForm({ onCreated }: { onCreated: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const { register, handleSubmit, formState } = useForm<ProvisionFormValues>({
    defaultValues: {
      accountKind: "two_step",
      accountSize: 10000,
      ruleSetKey: "standard",
      leverage: 100,
      profitSplit: 80,
      newsTradingAllowed: false,
      weekendHoldingAllowed: false,
      scalingEnabled: true,
      resetAllowed: true,
      lossProtection: false,
      fastTrack: false,
      isGift: false,
    },
  });

  async function onSubmit(values: ProvisionFormValues) {
    setError(null);
    setSuccess(null);
    try {
      const payload = {
        ...values,
        accountSize: Number(values.accountSize),
        leverage: Number(values.leverage),
        profitSplit: Number(values.profitSplit),
        initialBalance: values.initialBalance ? Number(values.initialBalance) : undefined,
        profitTargetPhase1: values.profitTargetPhase1 ? Number(values.profitTargetPhase1) : undefined,
        profitTargetPhase2: values.profitTargetPhase2 ? Number(values.profitTargetPhase2) : undefined,
        dailyLossPercent: values.dailyLossPercent ? Number(values.dailyLossPercent) : undefined,
        totalLossPercent: values.totalLossPercent ? Number(values.totalLossPercent) : undefined,
        minTradingDays: values.minTradingDays ? Number(values.minTradingDays) : undefined,
        consistencyRulePercent: values.consistencyRulePercent ? Number(values.consistencyRulePercent) : undefined,
        maxPositions: values.maxPositions ? Number(values.maxPositions) : undefined,
        maxLotSize: values.maxLotSize ? Number(values.maxLotSize) : undefined,
      };
      const result = await api.post<{ accountNumber: string }>("/accounts/admin/provision", payload);
      setSuccess(`Account ${result.accountNumber} created and credentials emailed.`);
      onCreated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create account");
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <fieldset className="space-y-4">
        <legend className="mb-2 text-xs font-semibold uppercase text-muted-2">Trader Details</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="fullName">Full Name</Label>
            <Input id="fullName" {...register("fullName", { required: true })} />
          </div>
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" {...register("email", { required: true })} />
          </div>
          <div>
            <Label htmlFor="mobile">Mobile</Label>
            <Input id="mobile" {...register("mobile")} />
          </div>
          <div>
            <Label htmlFor="country">Country</Label>
            <Input id="country" {...register("country")} />
          </div>
          <div>
            <Label htmlFor="address">Address</Label>
            <Input id="address" {...register("address")} />
          </div>
          <div>
            <Label htmlFor="city">City</Label>
            <Input id="city" {...register("city")} />
          </div>
          <div>
            <Label htmlFor="state">State</Label>
            <Input id="state" {...register("state")} />
          </div>
          <div>
            <Label htmlFor="postalCode">Postal Code</Label>
            <Input id="postalCode" {...register("postalCode")} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-2 text-xs font-semibold uppercase text-muted-2">Account Configuration</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="accountKind">Account Type</Label>
            <Select id="accountKind" {...register("accountKind")}>
              <option value="one_step">One Step</option>
              <option value="two_step">Two Step</option>
              <option value="instant_funding">Instant Funding</option>
              <option value="demo">Demo</option>
              <option value="live">Live</option>
              <option value="sponsored">Sponsored</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="accountSize">Account Size ($)</Label>
            <Select id="accountSize" {...register("accountSize")}>
              <option value={5000}>5,000</option>
              <option value={10000}>10,000</option>
              <option value={25000}>25,000</option>
              <option value={50000}>50,000</option>
              <option value={100000}>100,000</option>
              <option value={200000}>200,000</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="ruleSetKey">Rule Set</Label>
            <Select id="ruleSetKey" {...register("ruleSetKey")}>
              <option value="standard">Standard</option>
              <option value="aggressive">Aggressive</option>
              <option value="vip">VIP</option>
              <option value="custom">Custom</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="initialBalance">Initial Balance (override)</Label>
            <Input id="initialBalance" type="number" {...register("initialBalance")} />
          </div>
          <div>
            <Label htmlFor="leverage">Leverage (1:X)</Label>
            <Input id="leverage" type="number" step="1" {...register("leverage")} />
          </div>
          <div>
            <Label htmlFor="profitSplit">Profit Split (%)</Label>
            <Input id="profitSplit" type="number" {...register("profitSplit")} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-2 text-xs font-semibold uppercase text-muted-2">Rule Overrides (optional)</legend>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <Label htmlFor="profitTargetPhase1">Profit Target Phase 1 (%)</Label>
            <Input id="profitTargetPhase1" type="number" {...register("profitTargetPhase1")} />
          </div>
          <div>
            <Label htmlFor="profitTargetPhase2">Profit Target Phase 2 (%)</Label>
            <Input id="profitTargetPhase2" type="number" {...register("profitTargetPhase2")} />
          </div>
          <div>
            <Label htmlFor="dailyLossPercent">Daily Drawdown (%)</Label>
            <Input id="dailyLossPercent" type="number" {...register("dailyLossPercent")} />
          </div>
          <div>
            <Label htmlFor="totalLossPercent">Total Drawdown (%)</Label>
            <Input id="totalLossPercent" type="number" {...register("totalLossPercent")} />
          </div>
          <div>
            <Label htmlFor="minTradingDays">Min Trading Days</Label>
            <Input id="minTradingDays" type="number" step="1" {...register("minTradingDays")} />
          </div>
          <div>
            <Label htmlFor="consistencyRulePercent">Consistency Rule (%)</Label>
            <Input id="consistencyRulePercent" type="number" {...register("consistencyRulePercent")} />
          </div>
          <div>
            <Label htmlFor="maxPositions">Max Positions</Label>
            <Input id="maxPositions" type="number" step="1" {...register("maxPositions")} />
          </div>
          <div>
            <Label htmlFor="maxLotSize">Max Lot Size</Label>
            <Input id="maxLotSize" type="number" step="0.01" {...register("maxLotSize")} />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-xs font-semibold uppercase text-muted-2">Flags</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ["newsTradingAllowed", "News Trading Allowed"],
              ["weekendHoldingAllowed", "Weekend Holding Allowed"],
              ["scalingEnabled", "Scaling Enabled"],
              ["resetAllowed", "Reset Allowed"],
              ["lossProtection", "Loss Protection"],
              ["fastTrack", "Fast Track"],
              ["isGift", "Gift Account (no charge)"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" {...register(key)} className="h-4 w-4 rounded border-surface-border" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <Label htmlFor="adminNotes">Admin Notes (internal)</Label>
        <Input id="adminNotes" {...register("adminNotes")} />
      </div>

      {error && <p className="text-sm text-danger">{error}</p>}
      {success && <p className="text-sm text-success">{success}</p>}

      <Button type="submit" className="w-full" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? "Creating..." : "Create Account"}
      </Button>
    </form>
  );
}
