"use client";

import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";

export function EmailVerificationBanner() {
  const user = useAuthStore((s) => s.user);
  const [sending, setSending] = useState(false);

  if (!user || user.isEmailVerified !== false) return null;

  async function resend() {
    setSending(true);
    try {
      await api.post("/auth/resend-verification");
      toast.success("Verification email sent");
    } catch (err) {
      toast.error("Couldn't send the email", err instanceof ApiError ? err.message : undefined);
    } finally {
      setSending(false);
    }
  }

  return (
    <div role="status" className="mb-6 rounded-[var(--radius)] border border-surface-border bg-surface-2 px-3.5 py-2.5 text-sm text-muted">
      Verify your email address to be able to request payouts.{" "}
      <button onClick={resend} disabled={sending} className="font-medium text-accent-a hover:underline disabled:opacity-60">
        Resend the email
      </button>
    </div>
  );
}
