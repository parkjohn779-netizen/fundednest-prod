import Link from "next/link";

// Root-level fallback for any route outside the `(site)` group (which has
// its own branded not-found.tsx). Deliberately bare - no shared components,
// no font/data dependency beyond what the root layout already guarantees -
// so it still renders correctly even if something in the design-system
// layer itself is what's broken.
export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <p className="text-sm font-semibold uppercase tracking-[0.2em] text-muted-2">404</p>
      <h1 className="mt-3 text-3xl font-bold text-foreground">Page not found</h1>
      <p className="mt-3 max-w-sm text-sm text-muted">The page you&apos;re looking for doesn&apos;t exist or may have moved.</p>
      <Link href="/" className="mt-8 inline-flex items-center justify-center rounded-[var(--radius)] bg-brand px-4 h-10 text-sm font-semibold text-white">
        Back to homepage
      </Link>
    </div>
  );
}
