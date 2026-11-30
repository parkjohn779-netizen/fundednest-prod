import { Container, SectionHeading } from "@/components/ui/Container";
import { Skeleton } from "@/components/ui/Skeleton";

// Backs the live /api/pricing + /api/pricing/fx-rates fetch in page.tsx -
// shaped to roughly match PricingTable's tab row + 5-card grid so the
// swap-in doesn't jump the layout.
export default function PricingLoading() {
  return (
    <div className="py-20">
      <Container>
        <SectionHeading eyebrow="Pricing" title="Choose Your Challenge" subtitle="One-time fee, no subscriptions. Every plan includes real-time rule tracking and instant funded credentials on pass." />

        <div className="mb-4 flex justify-center">
          <Skeleton className="h-11 w-72 rounded-full" />
        </div>

        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="panel space-y-4 p-6">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-24" />
              <Skeleton className="h-9 w-16" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
      </Container>
    </div>
  );
}
