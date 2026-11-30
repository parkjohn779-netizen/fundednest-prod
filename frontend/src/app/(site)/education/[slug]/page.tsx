import Link from "next/link";
import { notFound } from "next/navigation";
import { Container } from "@/components/ui/Container";
import { Badge } from "@/components/ui/Badge";
import { LinkButton } from "@/components/ui/Button";
import { EDUCATION_ARTICLES, getEducationArticle } from "@/lib/educationData";
import { JsonLd } from "@/components/site/JsonLd";
import { SITE_URL } from "@/lib/config";
import { Clock, ArrowLeft, CalendarClock } from "lucide-react";

type PageParams = Promise<{ slug: string }>;

export function generateStaticParams() {
  return EDUCATION_ARTICLES.map((a) => ({ slug: a.slug }));
}

export async function generateMetadata({ params }: { params: PageParams }) {
  const { slug } = await params;
  const article = getEducationArticle(slug);
  if (!article) return { title: "Article Not Found — FundedNest" };
  return {
    title: `${article.title} — FundedNest`,
    description: article.description,
    alternates: { canonical: `/education/${slug}` },
  };
}

export default async function EducationArticlePage({ params }: { params: PageParams }) {
  const { slug } = await params;
  const article = getEducationArticle(slug);
  if (!article) notFound();

  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.description,
    articleSection: article.category,
    // Required by Google for Article rich-result eligibility - previously
    // missing entirely, which meant this schema validated as JSON-LD but
    // was never actually eligible for the enhanced result. image reuses the
    // real OG image (branded, already exists) rather than a fabricated
    // per-article graphic; datePublished is the article's real git-history
    // date (see educationData.ts), not an invented one.
    image: `${SITE_URL}/opengraph-image`,
    datePublished: article.publishedAt,
    // Falls back to publishedAt (not "now") when there's no real edit to
    // report - dateModified always equalling datePublished on every
    // article, forever, is itself a signal that these fields aren't being
    // maintained, which is worse than the honest "unchanged since
    // publication" this fallback represents.
    dateModified: article.updatedAt ?? article.publishedAt,
    author: { "@type": "Organization", name: "FundedNest" },
    publisher: { "@type": "Organization", name: "FundedNest", logo: { "@type": "ImageObject", url: `${SITE_URL}/logo.png` } },
  };

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
      { "@type": "ListItem", position: 2, name: "Education", item: `${SITE_URL}/education` },
      { "@type": "ListItem", position: 3, name: article.title, item: `${SITE_URL}/education/${article.slug}` },
    ],
  };

  return (
    <div className="py-20">
      <JsonLd data={[articleJsonLd, breadcrumbJsonLd]} />
      <Container className="max-w-3xl">
        <Link href="/education" className="mb-8 inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground">
          <ArrowLeft size={14} />
          Back to Education
        </Link>

        <Badge tone="accent" className="w-fit">
          {article.category}
        </Badge>
        <h1 className="mt-4 text-3xl font-bold text-foreground">{article.title}</h1>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-2">
          <span className="flex items-center gap-1.5">
            <Clock size={13} />
            {article.readMinutes} min read
          </span>
          <span className="flex items-center gap-1.5">
            <CalendarClock size={13} />
            {article.updatedAt
              ? `Updated ${new Date(article.updatedAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}`
              : `Published ${new Date(article.publishedAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}`}
          </span>
        </div>

        <div className="mt-10 space-y-10">
          {article.sections.map((section) => (
            <div key={section.heading}>
              <h2 className="text-xl font-semibold text-foreground">{section.heading}</h2>
              <div className="mt-3 space-y-4">
                {section.paragraphs.map((p, i) => (
                  <p key={i} className="text-sm leading-relaxed text-muted">
                    {p}
                  </p>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-14 flex justify-center border-t border-surface-border pt-10">
          <LinkButton href="/pricing" size="lg">
            Start a Challenge
          </LinkButton>
        </div>
      </Container>
    </div>
  );
}
