import { Suspense } from "react";
import Link from "next/link";
import { MetaPixel } from "@/components/analytics/MetaPixel";
import { Container } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { LinkButton } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";
import { Logo } from "@/components/site/Logo";
import { HeroPanel } from "@/components/site/HeroPanel";
import { HeroBackground } from "@/components/site/HeroBackground";
import { PayoutTicker } from "@/components/site/PayoutTicker";
import { Testimonials } from "@/components/site/Testimonials";
import { AdsLeadForm } from "@/components/ads/AdsLeadForm";
import { FALLBACK_PRICING } from "@/lib/pricingData";
import { FAQ_ITEMS } from "@/lib/faqData";
import { AlertTriangle, BarChart3, CheckCircle2, Gauge, Repeat, ShieldCheck, ShieldOff, Timer, TrendingUp, Users, Zap } from "lucide-react";

export const metadata = {
  title: "Get Funded Trading Forex, Metals & Crypto — FundedNest",
  description:
    "Pass a one-step, two-step, or instant funding evaluation and trade a simulated funded account on real-time market data. Apply now to start your funded trading journey.",
  alternates: { canonical: "/ads" },
  // Dedicated paid-traffic landing page, not part of normal site navigation
  // - kept out of search results so organic visitors land on the full site
  // instead of a nav-less page built for a specific campaign.
  robots: { index: false, follow: true },
};

const STATS = [
  { value: "Up to 90%", label: "Profit Split" },
  { value: "31", label: "Live Markets" },
  { value: "24-48h", label: "Payout Turnaround" },
  { value: "No Limit", label: "Evaluation Time" },
];

const STEPS = [
  { title: "Choose Your Challenge", description: "Pick an account size and evaluation type — one-step, two-step, or instant funding — that fits your trading style." },
  { title: "Pass The Evaluation", description: "Hit the profit target while respecting the daily and total loss limits. There's no deadline, so trade at your own pace." },
  { title: "Get Funded & Get Paid", description: "Trade a funded account on real-time market data and payouts processed within 24-48 hours of request." },
];

const BENEFITS = [
  { icon: <Timer size={20} />, title: "No Time Limit", description: "There's no deadline to hit your target — trade the evaluation at your own pace." },
  { icon: <ShieldOff size={20} />, title: "Transparent Rules", description: "Every rule — drawdown, consistency, news restrictions — is published upfront, before you pay." },
  { icon: <BarChart3 size={20} />, title: "Real Market Conditions", description: "Live forex, metals, and crypto pricing across 31 markets with realistic spreads and execution." },
  { icon: <Repeat size={20} />, title: "Scaling Program", description: "Consistently profitable funded accounts scale up, growing your capital over time." },
  { icon: <Gauge size={20} />, title: "Fast Payouts", description: "Verified payouts processed within 24-48 hours of your request, sent directly — no processor in between." },
  { icon: <Users size={20} />, title: "Keep Up To 90%", description: "Start at an 80% profit split on a simulated funded account, rising to 90% as you scale." },
];

const NEXT_STEPS = [
  { title: "Submit Your Application", description: "Tell us your preferred account type and size — takes less than a minute." },
  { title: "Our Team Reviews It", description: "A member of our team reaches out to you, typically within 24 hours." },
  { title: "Start Your Evaluation", description: "Get your onboarding link, choose your plan, and start trading." },
];

const FAQ_QUESTIONS = [
  "How does the evaluation work?",
  "What is the profit split?",
  "How fast are payouts processed?",
  "What happens if I breach a rule?",
  "Is there a minimum number of trading days?",
];
const CURATED_FAQ = FAQ_QUESTIONS.map((q) => FAQ_ITEMS.find((item) => item.question === q)).filter(
  (item): item is (typeof FAQ_ITEMS)[number] => !!item,
);

// Lowest current fee per account size, across whichever challenge types that
// size offers - drawn from the same seeded pricing data the rest of the
// marketing site uses, so this never invents a number.
const PRICING_SNAPSHOT = FALLBACK_PRICING.map((g) => ({
  accountSize: g.accountSize,
  startingPrice: Math.min(...g.plans.map((p) => p.priceUsd)),
}));

export default function AdsLandingPage() {
  return (
    <div className="min-h-screen pb-20 sm:pb-0">
      <MetaPixel />

      <div className="border-b border-surface-border bg-surface py-2 text-center text-xs text-muted-2">
        Trading involves risk. FundedNest evaluations run in a simulated environment.{" "}
        <Link href="/risk-disclosure" className="text-accent-a hover:underline">
          Read our Risk Disclosure
        </Link>
        .
      </div>

      <header className="py-6">
        <Container className="flex items-center justify-between">
          <Logo priority />
          <Link href="#apply" className="hidden text-sm font-medium text-accent-a hover:underline sm:block">
            Apply Now
          </Link>
        </Container>
      </header>

      <section className="relative overflow-hidden pt-6 pb-16 sm:pt-10 sm:pb-24">
        <HeroBackground />
        <Container className="relative grid grid-cols-1 items-center gap-14 lg:grid-cols-[1.05fr_0.95fr] lg:gap-10">
          <div className="text-center lg:text-left">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-accent-b">Simulated trading evaluations</p>
            <h1 className="mx-auto max-w-xl font-display text-4xl font-extrabold tracking-[-0.035em] text-white sm:text-6xl lg:mx-0">
              Prove your edge. <span className="text-accent-a">Keep up to 90%</span> of the profit.
            </h1>
            <p className="mx-auto mt-5 max-w-lg text-base text-muted sm:text-lg lg:mx-0">
              Pass a one-step, two-step, or instant funding evaluation and trade a simulated funded account on
              real-time forex, metals, and crypto market data. Transparent rules, no time limits, fast payouts.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-4 sm:flex-row lg:justify-start">
              <LinkButton href="#apply" size="lg">
                Apply Now
              </LinkButton>
              <LinkButton href="#how-it-works" size="lg" variant="secondary">
                See How It Works
              </LinkButton>
            </div>

            <div className="mx-auto mt-10 grid max-w-lg grid-cols-1 gap-3 sm:grid-cols-3 lg:mx-0">
              <TrustItem icon={<ShieldCheck size={19} />} title="No Time Limit" subtitle="Trade at your own pace" />
              <TrustItem icon={<Zap size={19} />} title="Fast Payouts" subtitle="Processed within 24-48h" />
              <TrustItem icon={<TrendingUp size={19} />} title="Scaling Program" subtitle="Grow up to $488K in capital" />
            </div>
          </div>

          <HeroPanel />
        </Container>
      </section>

      <section className="border-y border-surface-border bg-surface py-10">
        <Container className="grid grid-cols-2 gap-8 sm:grid-cols-4">
          {STATS.map((stat) => (
            <div key={stat.label} className="text-center">
              <p className="text-accent-a text-2xl font-extrabold sm:text-3xl">{stat.value}</p>
              <p className="mt-1 text-xs uppercase tracking-wide text-muted-2">{stat.label}</p>
            </div>
          ))}
        </Container>
      </section>

      <PayoutTicker />

      <section id="how-it-works" className="scroll-mt-6 border-t border-surface-border py-20">
        <Container>
          <h2 className="text-center text-2xl font-bold text-foreground sm:text-3xl">How It Works</h2>
          <div className="mx-auto mt-12 grid max-w-4xl grid-cols-1 gap-6 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <Reveal key={step.title} delay={i * 80}>
                <Card className="h-full">
                  <span className="mb-4 flex h-9 w-9 items-center justify-center rounded-full bg-accent-a/10 text-sm font-bold text-accent-a">
                    {i + 1}
                  </span>
                  <h3 className="text-base font-semibold text-foreground">{step.title}</h3>
                  <p className="mt-2 text-sm text-muted">{step.description}</p>
                </Card>
              </Reveal>
            ))}
          </div>
        </Container>
      </section>

      <section className="border-t border-surface-border py-20">
        <Container>
          <h2 className="text-center text-2xl font-bold text-foreground sm:text-3xl">Simple, Transparent Pricing</h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-sm text-muted">
            One-time evaluation fee. No subscriptions, no surprise charges. Profit split starts at 80% and scales up to 90%.
          </p>
          <div className="mx-auto mt-10 grid max-w-4xl grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {PRICING_SNAPSHOT.map((p, i) => (
              <Reveal key={p.accountSize} delay={i * 50}>
                <Card className="text-center">
                  <p className="text-xs text-muted-2">${p.accountSize.toLocaleString()} Account</p>
                  <p className="mt-2 text-xl font-extrabold text-accent-a">${p.startingPrice.toLocaleString()}</p>
                </Card>
              </Reveal>
            ))}
          </div>
          <div className="mt-10 flex justify-center">
            <LinkButton href="#apply" variant="secondary">
              Apply Now
            </LinkButton>
          </div>
        </Container>
      </section>

      <section className="border-t border-surface-border py-20">
        <Container>
          <p className="mb-3 text-center text-xs font-semibold uppercase tracking-[0.2em] text-accent-a">What You Get</p>
          <h2 className="text-center text-2xl font-bold text-foreground sm:text-3xl">Every Account Includes</h2>
          <div className="mx-auto mt-12 grid max-w-5xl grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {BENEFITS.map((b, i) => (
              <Reveal key={b.title} delay={i * 60}>
                <Card className="h-full">
                  <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a">{b.icon}</span>
                  <h3 className="text-base font-semibold text-foreground">{b.title}</h3>
                  <p className="mt-2 text-sm text-muted">{b.description}</p>
                </Card>
              </Reveal>
            ))}
          </div>
        </Container>
      </section>

      <Testimonials />

      <section className="border-t border-surface-border py-20">
        <Container>
          <h2 className="text-center text-2xl font-bold text-foreground sm:text-3xl">Common Questions</h2>
          <div className="mx-auto mt-12 grid max-w-3xl grid-cols-1 gap-4">
            {CURATED_FAQ.map((item, i) => (
              <Reveal key={item.question} delay={i * 50}>
                <Card>
                  <h3 className="text-sm font-semibold text-foreground">{item.question}</h3>
                  <p className="mt-2 text-sm text-muted">{item.answer}</p>
                </Card>
              </Reveal>
            ))}
          </div>
          <div className="mt-10 flex justify-center">
            <Link href="/faq" className="text-sm font-medium text-accent-a hover:underline">
              Browse The Full FAQ
            </Link>
          </div>
        </Container>
      </section>

      <section id="apply" className="scroll-mt-6 border-t border-surface-border py-20">
        <Container className="grid grid-cols-1 gap-12 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <p className="mb-3 text-xs font-semibold uppercase tracking-[0.2em] text-accent-a">Apply Now</p>
            <h2 className="text-2xl font-bold text-foreground sm:text-3xl">Start Your Funded Trading Journey</h2>
            <p className="mt-4 text-sm text-muted">
              Fill out the form and our team will reach out to help you choose the right account and get started.
            </p>
            <div className="mt-8 space-y-5">
              {NEXT_STEPS.map((step) => (
                <div key={step.title} className="flex items-start gap-3">
                  <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-success" />
                  <div>
                    <p className="text-sm font-semibold text-foreground">{step.title}</p>
                    <p className="mt-1 text-xs text-muted-2">{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-3">
            <Suspense>
              <AdsLeadForm />
            </Suspense>
          </div>
        </Container>
      </section>

      <footer className="border-t border-surface-border bg-surface py-12">
        <Container className="max-w-3xl">
          <div className="flex flex-col items-center gap-4 text-center">
            <Logo />
            <p className="flex items-start gap-2 text-left text-xs leading-relaxed text-muted-2 sm:text-center">
              <AlertTriangle size={28} className="hidden shrink-0 text-muted-2 sm:block" />
              <span>
                FundedNest evaluations operate in a simulated trading environment used to assess trading skill and are
                not a venue for executing trades on live financial markets. Trading involves risk, and past performance
                is not indicative of future results. Read our full{" "}
                <Link href="/risk-disclosure" className="text-accent-a hover:underline">
                  Risk Disclosure
                </Link>{" "}
                before applying.
              </span>
            </p>
            <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs text-muted">
              <Link href="/terms" className="hover:text-foreground hover:underline">
                Terms of Service
              </Link>
              <Link href="/privacy" className="hover:text-foreground hover:underline">
                Privacy Policy
              </Link>
              <Link href="/refund-policy" className="hover:text-foreground hover:underline">
                No-Refund Policy
              </Link>
              <Link href="/risk-disclosure" className="hover:text-foreground hover:underline">
                Risk Disclosure
              </Link>
              <Link href="/contact" className="hover:text-foreground hover:underline">
                Contact
              </Link>
            </div>
            <p className="text-xs text-muted-2">© {new Date().getFullYear()} FundedNest. All rights reserved.</p>
          </div>
        </Container>
      </footer>

      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-surface-border bg-surface p-3 sm:hidden">
        <div className="mx-auto max-w-7xl px-3">
          <LinkButton href="#apply" size="lg" className="w-full">
            Apply Now
          </LinkButton>
        </div>
      </div>
    </div>
  );
}

function TrustItem({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle: string }) {
  return (
    <div className="panel flex items-center gap-3 px-4 py-3.5 text-left">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius)] bg-accent-a/10 text-accent-a ring-1 ring-inset ring-accent-a/20">
        {icon}
      </span>
      <div>
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-xs text-muted-2">{subtitle}</p>
      </div>
    </div>
  );
}
