import { Container, SectionHeading } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { LinkButton } from "@/components/ui/Button";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { LineChart, ShieldCheck, Award, Radio } from "lucide-react";

export const metadata = {
  title: "About — FundedNest",
  description: "Why FundedNest exists, what we built differently, and how the evaluation-to-payout path actually works.",
  alternates: { canonical: "/about" },
};

const BREADCRUMB_JSON_LD = breadcrumbJsonLd([{ name: "About", path: "/about" }]);

const BUILT_DIFFERENTLY = [
  {
    icon: <Radio size={20} />,
    title: "A real trading terminal, not a third-party login",
    body: "Most evaluation platforms hand you an MT4/MT5 login and stop there. FundedNest built its own in-browser terminal on TradingView's Advanced Charts, wired to the same real-time feed that fills your orders — trailing stops, partial closes, and live P/L included.",
  },
  {
    icon: <ShieldCheck size={20} />,
    title: "Rules you can watch in real time, not discover after a breach",
    body: "Daily loss and total loss limits are computed on every price tick and shown on your Rule Tracker before you ever get close to them — not reconstructed after the fact from a support ticket.",
  },
  {
    icon: <Award size={20} />,
    title: "Certificates a stranger can actually verify",
    body: "Every funded-trader certificate carries a unique ID checkable at fundednest.in/verify — the claim lives on our server, not just on a PDF someone could edit.",
  },
  {
    icon: <LineChart size={20} />,
    title: "A scaling plan that actually runs",
    body: "Grow your funded account with a clean month — no violations, sufficient realized growth — and the program automatically increases your account size and profit split. It's evaluated the same way every rule limit is: in code, not by request.",
  },
];

export default function AboutPage() {
  return (
    <div className="py-20">
      <JsonLd data={BREADCRUMB_JSON_LD} />
      <Container className="max-w-3xl">
        <SectionHeading level="h1" eyebrow="About" title="Why FundedNest Exists" center={false} />
        <p className="mt-4 text-sm leading-relaxed text-muted">
          Prop trading evaluations have a trust problem: opaque rules, payout screenshots nobody can verify, and platforms that
          quietly lean on delayed or simulated pricing while calling it &quot;live.&quot; FundedNest was built to remove every
          place that trust gap can hide — publish the exact numbers, run the rules in real time in front of the trader, and make
          the parts that matter (certificates, payouts, market data) independently checkable rather than taken on faith.
        </p>
      </Container>

      <Container className="mt-16 max-w-3xl">
        <SectionHeading eyebrow="What's Different" title="Built Differently, On Purpose" center={false} />
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2">
          {BUILT_DIFFERENTLY.map((item) => (
            <Card key={item.title}>
              <div className="flex h-10 w-10 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">{item.icon}</div>
              <h3 className="mt-4 text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="mt-2 text-sm text-muted">{item.body}</p>
            </Card>
          ))}
        </div>
      </Container>


      <Container className="mt-16 max-w-3xl text-center">
        <LinkButton href="/pricing" size="lg">
          Start a Challenge
        </LinkButton>
      </Container>
    </div>
  );
}
