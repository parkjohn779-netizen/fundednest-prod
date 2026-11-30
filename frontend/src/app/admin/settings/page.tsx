"use client";

import { useState } from "react";
import { useFetch } from "@/hooks/useFetch";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Input, Label } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { sanitizeDecimal } from "@/lib/numericInput";

interface SystemSetting {
  _id: string;
  key: string;
  value: Record<string, number>;
  description?: string;
}

// Mirrors backend/src/modules/payments/addonPricing.ts's DEFAULT_ADDON_PRICES_USD -
// rendered even when the setting has never been saved (or was saved with a
// missing/cleared key), so this page always shows a complete, editable form
// instead of silently rendering zero inputs with no way back to one.
const ADDON_PURPOSES: { key: string; defaultValue: number }[] = [
  { key: "reset_purchase", defaultValue: 15 },
  { key: "loss_protection", defaultValue: 10 },
  { key: "fast_track", defaultValue: 20 },
];

export default function AdminSettingsPage() {
  const { data, reload } = useFetch<SystemSetting[]>("/settings");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const addonSetting = data?.find((s) => s.key === "payments.addon_prices_usd");
  const [values, setValues] = useState<Record<string, string>>({});

  function currentValue(key: string, defaultValue: number): string {
    if (values[key] !== undefined) return values[key];
    const stored = addonSetting?.value?.[key];
    return String(typeof stored === "number" && stored > 0 ? stored : defaultValue);
  }

  async function save() {
    setError(null);

    const merged: Record<string, number> = { ...addonSetting?.value };
    for (const { key, defaultValue } of ADDON_PURPOSES) {
      const raw = currentValue(key, defaultValue);
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        setError(`${key.replace(/_/g, " ")} must be a price greater than 0`);
        return;
      }
      merged[key] = parsed;
    }

    setSaving(true);
    try {
      await api.put(`/settings/payments.addon_prices_usd`, { value: merged, description: addonSetting?.description });
      toast.success("Settings saved");
      setValues({});
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-foreground">Settings</h1>

      <Card>
        <CardHeader>
          <CardTitle>Add-on Pricing (USD)</CardTitle>
        </CardHeader>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {ADDON_PURPOSES.map(({ key, defaultValue }) => (
            <div key={key}>
              <Label htmlFor={key}>{key.replace(/_/g, " ")}</Label>
              <Input
                id={key}
                type="text"
                inputMode="decimal"
                value={currentValue(key, defaultValue)}
                onChange={(e) => setValues((v) => ({ ...v, [key]: sanitizeDecimal(e.target.value) }))}
              />
            </div>
          ))}
        </div>
        {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        <Button className="mt-6" onClick={save} disabled={saving}>
          {saving ? "Saving..." : "Save Settings"}
        </Button>
      </Card>
    </div>
  );
}
