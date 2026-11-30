import { Container, SectionHeading } from "@/components/ui/Container";
import { PricingTable } from "@/components/site/PricingTable";
import { FaqAccordion } from "@/components/site/FaqAccordion";
import { JsonLd } from "@/components/site/JsonLd";
import { fetchPricingGroups } from "@/lib/pricingData";
import { SITE_URL } from "@/lib/config";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { usd } from "@/lib/format";

export const metadata = {
  title: "Pricing — FundedNest",
  description: "One-time challenge fees from $5K to $200K account sizes. No subscriptions, real-time rule tracking, and instant funded credentials on pass.",
  alternates: { canonical: "/pricing" },
};

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const [groups, { type }] = await Promise.all([fetchPricingGroups(), searchParams]);

  const pricingJsonLd = groups.flatMap((group) =>
    group.plans.map((plan) => ({
      "@context": "https://schema.org",
      "@type": "Product",
      name: `FundedNest ${plan.name}`,
      description: `${plan.challengeType.replace("_", " ")} evaluation for a ${usd(group.accountSize)} funded account, up to ${plan.profitSplit}% profit split.`,
      brand: { "@type": "Brand", name: "FundedNest" },
      // Recommended by Google for full Product rich-result eligibility -
      // there's no real per-plan product photo (these are evaluation
      // programs, not physical goods), so this reuses the real branded OG
      // image rather than fabricating one or omitting the field.
      image: `${SITE_URL}/opengraph-image`,
      offers: { "@type": "Offer", price: plan.priceUsd, priceCurrency: "USD", availability: "https://schema.org/InStock" },
    })),
  );

  return (
    <div className="py-20">
      <JsonLd data={[...pricingJsonLd, breadcrumbJsonLd([{ name: "Pricing", path: "/pricing" }])]} />
      <Container>
        <SectionHeading
          level="h1"
          center
          eyebrow="Pricing"
          title="Choose your next challenge"
          subtitle="Pick a model and an account size. One-time fee, no subscription, and every rule shown before you pay."
        />
        <div className="mx-auto max-w-5xl">
          <PricingTable groups={groups} initialType={type} />
        </div>
      </Container>

      <Container className="mt-24">
        <SectionHeading eyebrow="Questions" title="Pricing FAQ" />
        <FaqAccordion />
      </Container>
    </div>
  );
}
