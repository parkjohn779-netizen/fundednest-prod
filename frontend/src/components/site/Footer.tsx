import Link from "next/link";
import { Logo } from "./Logo";
import { Container } from "@/components/ui/Container";

const columns = [
  {
    title: "Product",
    links: [
      { href: "/challenges", label: "Challenge Models" },
      { href: "/pricing", label: "Pricing" },
      { href: "/how-it-works", label: "How It Works" },
      { href: "/payouts", label: "Verified Payouts" },
      { href: "/verify", label: "Verify a Certificate" },
    ],
  },
  {
    title: "Resources",
    links: [
      { href: "/education", label: "Learn" },
      { href: "/faq", label: "FAQ" },
      { href: "/support", label: "Support" },
      { href: "/status", label: "Platform Status" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/trust", label: "Trust & Security" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/refund-policy", label: "No-Refund Policy" },
      { href: "/risk-disclosure", label: "Risk Disclosure" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-white/[0.06] bg-[#080b14]/80 pt-16 pb-10">
      <Container>
        <div className="grid grid-cols-2 gap-10 md:grid-cols-5">
          <div className="col-span-2">
            <Logo />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-muted">
              Simulated trading evaluations for forex, metals and crypto traders. Pass the challenge, trade a simulated
              funded account, and keep up to 90% of the profit.
            </p>
          </div>
          {columns.map((col) => (
            <div key={col.title}>
              <h4 className="mb-4 text-xs font-semibold uppercase tracking-[0.12em] text-slate-300">{col.title}</h4>
              <ul className="space-y-2.5">
                {col.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="text-sm text-muted transition-colors hover:text-white">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-14 border-t border-white/[0.06] pt-8 text-xs leading-relaxed text-muted-2">
          <p className="max-w-5xl">
            <span className="font-semibold text-slate-400">Simulated trading.</span> FundedNest accounts, evaluation and
            funded alike, run in a simulated environment on real-time market prices; no order is routed to a live broker
            or exchange. Nothing on this site is investment advice or a solicitation to buy, sell or trade any financial
            instrument. Trading carries risk and most evaluations do not pass.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <p>© {new Date().getFullYear()} FundedNest. All rights reserved.</p>
            <div className="flex gap-5">
              <Link href="/terms" className="hover:text-white">Terms</Link>
              <Link href="/privacy" className="hover:text-white">Privacy</Link>
              <Link href="/risk-disclosure" className="hover:text-white">Risk Disclosure</Link>
            </div>
          </div>
        </div>
      </Container>
    </footer>
  );
}
