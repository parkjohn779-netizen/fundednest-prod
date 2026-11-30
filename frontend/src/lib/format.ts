/**
 * Number formatting for anything Next.js renders on the server.
 *
 * `toLocaleString()` with no locale resolves against whatever ICU default
 * the *runtime* has. In a Next.js app that runtime is two different
 * machines: the server (or the build box, for a prerendered page) and the
 * visitor's browser. When they disagree, React throws a hydration mismatch
 * and regenerates the tree — which is what the pricing page did, rendering
 * `$1,00,000` on an en-IN host and `$100,000` in the browser, on the most
 * commercially important number on the site.
 *
 * So: any number that appears in server-rendered HTML must be formatted
 * deterministically. That is every page under (site), all of which are
 * prerendered at build time.
 *
 * This mirrors backend/src/common/utils/format.ts, which pins the same
 * locale for emails and PDF certificates, and for the same reason — a
 * figure should not depend on which machine drew it.
 *
 * Numbers rendered ONLY on the client after a fetch (the dashboard, the
 * trading terminal) are free to use the visitor's own locale: there is no
 * server render for them to disagree with.
 */
const SSR_LOCALE = "en-US";

/** `100000` → `$100,000`. For whole amounts: account sizes, prices. */
export function usd(amount: number): string {
  return `$${amount.toLocaleString(SSR_LOCALE, { maximumFractionDigits: 0 })}`;
}

/** `99.5` → `$99.50`. For amounts where the cents matter. */
export function usdExact(amount: number): string {
  return `$${amount.toLocaleString(SSR_LOCALE, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** `1234` → `1,234`. A plain grouped number. */
export function count(amount: number): string {
  return amount.toLocaleString(SSR_LOCALE);
}
