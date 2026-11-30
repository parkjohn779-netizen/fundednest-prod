"use client";

import { useState } from "react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { OnboardingTour } from "./OnboardingTour";
import { AccountStatusBanner } from "./AccountStatusBanner";
import { EmailVerificationBanner } from "./EmailVerificationBanner";
import { useAccounts } from "@/hooks/useAccounts";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { accounts, selectedAccount } = useAccounts();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  return (
    <div className="min-h-screen bg-background print:bg-white">
      <OnboardingTour />
      <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} />
      <div className="lg:pl-64 print:pl-0">
        <Topbar accounts={accounts} onMenuClick={() => setMobileNavOpen(true)} />
        <main className="px-4 py-8 lg:px-8 print:p-0">
          <EmailVerificationBanner />
          <AccountStatusBanner account={selectedAccount} />
          {children}
        </main>
      </div>
    </div>
  );
}
