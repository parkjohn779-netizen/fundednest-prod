"use client";

import { useState } from "react";
import { Target, LineChart, ShieldAlert, Wallet, Rocket } from "lucide-react";
import { useOnboardingStore } from "@/store/onboardingStore";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

const STEPS = [
  {
    icon: Rocket,
    title: "Welcome to FundedNest",
    body: "A quick tour of how the evaluation-to-payout path works — takes about 30 seconds.",
  },
  {
    icon: Target,
    title: "Pick a challenge, get funded",
    body: "Every plan shows its exact profit target, drawdown limits, and price up front on the Challenges page — no surprises after you've paid.",
  },
  {
    icon: LineChart,
    title: "Trade on live data",
    body: "The Trading Terminal runs on the same real-time forex, metals, and crypto feed that prices your account — what you see is what you trade at.",
  },
  {
    icon: ShieldAlert,
    title: "Track your rules in real time",
    body: "The Rule Tracker shows your daily loss and total loss numbers live, so you always know exactly how much room you have.",
  },
  {
    icon: Wallet,
    title: "Get paid",
    body: "5% of your account size stays in as a reserve — everything above that is yours to request, any time, straight to your bank or wallet.",
  },
] as const;

export function OnboardingTour() {
  const hasCompletedTour = useOnboardingStore((s) => s.hasCompletedTour);
  const complete = useOnboardingStore((s) => s.complete);
  const [step, setStep] = useState(0);

  if (hasCompletedTour) return null;

  const current = STEPS[step];
  const Icon = current.icon;
  const isLast = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-[var(--radius)] border border-surface-border bg-surface p-7">
        <span className="mb-5 flex h-12 w-12 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">
          <Icon size={22} />
        </span>
        <h2 className="text-lg font-semibold text-foreground">{current.title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{current.body}</p>

        <div className="mt-7 flex items-center justify-between">
          <div className="flex gap-1.5">
            {STEPS.map((_, i) => (
              <span key={i} className={cn("h-1.5 w-5 rounded-full transition-colors", i === step ? "bg-accent-a" : "bg-surface-3")} />
            ))}
          </div>
          <div className="flex gap-2">
            {!isLast && (
              <Button variant="ghost" size="sm" onClick={complete}>
                Skip
              </Button>
            )}
            <Button size="sm" onClick={() => (isLast ? complete() : setStep((s) => s + 1))}>
              {isLast ? "Get Started" : "Next"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
