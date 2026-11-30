import Link from "next/link";
import { Container, SectionHeading } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { EDUCATION_ARTICLES } from "@/lib/educationData";
import { JsonLd } from "@/components/site/JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";
import { Clock } from "lucide-react";

export const metadata = {
  title: "Education — FundedNest",
  description: "Risk management, rule explainers, and practical guides for trading a FundedNest evaluation and funded account.",
  alternates: { canonical: "/education" },
};

const BREADCRUMB_JSON_LD = breadcrumbJsonLd([{ name: "Education", path: "/education" }]);

export default function EducationPage() {
  return (
    <div className="py-20">
      <JsonLd data={BREADCRUMB_JSON_LD} />
      <Container>
        <SectionHeading
          level="h1"
          eyebrow="Education"
          title="Trade Smarter, Not Just Harder"
          subtitle="Practical guides on the rules, the risk math, and the mistakes that actually fail evaluations — written against our real rule engine, not generic advice."
        />

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {EDUCATION_ARTICLES.map((article) => (
            <Link key={article.slug} href={`/education/${article.slug}`}>
              <Card className="h-full transition-colors hover:border-accent-a/40">
                <Badge tone="accent" className="w-fit">
                  {article.category}
                </Badge>
                <h3 className="mt-4 text-lg font-semibold text-foreground">{article.title}</h3>
                <p className="mt-2 text-sm text-muted">{article.description}</p>
                <div className="mt-5 flex items-center gap-1.5 text-xs text-muted-2">
                  <Clock size={13} />
                  {article.readMinutes} min read
                </div>
              </Card>
            </Link>
          ))}
        </div>
      </Container>
    </div>
  );
}
