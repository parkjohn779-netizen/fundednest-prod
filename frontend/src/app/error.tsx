"use client";

// Root-level fallback error boundary, catches anything not already caught
// by a more specific error.tsx (e.g. the `(site)` group's own branded one).
// Deliberately bare - no shared components - so it still renders even if
// something in the design-system layer itself is what threw. Never surface
// `error.message` here: this is the last-resort boundary, reachable from
// authenticated areas too, and error messages can leak internal details.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-2">Error</p>
      <h1 className="mt-3 text-3xl font-bold text-foreground">Something went wrong</h1>
      <p className="mt-3 max-w-sm text-sm text-muted">An unexpected error occurred. Please try again.</p>
      <button onClick={() => reset()} className="mt-8 inline-flex items-center justify-center rounded-[var(--radius)] bg-brand px-4 h-10 text-sm font-semibold text-white">
        Try again
      </button>
    </div>
  );
}
