import { Container, SectionHeading } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { LinkButton } from "@/components/ui/Button";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { CheckCircle2, XCircle } from "lucide-react";

export const metadata = {
  title: "Challenge Plans — FundedNest",
  description: "Compare One Step, Two Step, and Instant Funding challenge rules side by side — profit targets, drawdown limits, and payout policy, all in one place. No consistency rule on One Step or Two Step.",
  alternates: { canonical: "/challenges" },
};

const BREADCRUMB_JSON_LD = breadcrumbJsonLd([{ name: "Challenge Plans", path: "/challenges" }]);

const plans = [
  {
    key: "two_step",
    name: "Two Step Challenge",
    tag: "Most Popular",
    description: "The classic two-phase evaluation. No consistency rule while you pass — just two profit targets and the loss limits.",
    rules: ["Phase 1 target: 8%", "Phase 2 target: 5%", "Daily loss: 3%", "Total loss: 6%", "Min. trading days: 5"],
  },
  {
    key: "one_step",
    name: "One Step Challenge",
    tag: "Fastest Path",
    description: "A single evaluation phase for traders who want to get funded faster with a slightly higher target.",
    rules: ["Profit target: 10%", "Daily loss: 3%", "Total loss: 6%", "Min. trading days: 5"],
  },
  {
    key: "instant_funding",
    name: "Instant Funding (Zero)",
    tag: "Skip Evaluation",
    description: "Get funded credentials immediately — no evaluation phase — under a stricter, tighter risk framework.",
    rules: ["No evaluation phase", "Daily loss: 3%", "Total loss: 6%", "Min. trading days: 8", "Consistency: 10% of profit / day"],
  },
];

const objectiveRows: { label: string; twoStep: string; oneStep: string; instant: string }[] = [
  { label: "Phase 1 profit target", twoStep: "8%", oneStep: "10%", instant: "—" },
  { label: "Phase 2 profit target", twoStep: "5%", oneStep: "—", instant: "—" },
  { label: "Maximum daily loss", twoStep: "3%", oneStep: "3%", instant: "3%" },
  { label: "Maximum total loss", twoStep: "6%", oneStep: "6%", instant: "6%" },
  { label: "Minimum trading days", twoStep: "5", oneStep: "5", instant: "8" },
  { label: "Consistency rule", twoStep: "Payouts only", oneStep: "Payouts only", instant: "10% of profit / day" },
  { label: "Profit split", twoStep: "Up to 90%", oneStep: "Up to 90%", instant: "Up to 90%" },
  { label: "Leverage", twoStep: "1:100 (crypto 1:2)", oneStep: "1:100 (crypto 1:2)", instant: "1:100 (crypto 1:2)" },
  { label: "Max open positions", twoStep: "10", oneStep: "10", instant: "10" },
  { label: "Weekend holding", twoStep: "Not allowed", oneStep: "Not allowed", instant: "Not allowed" },
  { label: "Time limit", twoStep: "None", oneStep: "None", instant: "None" },
  { label: "Scaling program", twoStep: "Yes", oneStep: "Yes", instant: "Yes" },
];

const rulesExplained = [
  {
    title: "Maximum Daily Loss",
    body: "Calculated from your account's equity at the start of the trading day (00:00 server time). If your equity falls below that threshold at any point during the day, the account is breached — closed positions don't reset the counter.",
  },
  {
    title: "Maximum Total Loss",
    body: "A static floor measured from your initial account balance. Unlike some firms that trail this limit upward with every new high, ours stays fixed at your starting balance, giving you a predictable worst case from day one.",
  },
  {
    title: "Minimum Trading Days",
    body: "A trading day counts once you have at least one open position during that calendar day. You can still hit your profit target early — you simply can't request funding or a payout until the minimum is met.",
  },
  {
    title: "Consistency Rule",
    body: "Passing an evaluation has no consistency rule. On accounts bought from November 2026, payouts do: no single profitable day may be more than 10% of the profit since your last payout. Instant Funding and Live accounts also apply it to each scaling cycle — a violation never breaches the account, but it does hold back that month's scale-up.",
  },
  {
    title: "Weekend & News Holding",
    body: "Standard accounts must close forex and metals positions before the weekly close — any still open at 20:45 UTC on Friday are closed automatically — and avoid opening new trades inside the news-restriction window around high-impact releases. VIP rule sets lift the news restriction — see your account's rule tracker for what applies to you.",
  },
  {
    title: "Minimum Holding Period",
    body: "On accounts purchased from August 2026 onward, a position must stay open for at least 2 minutes before you can close it manually. Your stop loss and take profit remain fully active during that window and can close the position at any time — the rule only restricts manual exits, so genuine trades are unaffected while ultra-short scalping of simulated fills is not possible. Accounts purchased earlier keep the rules they were bought under.",
  },
  {
    title: "Gold Exposure Cap",
    body: "On accounts purchased from August 2026 onward, XAU/USD exposure is capped at 2 lots — as a single order and as the combined total across simultaneous open and pending positions. Gold's per-lot dollar swing is far larger than any FX pair we offer, so it carries its own cap independent of your account's overall maximum lot size. All other symbols follow the account-level limit shown on your plan. Accounts purchased earlier keep the rules they were bought under.",
  },
  {
    title: "No Hedging",
    body: "On accounts purchased from August 2026 onward, you cannot hold opposite-direction positions in the same symbol at the same time — a buy and a sell in EUR/USD simultaneously, for example, including via pending orders. Close or cancel the existing position first; the platform rejects the conflicting order with a clear message. Different symbols are unaffected, and accounts purchased earlier keep the rules they were bought under.",
  },
  {
    title: "Fresh Account Each Stage",
    body: "Passing a phase issues a brand-new account for the next stage — new account number, new credentials, and a fresh balance at your full account size, with your passed account preserved read-only as an auditable track record. Evaluation profits are qualification results, not withdrawable funds: payouts come from profit made on the funded account itself. Every stage of your journey stays independently verifiable.",
  },
];

const symbols = [
  { symbol: "EUR/USD", name: "Euro / US Dollar", category: "Forex Major" },
  { symbol: "GBP/USD", name: "British Pound / US Dollar", category: "Forex Major" },
  { symbol: "USD/JPY", name: "US Dollar / Japanese Yen", category: "Forex Major" },
  { symbol: "USD/CHF", name: "US Dollar / Swiss Franc", category: "Forex Major" },
  { symbol: "AUD/USD", name: "Australian Dollar / US Dollar", category: "Forex Major" },
  { symbol: "USD/CAD", name: "US Dollar / Canadian Dollar", category: "Forex Major" },
  { symbol: "NZD/USD", name: "New Zealand Dollar / US Dollar", category: "Forex Major" },
  { symbol: "EUR/GBP", name: "Euro / British Pound", category: "Forex Cross" },
  { symbol: "EUR/JPY", name: "Euro / Japanese Yen", category: "Forex Cross" },
  { symbol: "EUR/CHF", name: "Euro / Swiss Franc", category: "Forex Cross" },
  { symbol: "EUR/AUD", name: "Euro / Australian Dollar", category: "Forex Cross" },
  { symbol: "EUR/CAD", name: "Euro / Canadian Dollar", category: "Forex Cross" },
  { symbol: "EUR/NZD", name: "Euro / New Zealand Dollar", category: "Forex Cross" },
  { symbol: "GBP/JPY", name: "British Pound / Japanese Yen", category: "Forex Cross" },
  { symbol: "GBP/AUD", name: "British Pound / Australian Dollar", category: "Forex Cross" },
  { symbol: "GBP/CAD", name: "British Pound / Canadian Dollar", category: "Forex Cross" },
  { symbol: "GBP/CHF", name: "British Pound / Swiss Franc", category: "Forex Cross" },
  { symbol: "AUD/JPY", name: "Australian Dollar / Japanese Yen", category: "Forex Cross" },
  { symbol: "AUD/CAD", name: "Australian Dollar / Canadian Dollar", category: "Forex Cross" },
  { symbol: "AUD/NZD", name: "Australian Dollar / New Zealand Dollar", category: "Forex Cross" },
  { symbol: "CAD/JPY", name: "Canadian Dollar / Japanese Yen", category: "Forex Cross" },
  { symbol: "CHF/JPY", name: "Swiss Franc / Japanese Yen", category: "Forex Cross" },
  { symbol: "NZD/JPY", name: "New Zealand Dollar / Japanese Yen", category: "Forex Cross" },
  { symbol: "XAU/USD", name: "Gold / US Dollar", category: "Metal" },
  { symbol: "XAG/USD", name: "Silver / US Dollar", category: "Metal" },
  { symbol: "BTC/USD", name: "Bitcoin / US Dollar", category: "Crypto" },
  { symbol: "ETH/USD", name: "Ethereum / US Dollar", category: "Crypto" },
  { symbol: "SOL/USD", name: "Solana / US Dollar", category: "Crypto" },
  { symbol: "XRP/USD", name: "Ripple / US Dollar", category: "Crypto" },
  { symbol: "ADA/USD", name: "Cardano / US Dollar", category: "Crypto" },
  { symbol: "LTC/USD", name: "Litecoin / US Dollar", category: "Crypto" },
];

export default function ChallengesPage() {
  return (
    <div className="py-20">
      <JsonLd data={BREADCRUMB_JSON_LD} />
      <Container>
        <SectionHeading level="h1" eyebrow="Challenge Plans" title="Pick The Path That Fits Your Style" />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {plans.map((plan) => (
            <Card key={plan.key} className="flex flex-col">
              <Badge tone="accent" className="w-fit">{plan.tag}</Badge>
              <h3 className="mt-4 text-lg font-semibold text-foreground">{plan.name}</h3>
              <p className="mt-2 text-sm text-muted">{plan.description}</p>
              <ul className="mt-5 flex-1 space-y-2 text-sm text-muted">
                {plan.rules.map((r) => (
                  <li key={r} className="flex items-center gap-2">
                    <span className="h-1 w-1 rounded-full bg-accent-a" />
                    {r}
                  </li>
                ))}
              </ul>
              <LinkButton href="/pricing" className="mt-6 w-full" variant="secondary">
                See Pricing
              </LinkButton>
            </Card>
          ))}
        </div>
      </Container>

      <Container className="mt-24">
        <SectionHeading
          eyebrow="Side By Side"
          title="Trading Objectives, In Full"
          subtitle="Every parameter that governs an evaluation and funded account, so there's nothing to discover after you've already paid."
        />
        <div className="overflow-x-auto rounded-[var(--radius)] border border-surface-border">
          <table className="w-full min-w-[640px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-surface-border bg-surface-2 text-left text-xs uppercase tracking-wide text-muted-2">
                <th className="sticky left-0 z-10 border-r border-surface-border-strong bg-surface-2 px-5 py-4 font-semibold">Objective</th>
                <th className="px-5 py-4 font-semibold">Two Step</th>
                <th className="px-5 py-4 font-semibold">One Step</th>
                <th className="px-5 py-4 font-semibold">Instant Funding</th>
              </tr>
            </thead>
            <tbody>
              {objectiveRows.map((row, i) => (
                <tr key={row.label} className={i % 2 === 0 ? "bg-surface" : "bg-surface/40"}>
                  {/* Always solid bg-surface here, not the row's own zebra class -
                      `bg-surface/40` is translucent, so on odd rows the scrolled-
                      past columns would show through underneath a sticky cell.
                      The label rail reads as its own frozen panel instead, which
                      is fine - it's a common look for sticky columns. */}
                  <td className="sticky left-0 z-10 border-r border-surface-border-strong bg-surface px-5 py-3.5 font-medium text-foreground">{row.label}</td>
                  <td className="px-5 py-3.5 text-muted">{row.twoStep}</td>
                  <td className="px-5 py-3.5 text-muted">{row.oneStep}</td>
                  <td className="px-5 py-3.5 text-muted">{row.instant}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-center text-xs text-muted-2 sm:hidden">Scroll to compare →</p>
      </Container>

      <Container className="mt-24">
        <SectionHeading eyebrow="Rule Book" title="What Each Rule Actually Means" center={false} />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {rulesExplained.map((r) => (
            <Card key={r.title}>
              <h3 className="text-base font-semibold text-foreground">{r.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{r.body}</p>
            </Card>
          ))}
        </div>
      </Container>

      <Container className="mt-24">
        <SectionHeading
          eyebrow="Markets"
          title="Trade The Instruments You Already Know"
          subtitle="Live, real-time pricing across 23 forex pairs, gold, silver, and 6 cryptocurrencies — the same feed that powers the terminal's charts."
        />
        <div className="overflow-x-auto rounded-[var(--radius)] border border-surface-border">
          <table className="w-full min-w-[480px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-surface-border bg-surface-2 text-left text-xs uppercase tracking-wide text-muted-2">
                <th className="sticky left-0 z-10 border-r border-surface-border-strong bg-surface-2 px-5 py-4 font-semibold">Symbol</th>
                <th className="px-5 py-4 font-semibold">Instrument</th>
                <th className="px-5 py-4 font-semibold">Category</th>
              </tr>
            </thead>
            <tbody>
              {symbols.map((s, i) => (
                <tr key={s.symbol} className={i % 2 === 0 ? "bg-surface" : "bg-surface/40"}>
                  <td className="sticky left-0 z-10 border-r border-surface-border-strong bg-surface px-5 py-3.5 font-mono font-semibold text-foreground">{s.symbol}</td>
                  <td className="px-5 py-3.5 text-muted">{s.name}</td>
                  <td className="px-5 py-3.5">
                    <Badge tone="neutral">{s.category}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-center text-xs text-muted-2 sm:hidden">Scroll to compare →</p>
      </Container>

      <Container className="mt-24">
        <SectionHeading eyebrow="Payouts" title="How Withdrawals Work" center={false} />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card>
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <CheckCircle2 size={18} className="text-success" /> What&apos;s Payable
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              5% of your account&apos;s starting balance stays in the account as a standing reserve. Everything you earn
              above that reserve — up to your profit split — is yours to request, any time you have an eligible funded
              account.
            </p>
          </Card>
          <Card>
            <h3 className="flex items-center gap-2 text-base font-semibold text-foreground">
              <XCircle size={18} className="text-danger" /> How It&apos;s Paid
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Request a payout from your dashboard with your bank account details or a crypto wallet address. Our team
              reviews and transfers it directly — no third-party payout processor, no waiting on a batch cycle.
            </p>
          </Card>
        </div>
      </Container>
    </div>
  );
}
