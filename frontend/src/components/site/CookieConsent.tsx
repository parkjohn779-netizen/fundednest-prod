"use client";

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { setConsent, useConsent } from "@/lib/consent";

export function CookieConsent() {
  if (useConsent() !== null) return null;

  return (
    <div
      role="region"
      aria-label="Cookie choices"
      className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-xl flex-col gap-3 rounded-[var(--radius)] border border-surface-border bg-surface p-4 sm:flex-row sm:items-center"
    >
      <p className="flex-1 text-[13px] text-muted">
        We&apos;d like to use analytics and advertising cookies to improve the site. See our{" "}
        <Link href="/privacy" className="text-accent-a hover:underline">
          Privacy Policy
        </Link>
        .
      </p>
      <div className="flex shrink-0 gap-2">
        <Button size="sm" variant="secondary" onClick={() => setConsent("denied")}>
          Decline
        </Button>
        <Button size="sm" onClick={() => setConsent("granted")}>
          Accept
        </Button>
      </div>
    </div>
  );
}
