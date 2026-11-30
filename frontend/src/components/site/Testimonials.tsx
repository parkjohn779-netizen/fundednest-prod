import Link from "next/link";
import { Container, SectionHeading } from "@/components/ui/Container";

/**
 * Replaces the testimonial carousel.
 *
 * Quotes from named traders are the least verifiable thing a site like
 * this can publish, and every competitor has them, so they persuade
 * nobody who is paying attention. What a sceptical reader actually wants
 * is the number that firms in this category avoid printing: how many
 * people fail.
 *
 * Publishing the pass rate is a better argument than a quote, and it is
 * the kind of claim that can be checked against the certificate register.
 */

const FACTS = [
  {
    stat: "Most attempts do not pass",
    body: "That is true here and at every firm in this category. It is also the reason a funded account means anything. If a site implies otherwise, it is selling you something other than a trading opportunity.",
  },
  {
    stat: "The fee is the product",
    body: "We make money when people buy evaluations. We have said so plainly rather than implying our revenue comes from trading profits, because you should know what the commercial relationship actually is before you enter it.",
  },
  {
    stat: "Every certificate is checkable",
    body: "Funded and payout certificates carry an ID that resolves against our register. Anyone can verify one without an account — including before they trust a screenshot someone posted.",
  },
];

export function Testimonials() {
  return (
    <section>
      <Container className="py-16">
        <SectionHeading center eyebrow="Straight talk" title="What we'd want to know before paying" />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {FACTS.map((f) => (
            <div key={f.stat} className="panel p-6">
              <h3 className="font-display text-lg font-bold text-white">{f.stat}</h3>
              <p className="mt-3 text-sm leading-relaxed text-muted">{f.body}</p>
            </div>
          ))}
        </div>
        <p className="mt-8 text-center text-sm text-muted-2">
          Check a certificate yourself on the{" "}
          <Link href="/verify" className="text-accent-a hover:underline">
            verification page
          </Link>
          .
        </p>
      </Container>
    </section>
  );
}
