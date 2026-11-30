"use client";

import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import { Button } from "@/components/ui/Button";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center text-foreground">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="mt-2 max-w-sm text-sm text-muted">
          We&apos;ve been notified and are looking into it. Try again, or come back in a few minutes.
        </p>
        <Button className="mt-6" onClick={reset}>
          Try again
        </Button>
      </body>
    </html>
  );
}
