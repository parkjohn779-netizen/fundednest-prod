import { Container, SectionHeading } from "@/components/ui/Container";
import { HowItWorksSteps } from "@/components/site/HowItWorksSteps";
import { LinkButton } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { Radio, ShieldCheck, Wallet } from "lucide-react";

export const metadata = {
  title: "How It Works — FundedNest",
  description: "From evaluation to funded account: how FundedNest' rule engine, live market data, and payout process work, step by step.",
  alternates: { canonical: "/how-it-works" },
};

const BREADCRUMB_JSON_LD = breadcrumbJsonLd([{ name: "How It Works", path: "/how-it-works" }]);

const technology = [
  {
    icon: <Radio size={20} />,
    title: "Live Market Data",
    body: "Every price on your chart and every order fill comes from the same real-time forex, metals, and crypto feed — nothing is delayed or simulated pricing.",
  },
  {
    icon: <ShieldCheck size={20} />,
    title: "Internally Risk-Managed Capital",
    body: "Your evaluation and funded account trade against our own capital under a rules-based risk framework, not a live broker connection — which is exactly what lets us offer instant funding, no time limits, and flexible rule sets that a real-money broker relationship couldn't.",
  },
  {
    icon: <Wallet size={20} />,
    title: "Direct, Manual Payouts",
    body: "When you request a payout, a person on our finance team reviews and sends it straight to your bank account or wallet — no payment processor taking a cut or adding delay.",
  },
];

const phases = [
  {
    title: "Phase 1 — Two Step Evaluation",
    target: "8% profit target",
    detail: "Trade with the daily loss (3%), total loss (6%), and minimum 5 trading days rules in place — no consistency rule to manage.",
  },
  {
    title: "Phase 2 — Verification",
    target: "5% profit target",
    detail: "A lighter second target confirms you can repeat it before funding. Same daily/total loss limits apply.",
  },
  {
    title: "Funded Stage",
    target: "No further target",
    detail: "Trade the funded account, request payouts on profits, and scale up with consistent performance.",
  },
];

export default function HowItWorksPage() {
  return (
    <div className="py-20">
      <JsonLd data={BREADCRUMB_JSON_LD} />
      <Container>
        <SectionHeading
          level="h1"
          eyebrow="How It Works"
          title="A Transparent Path To Funding"
          subtitle="No hidden clauses. Every rule is documented and enforced automatically by our rule engine."
        />
      </Container>

      <HowItWorksSteps />

      <Container className="mt-4">
        <SectionHeading eyebrow="Two Step Challenge" title="Phase-By-Phase Breakdown" center={false} />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {phases.map((p) => (
            <Card key={p.title}>
              <h3 className="text-base font-semibold text-foreground">{p.title}</h3>
              <p className="mt-1 text-2xl font-extrabold text-accent-a">{p.target}</p>
              <p className="mt-3 text-sm text-muted">{p.detail}</p>
            </Card>
          ))}
        </div>

      </Container>

      <Container className="mt-24">
        <SectionHeading eyebrow="Under The Hood" title="How We're Able To Offer This" center={false} />
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {technology.map((t) => (
            <Card key={t.title}>
              <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">{t.icon}</span>
              <h3 className="text-base font-semibold text-foreground">{t.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{t.body}</p>
            </Card>
          ))}
        </div>

        <div className="mt-14 flex justify-center">
          <LinkButton href="/pricing" size="lg">
            View Challenge Pricing
          </LinkButton>
        </div>
      </Container>
    </div>
  );
}
