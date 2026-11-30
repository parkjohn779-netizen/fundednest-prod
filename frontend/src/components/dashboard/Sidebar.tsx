"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Target,
  LineChart,
  ShieldAlert,
  History,
  Wallet,
  Trophy,
  Award,
  CreditCard,
  User,
  LifeBuoy,
  LogOut,
  KeyRound,
  BadgeCheck,
  Gift,
  X,
} from "lucide-react";
import { Logo } from "@/components/site/Logo";
import { cn } from "@/lib/cn";
import { logout } from "@/lib/api";

const navItems = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/challenges", label: "Challenges", icon: Target },
  { href: "/dashboard/terminal", label: "Trading Terminal", icon: LineChart },
  { href: "/dashboard/rule-tracker", label: "Rule Tracker", icon: ShieldAlert },
  { href: "/dashboard/trade-history", label: "Trade History", icon: History },
  { href: "/dashboard/payouts", label: "Payouts", icon: Wallet },
  { href: "/dashboard/leaderboard", label: "Leaderboard", icon: Trophy },
  { href: "/dashboard/certificates", label: "Certificates", icon: Award },
  { href: "/dashboard/billing", label: "Billing", icon: CreditCard },
  { href: "/dashboard/api-keys", label: "API Keys", icon: KeyRound },
  { href: "/dashboard/referrals", label: "Referrals", icon: Gift },
  { href: "/dashboard/verification", label: "Verification", icon: BadgeCheck },
  { href: "/dashboard/profile", label: "Profile", icon: User },
  { href: "/dashboard/support", label: "Support", icon: LifeBuoy },
];

interface SidebarProps {
  mobileOpen?: boolean;
  onClose?: () => void;
}

export function Sidebar({ mobileOpen = false, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();

  const nav = (
    <>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {navItems.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onClose}
              aria-current={active ? "page" : undefined}
              className={cn(
                "relative flex items-center gap-3 rounded-[var(--radius)] px-3 py-2.5 text-[13px] font-medium transition-all",
                active
                  ? "bg-[#1e1b4b] text-white shadow-[inset_2px_0_0_#818cf8]"
                  : "text-muted hover:bg-white/[0.04] hover:text-white",
              )}
            >
              <Icon size={18} className={active ? "text-accent-b" : undefined} />
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-white/[0.06] p-3">
        <button
          onClick={async () => {
            await logout();
            router.replace("/login");
          }}
          className="flex w-full items-center gap-3 rounded-[var(--radius)] px-3 py-2.5 text-[13px] font-medium text-muted transition-colors hover:bg-danger/10 hover:text-danger"
        >
          <LogOut size={18} />
          Log out
        </button>
      </div>
    </>
  );

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-white/[0.06] bg-[#0a0e18] lg:flex print:hidden">
        <div className="px-6 py-6">
          <Logo priority />
        </div>
        {nav}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={onClose} />
          <aside className="animate-fade-in-up absolute inset-y-0 left-0 flex w-72 flex-col border-r border-white/[0.06] bg-[#0a0e18]">
            <div className="flex items-center justify-between px-6 py-6">
              <Logo priority />
              <button onClick={onClose} className="text-muted hover:text-foreground" aria-label="Close menu">
                <X size={20} />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      )}
    </>
  );
}
