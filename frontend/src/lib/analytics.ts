declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

export const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID || undefined;

/**
 * Fires a GA4 event via gtag - a no-op (not an error) when GA hasn't loaded
 * (no measurement ID configured, ad blocker, or script still loading), so
 * call sites never need to guard every call themselves.
 */
export function trackEvent(name: string, params?: Record<string, unknown>): void {
  if (typeof window === "undefined" || typeof window.gtag !== "function") return;
  window.gtag("event", name, params);
}

// Central names for the conversion-funnel events this app actually fires -
// keeps event names consistent between the code that sends them and any
// GA4/GTM config that references them, rather than free-typing strings at
// each call site.
export const AnalyticsEvent = {
  ViewPricing: "view_pricing",
  SelectChallenge: "select_challenge",
  BeginCheckout: "begin_checkout",
  ApplyCoupon: "apply_coupon",
  Purchase: "purchase",
  SignUp: "sign_up",
  ContactSupport: "contact_support",
  ViewRules: "view_rules",
  ViewPayoutProof: "view_payout_proof",
  UseCalculator: "use_calculator",
  DownloadResource: "download_resource",
  CheckoutExit: "checkout_exit",
} as const;
