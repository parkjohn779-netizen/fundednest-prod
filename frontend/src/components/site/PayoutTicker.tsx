import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Container } from "@/components/ui/Container";
import { fetchPublicPayouts } from "@/lib/payoutsData";
import { usd } from "@/lib/format";

/**
 * Real paid payouts from the public feed, never fabricated names or
 * amounts. With no payouts yet the section says so plainly rather than
 * hiding, and with the feed down it renders nothing rather than a zero.
 */
export async function PayoutTicker() {
  const payouts = await fetchPublicPayouts();
  if (!payouts) return null;

  const total = payouts.reduce((sum, p) => sum + p.amount, 0);
  const recent = payouts.slice(0, 6);

  return (
    <section>
      <Container className="py-16 text-center">
        <p className="eyebrow">Verified payouts</p>
        {payouts.length > 0 ? (
          <>
            <p className="tabular mt-3 font-display text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
              <span className="text-accent-a">{usd(total)}</span>
            </p>
            <p className="mt-3 text-[15px] text-muted">Paid to traders across our latest {payouts.length} payouts, straight from our payment records.</p>
            <ul className="mt-10 grid grid-cols-2 gap-3 text-left sm:grid-cols-3 lg:grid-cols-6">
              {recent.map((item, i) => (
                <li key={`${item.initials}-${i}`} className="panel p-4">
                  <span className="rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-success">Paid</span>
                  <p className="tabular mt-3 font-display text-lg font-bold text-white">{usd(item.amount)}</p>
                  <p className="mt-1 truncate text-xs text-muted-2">
                    {item.initials}
                    {item.country ? ` · ${item.country}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mx-auto mt-4 max-w-xl text-[15px] text-muted">
            We&apos;re new, so there are no payouts to show yet. Every one we make will appear here, straight from our payment
            records.
          </p>
        )}
        <Link href="/payouts" className="mt-8 inline-flex items-center gap-1.5 text-sm font-medium text-accent-a hover:underline">
          All verified payouts <ArrowRight size={15} />
        </Link>
      </Container>
    </section>
  );
}
