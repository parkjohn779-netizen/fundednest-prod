import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";
import { HeroPanel } from "./HeroPanel";

const POINTS = ["Up to 90% profit split", "One fee, no subscription", "No time limit"];

export function Hero() {
  return (
    <section className="relative overflow-hidden">
      <Container className="pt-16 pb-12 text-center sm:pt-24">
        <span className="chip">
          <span className="h-1.5 w-1.5 rounded-full bg-accent-b animate-pulse-dot" aria-hidden="true" />
          Simulated evaluations · Forex, metals &amp; crypto
        </span>

        <h1 className="mx-auto mt-7 max-w-4xl font-display text-[2.6rem] font-extrabold leading-[1.05] tracking-[-0.035em] text-white sm:text-6xl lg:text-7xl">
          Prove your edge.
          <br />
          <span className="text-accent-a">Get paid for it.</span>
        </h1>

        <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-muted sm:text-lg">
          Pass a simulated evaluation and trade a simulated funded account of up to $200,000. Keep 80% of the profit you
          make, rising to 90% as you scale.
        </p>

        <ul className="mx-auto mt-7 flex max-w-2xl flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-slate-300">
          {POINTS.map((point) => (
            <li key={point} className="flex items-center gap-2">
              <CheckCircle2 size={16} className="text-accent-b" aria-hidden="true" />
              {point}
            </li>
          ))}
        </ul>

        <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
          <LinkButton href="/register" size="lg">
            Get Started <ArrowRight size={18} />
          </LinkButton>
          <LinkButton href="/how-it-works" size="lg" variant="secondary">
            How It Works
          </LinkButton>
        </div>

        <p className="mt-5 text-[13px] text-muted-2">
          From $32. Fees are non-refundable from the moment of payment —{" "}
          <Link href="/refund-policy" className="text-accent-a hover:underline">
            no-refund policy
          </Link>
          .
        </p>

        <HeroPanel />
      </Container>
    </section>
  );
}
