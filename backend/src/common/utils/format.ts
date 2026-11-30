/**
 * Number and date formatting for server-rendered output: emails, PDF
 * certificates, the rules guide, and in-app notification messages.
 *
 * All of these were formatted with a bare `toLocaleString()`, which resolves
 * against the *host's* ICU default locale rather than the recipient's. On an
 * en-IN host a $100,000 account renders as "$1,00,000.00" (lakh grouping),
 * so the same email reads differently depending on which machine sent it.
 * These artifacts are fixed documents handed to an international audience,
 * so their formatting is pinned.
 *
 * Browser-side formatting is deliberately *not* routed through here: there
 * the visitor's own locale is the right one to use.
 */
const SERVER_LOCALE = 'en-US';

/** A money amount, e.g. `$100,000.00`. */
export function usd(amount: number, currency = 'USD'): string {
  const formatted = amount.toLocaleString(SERVER_LOCALE, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'USD' ? `$${formatted}` : `${currency} ${formatted}`;
}

/**
 * A money amount with no forced decimals, e.g. `$100,000` — for round
 * figures like account sizes, where `.00` is noise.
 */
export function usdCompact(amount: number, currency = 'USD'): string {
  const formatted = amount.toLocaleString(SERVER_LOCALE, { maximumFractionDigits: 2 });
  return currency === 'USD' ? `$${formatted}` : `${currency} ${formatted}`;
}

/** A plain number with thousands separators, e.g. `1,234`. */
export function count(amount: number): string {
  return amount.toLocaleString(SERVER_LOCALE);
}

/** A date as `01 Oct 2026` — unambiguous to both US and European readers. */
export function longDate(date: Date): string {
  return date.toLocaleDateString(SERVER_LOCALE, { day: '2-digit', month: 'short', year: 'numeric' });
}

/** For matching user input literally in a Mongo $regex, where it would otherwise run as a pattern. */
export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
