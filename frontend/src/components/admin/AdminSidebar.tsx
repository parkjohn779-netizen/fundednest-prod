"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  Wallet2,
  ShieldAlert,
  BadgeDollarSign,
  Target,
  ShieldQuestion,
  Radio,
  BarChart3,
  Bell,
  Settings,
  LogOut,
  Receipt,
  Ticket,
  Gift,
  History,
  AlertTriangle,
  Mail,
  MessageSquare,
  X,
  IdCard,
} from "lucide-react";
import { Logo } from "@/components/site/Logo";
import { cn } from "@/lib/cn";
import { logout } from "@/lib/api";
import { useAuthStore } from "@/store/authStore";

const navItems = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/traders", label: "Traders", icon: Users },
  { href: "/admin/accounts", label: "Accounts", icon: Wallet2 },
  { href: "/admin/trade-history", label: "Trade History", icon: History },
  { href: "/admin/risk-engine", label: "Risk Engine", icon: ShieldAlert },
  { href: "/admin/rule-breaches", label: "Rule Breaches", icon: AlertTriangle },
  { href: "/admin/payouts", label: "Payouts", icon: BadgeDollarSign },
  { href: "/admin/kyc", label: "Identity Checks", icon: IdCard },
  { href: "/admin/payments", label: "Payments", icon: Receipt },
  { href: "/admin/coupons", label: "Coupons", icon: Ticket },
  { href: "/admin/referrals", label: "Referrals", icon: Gift },
  { href: "/admin/revenue", label: "Revenue", icon: BarChart3 },
  { href: "/admin/economics", label: "Economics", icon: BadgeDollarSign },
  { href: "/admin/challenges", label: "Challenges", icon: Target },
  { href: "/admin/fraud-detection", label: "Fraud Detection", icon: ShieldQuestion },
  { href: "/admin/support", label: "Support Tickets", icon: MessageSquare },
  { href: "/admin/broker-liquidity", label: "Broker/Liquidity", icon: Radio },
  { href: "/admin/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/admin/contact", label: "Contact Messages", icon: Mail },
  { href: "/admin/notifications", label: "Notifications", icon: Bell },
  { href: "/admin/settings", label: "Settings", icon: Settings },
];

// Mirrors the role lists on the backend routes. The backend is what enforces
// them; this just stops staff being offered pages that answer 403.
const RISK_MANAGER_PAGES = new Set([
  "/admin",
  "/admin/risk-engine",
  "/admin/rule-breaches",
  "/admin/payouts",
  "/admin/kyc",
  "/admin/fraud-detection",
  "/admin/support",
  "/admin/contact",
  "/admin/notifications",
]);
const SUPPORT_PAGES = new Set(["/admin", "/admin/traders", "/admin/notifications"]);

function pagesFor(role: string | undefined) {
  if (role === "risk_manager") return navItems.filter((item) => RISK_MANAGER_PAGES.has(item.href));
  if (role === "support") return navItems.filter((item) => SUPPORT_PAGES.has(item.href));
  return navItems;
}

interface AdminSidebarProps {
  mobileOpen?: boolean;
  onClose?: () => void;
}

export function AdminSidebar({ mobileOpen = false, onClose }: AdminSidebarProps) {
  const pathname = usePathname();
  const role = useAuthStore((s) => s.user?.role);
  const router = useRouter();

  const nav = (
    <>
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {pagesFor(role).map((item) => {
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
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-white/[0.06] bg-[#0a0e18] lg:flex">
        <div className="flex items-center gap-2 px-6 py-6">
          <Logo priority />
          <span className="rounded-full bg-danger/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-danger">Admin</span>
        </div>
        {nav}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/60" onClick={onClose} />
          <aside className="animate-fade-in-up absolute inset-y-0 left-0 flex w-72 flex-col border-r border-white/[0.06] bg-[#0a0e18]">
            <div className="flex items-center justify-between gap-2 px-6 py-6">
              <div className="flex items-center gap-2">
                <Logo priority />
                <span className="rounded-full bg-danger/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-danger">Admin</span>
              </div>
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
