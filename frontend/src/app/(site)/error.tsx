"use client";

import { useEffect } from "react";
import { Container } from "@/components/ui/Container";
import { Card } from "@/components/ui/Card";
import { Button, LinkButton } from "@/components/ui/Button";
import { AlertTriangle } from "lucide-react";

// Catches render/data errors anywhere under the `(site)` route group and
// keeps Navbar/Footer chrome intact (inherited from layout.tsx) instead of
// falling through to the bare root error.tsx. Never render `error.message`
// - this is a public marketing page, not a debugging surface.
export default function SiteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="py-32">
      <Container className="flex justify-center">
        <Card className="flex max-w-md flex-col items-center py-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-danger/10 text-danger">
            <AlertTriangle size={22} />
          </span>
          <h1 className="mt-5 text-xl font-bold text-foreground">Something went wrong</h1>
          <p className="mt-2 text-sm text-muted">We hit an unexpected error loading this page. Please try again.</p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Button onClick={() => reset()}>Try again</Button>
            <LinkButton href="/" variant="secondary">
              Back to homepage
            </LinkButton>
          </div>
        </Card>
      </Container>
    </div>
  );
}
