import Link from "next/link";
import { Container, SectionHeading } from "@/components/ui/Container";

/**
 * The four stages, as a numbered list rather than four cards in a row.
 *
 * Four equal cards say "four features". This is a sequence where each
 * stage is gated on the one before it, and a numbered column says that
 * where a grid cannot. It also leaves room for the condition that actually
 * governs each stage, which the card version had nowhere to put.
 */

const STAGES = [
  {
    n: "1",
    title: "Buy an evaluation",
    body: "Pick a simulated account size from $5,000 to $200,000 and a route — one-stage, two-stage, or straight to a funded account. One fee, paid once. Nothing is deposited and there is no subscription.",
    terms: "From $32",
  },
  {
    n: "2",
    title: "Hit the profit target",
    body: "Trade 31 instruments on live pricing in the browser terminal. Reach the target without breaching the daily or overall loss limit. There is no deadline, so a slow month costs you nothing.",
    terms: "No time limit",
  },
  {
    n: "3",
    title: "Get funded",
    body: "Clear the objective and the minimum trading days and your funded credentials are issued automatically — no review queue, and no one deciding after the fact whether you qualified.",
    terms: "Issued instantly",
  },
  {
    n: "4",
    title: "Withdraw your share",
    body: "Request a payout on your funded account and we pay up to 90% of the profit to your bank or crypto wallet, usually within two business days of approval.",
    terms: "Up to 90%",
  },
];

export function HowItWorksSteps() {
  return (
    <section className="border-b border-surface-border">
      <Container className="py-20">
        <SectionHeading
          eyebrow="The process"
          title="Four stages, each with a published condition"
          subtitle="Every threshold below is a number you can read before you pay, and the same number the engine checks on every tick."
        />

        <ol className="border-t border-surface-border">
          {STAGES.map((s) => (
            <li
              key={s.n}
              className="grid grid-cols-1 gap-x-10 gap-y-2 border-b border-surface-border py-7 sm:grid-cols-[2rem_1fr_auto]"
            >
              <span className="tabular text-[13px] font-medium text-muted-2">{s.n}</span>
              <div>
                <h3 className="text-base font-medium text-foreground">{s.title}</h3>
                <p className="mt-1.5 max-w-xl text-[15px] leading-relaxed text-muted">{s.body}</p>
              </div>
              <span className="text-[13px] font-medium text-foreground sm:text-right">{s.terms}</span>
            </li>
          ))}
        </ol>

        <p className="mt-6 text-[13px] text-muted-2">
          Full rules per account size are in the{" "}
          <Link href="/how-it-works" className="text-accent-a hover:underline">
            evaluation rules
          </Link>
          .
        </p>
      </Container>
    </section>
  );
}
