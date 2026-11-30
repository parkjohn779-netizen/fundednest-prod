"use client";

import { useState } from "react";
import { Card, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { confirmAction } from "@/store/confirmStore";
import { ShieldCheck } from "lucide-react";

interface SetupResponse {
  secret: string;
  qrCodeDataUrl: string;
}

type Stage = "idle" | "enrolling" | "backup-codes";

export function TwoFactorSettings({ enabled, onChange }: { enabled: boolean; onChange: () => void }) {
  const [stage, setStage] = useState<Stage>("idle");
  const [setup, setSetup] = useState<SetupResponse | null>(null);
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startEnrollment() {
    setError(null);
    setBusy(true);
    try {
      const data = await api.post<SetupResponse>("/auth/2fa/setup");
      setSetup(data);
      setStage("enrolling");
    } catch (err) {
      toast.error("Failed to start 2FA setup", err instanceof ApiError ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnrollment() {
    setError(null);
    setBusy(true);
    try {
      const data = await api.post<{ backupCodes: string[] }>("/auth/2fa/confirm", { token: code });
      setBackupCodes(data.backupCodes);
      setStage("backup-codes");
      onChange();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Invalid code");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    const passwordResult = await confirmAction({
      title: "Disable two-factor authentication?",
      description: "Your account will be protected by password only. Enter your current password to continue.",
      confirmLabel: "Continue",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Current password",
    });
    if (!passwordResult.confirmed || !passwordResult.reason) return;

    const codeResult = await confirmAction({
      title: "Confirm with your authenticator",
      description: "Enter your current 6-digit code, or one of your backup codes.",
      confirmLabel: "Disable 2FA",
      tone: "danger",
      requireReason: true,
      reasonLabel: "Verification code",
    });
    if (!codeResult.confirmed || !codeResult.reason) return;

    try {
      await api.post("/auth/2fa/disable", { password: passwordResult.reason, token: codeResult.reason });
      toast.success("Two-factor authentication disabled");
      onChange();
    } catch (err) {
      toast.error("Failed to disable 2FA", err instanceof ApiError ? err.message : undefined);
    }
  }

  function finish() {
    setStage("idle");
    setSetup(null);
    setCode("");
    setBackupCodes([]);
  }

  if (enabled && stage === "idle") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Two-Factor Authentication</CardTitle>
          <Badge tone="success">Enabled</Badge>
        </CardHeader>
        <p className="text-sm text-muted">Your account is protected with an authenticator app.</p>
        <Button variant="danger" size="sm" className="mt-4" onClick={disable}>
          Disable 2FA
        </Button>
      </Card>
    );
  }

  if (stage === "backup-codes") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Save Your Backup Codes</CardTitle>
        </CardHeader>
        <p className="text-sm text-muted">
          Each code can be used once if you lose access to your authenticator app. Store them somewhere safe — they
          won&apos;t be shown again.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-2 rounded-[var(--radius)] border border-surface-border bg-surface-2 p-4 font-mono text-sm sm:grid-cols-4">
          {backupCodes.map((c) => (
            <span key={c} className="text-foreground">
              {c}
            </span>
          ))}
        </div>
        <Button className="mt-5" onClick={finish}>
          I&apos;ve saved these codes
        </Button>
      </Card>
    );
  }

  if (stage === "enrolling" && setup) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Scan This QR Code</CardTitle>
        </CardHeader>
        <p className="text-sm text-muted">
          Scan with Google Authenticator, Authy, or any TOTP app. Can&apos;t scan?{" "}
          <span className="font-mono text-foreground">{setup.secret}</span>
        </p>
        <div className="mt-4 flex justify-center rounded-[var(--radius)] bg-white p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL, not an optimizable remote image */}
          <img src={setup.qrCodeDataUrl} alt="Two-factor authentication QR code" width={200} height={200} />
        </div>
        <div className="mt-5">
          <Label htmlFor="confirm-code">Enter the 6-digit code to confirm</Label>
          <Input id="confirm-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
        </div>
        {error && <p className="mt-2 text-sm text-danger">{error}</p>}
        <div className="mt-4 flex gap-3">
          <Button disabled={busy || code.length < 6} onClick={confirmEnrollment}>
            {busy ? "Verifying..." : "Confirm & Enable"}
          </Button>
          <Button variant="ghost" onClick={finish}>
            Cancel
          </Button>
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Two-Factor Authentication</CardTitle>
        <Badge tone="neutral">Disabled</Badge>
      </CardHeader>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">
          <ShieldCheck size={18} />
        </span>
        <p className="text-sm text-muted">Add an extra layer of security with an authenticator app.</p>
      </div>
      <Button className="mt-4" onClick={startEnrollment} disabled={busy}>
        {busy ? "Starting..." : "Enable 2FA"}
      </Button>
    </Card>
  );
}
