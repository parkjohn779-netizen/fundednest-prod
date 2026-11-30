import { Container } from "@/components/ui/Container";
import { LinkButton } from "@/components/ui/Button";

export const metadata = {
  title: "Page Not Found — FundedNest",
  robots: { index: false, follow: false },
};

export default function SiteNotFound() {
  return (
    <div className="relative overflow-hidden bg-background py-32">
      <Container className="flex flex-col items-center text-center">
        <p className="animate-fade-in-up text-accent-a text-7xl font-extrabold tracking-tight sm:text-8xl">404</p>
        <h1 className="animate-fade-in-up mt-6 text-2xl font-bold text-foreground sm:text-3xl" style={{ animationDelay: "60ms" }}>
          This page doesn&apos;t exist
        </h1>
        <p className="animate-fade-in-up mt-3 max-w-md text-sm text-muted" style={{ animationDelay: "120ms" }}>
          The page you&apos;re looking for may have been moved or never existed. Let&apos;s get you back on track.
        </p>
        <div className="animate-fade-in-up mt-9 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "180ms" }}>
          <LinkButton href="/" size="lg">
            Back to homepage
          </LinkButton>
          <LinkButton href="/contact" size="lg" variant="secondary">
            Contact support
          </LinkButton>
        </div>
      </Container>
    </div>
  );
}
