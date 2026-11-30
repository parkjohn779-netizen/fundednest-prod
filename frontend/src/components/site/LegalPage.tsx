import { Container } from "@/components/ui/Container";
import { JsonLd } from "./JsonLd";
import { breadcrumbJsonLd } from "@/lib/breadcrumbJsonLd";

export function LegalPage({ title, path, updated, children }: { title: string; path: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="py-20">
      <JsonLd data={breadcrumbJsonLd([{ name: title, path }])} />
      <Container className="max-w-3xl">
        <h1 className="font-display text-4xl font-bold tracking-[-0.03em] text-white sm:text-5xl">{title}</h1>
        <p className="mt-2 text-sm text-muted-2">Last updated: {updated}</p>
        <div className="mt-10 space-y-6 text-sm leading-relaxed text-muted">{children}</div>
      </Container>
    </div>
  );
}
