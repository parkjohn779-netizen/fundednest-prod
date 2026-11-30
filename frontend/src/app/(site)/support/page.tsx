import { Container, SectionHeading } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { LinkButton } from "@/components/ui/Button";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";

export const metadata = {
  title: "Support — FundedNest",
  description: "Get help with your FundedNest account, billing, trading rules, or a payout request.",
  alternates: { canonical: "/support" },
};

const BREADCRUMB_JSON_LD = breadcrumbJsonLd([{ name: "Support", path: "/support" }]);

const topics = [
  { title: "Account & Billing", description: "Payment issues, invoices, duplicate charges, and billing questions." },
  { title: "Trading Rules", description: "Drawdown limits, minimum trading days, news restrictions, and scaling." },
  { title: "Payouts", description: "Payout eligibility, processing time, and payment methods." },
  { title: "Technical Issues", description: "Terminal connectivity, order execution, and platform bugs." },
];

export default function SupportPage() {
  return (
    <div className="py-20">
      <JsonLd data={BREADCRUMB_JSON_LD} />
      <Container>
        <SectionHeading level="h1" eyebrow="Support" title="How Can We Help?" />
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          {topics.map((t) => (
            <Card key={t.title}>
              <h3 className="text-base font-semibold text-foreground">{t.title}</h3>
              <p className="mt-2 text-sm text-muted">{t.description}</p>
            </Card>
          ))}
        </div>
        <div className="mt-12 flex justify-center">
          <LinkButton href="/contact">Contact Support</LinkButton>
        </div>
      </Container>
    </div>
  );
}
