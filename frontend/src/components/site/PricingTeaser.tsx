import Link from "next/link";
import { Container, SectionHeading } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";
import { FALLBACK_PRICING } from "@/lib/pricingData";
import { usd } from "@/lib/format";

/**
 * Price by account size, as a table rather than a row of cards.
 *
 * Five centred cards each holding two numbers is a table that has been
 * taken apart: the reader is comparing a size against a fee, and a table
 * is what comparison wants. It also leaves room for the profit target,
 * which is the number that decides whether a fee is worth paying and which
 * the card version had nowhere to show.
 */
export function PricingTeaser() {
  // Not every account size offers every route ($200K is instant-funding
  // only), so sizes without a two-stage plan are filtered out rather than
  // assumed to have one.
  const rows = FALLBACK_PRICING.flatMap((g) => {
    const plan = g.plans.find((p) => p.challengeType === "two_step");
    return plan ? [{ accountSize: g.accountSize, plan }] : [];
  });

  return (
    <section className="border-b border-surface-border bg-surface">
      <Container className="py-20">
        <SectionHeading
          eyebrow="Pricing"
          title="One fee per evaluation, paid once"
          subtitle="No subscription, no deposit, and nothing held on your behalf. The two-stage route is shown here; one-stage and instant funding are priced separately."
        />

        <div className="overflow-x-auto">
          <table className="tabular w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-y border-surface-border">
                <th scope="col" className="py-2.5 pr-6 font-medium text-muted">
                  Account size
                </th>
                <th scope="col" className="py-2.5 pr-6 font-medium text-muted">
                  Stage 1 target
                </th>
                <th scope="col" className="py-2.5 pr-6 font-medium text-muted">
                  Max daily loss
                </th>
                <th scope="col" className="py-2.5 font-medium text-muted">
                  Fee
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ accountSize, plan }) => (
                <tr key={accountSize} className="border-b border-surface-border">
                  <td className="py-3 pr-6 font-medium text-foreground">{usd(accountSize)}</td>
                  <td className="py-3 pr-6 text-muted">{plan.profitTargetPhase1}%</td>
                  <td className="py-3 pr-6 text-muted">{plan.dailyLossPercent}%</td>
                  <td className="py-3 font-medium text-foreground">{usd(plan.priceUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-4">
          <LinkButton href="/pricing" variant="secondary">
            Compare all routes
          </LinkButton>
          <p className="text-[13px] text-muted-2">
            Prices shown in USD.{" "}
            <Link href="/refund-policy" className="text-accent-a hover:underline">
              Refund terms
            </Link>
          </p>
        </div>
      </Container>
    </section>
  );
}
