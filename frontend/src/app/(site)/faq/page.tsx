import { Container, SectionHeading } from "@/components/ui/Container";
import { FaqAccordion } from "@/components/site/FaqAccordion";
import { JsonLd } from "@/components/site/JsonLd";
import { FAQ_ITEMS } from "@/lib/faqData";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";

export const metadata = {
  title: "FAQ — FundedNest",
  description: "Answers to common questions about evaluations, drawdown rules, payouts, supported markets, and platform access at FundedNest.",
  alternates: { canonical: "/faq" },
};

const FAQ_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: FAQ_ITEMS.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: { "@type": "Answer", text: item.answer },
  })),
};

export default function FaqPage() {
  return (
    <div className="py-20">
      <JsonLd data={[FAQ_JSON_LD, breadcrumbJsonLd([{ name: "FAQ", path: "/faq" }])]} />
      <Container>
        <SectionHeading level="h1" eyebrow="Support" title="Frequently Asked Questions" />
        <FaqAccordion />
      </Container>
    </div>
  );
}
