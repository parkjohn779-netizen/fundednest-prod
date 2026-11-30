import { Hero } from "@/components/site/Hero";
import { StatsBar } from "@/components/site/StatsBar";
import { FeatureGrid } from "@/components/site/FeatureGrid";
import { ChallengeModels } from "@/components/site/ChallengeModels";
import { ScalingSpotlight } from "@/components/site/ScalingSpotlight";
import { PricingTable } from "@/components/site/PricingTable";
import { PayoutTicker } from "@/components/site/PayoutTicker";
import { SupportSection } from "@/components/site/SupportSection";
import { Testimonials } from "@/components/site/Testimonials";
import { FinalCta } from "@/components/site/FinalCta";
import { Container } from "@/components/ui/Container";
import { fetchPricingGroups } from "@/lib/pricingData";

export const metadata = {
  title: "FundedNest — Get Funded Trading Forex, Metals & Crypto",
  description:
    "Pass a one-step, two-step, or instant funding evaluation and trade a simulated funded account on real-time market data. Transparent rules, up to 90% profit split.",
  alternates: { canonical: "/" },
};

export default async function HomePage() {
  const groups = await fetchPricingGroups();

  return (
    <>
      <Hero />
      <StatsBar />
      <FeatureGrid />
      <ChallengeModels />
      <ScalingSpotlight />
      <section>
        <Container className="py-16">
          <div className="mb-10 text-center">
            <h2 className="font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">Choose your next challenge</h2>
            <p className="mt-3 text-[15px] text-muted">Select a model and an account size to see every rule and the price.</p>
          </div>
          <div className="mx-auto max-w-5xl">
            <PricingTable groups={groups} />
          </div>
        </Container>
      </section>
      <PayoutTicker />
      <SupportSection />
      <Testimonials />
      <FinalCta />
    </>
  );
}
