import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";

export function FinalCta() {
  return (
    <section>
      <Container className="py-20">
        <div className="panel-accent relative overflow-hidden px-6 py-14 text-center sm:px-12">
          <h2 className="relative font-display text-3xl font-extrabold tracking-tight text-white sm:text-5xl">Start your FundedNest challenge</h2>
          <p className="relative mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
            The rules are published before you pay, and an evaluation costs less than most traders lose finding out the hard
            way.
          </p>
          <div className="relative mt-8 flex flex-wrap justify-center gap-3">
            <LinkButton href="/register" size="lg">
              Start Challenge <ArrowRight size={18} />
            </LinkButton>
            <LinkButton href="/faq" size="lg" variant="secondary">
              Read the FAQ
            </LinkButton>
          </div>
          <p className="relative mt-6 text-[13px] text-muted-2">
            Trading carries risk and most evaluations do not pass. Read the{" "}
            <Link href="/risk-disclosure" className="text-accent-a hover:underline">
              Risk Disclosure
            </Link>{" "}
            first.
          </p>
        </div>
      </Container>
    </section>
  );
}
