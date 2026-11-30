"use client";

import Script from "next/script";
import { GA_MEASUREMENT_ID } from "@/lib/analytics";
import { useConsent } from "@/lib/consent";

/**
 * Site-wide GA4 loader - renders nothing when NEXT_PUBLIC_GA_MEASUREMENT_ID
 * isn't set (local dev, or before the real ID is provided), so this is safe
 * to always mount in the root layout rather than needing a guard at every
 * usage site. Nothing loads until the visitor has accepted analytics cookies.
 */
export function GoogleAnalytics() {
  const consent = useConsent();
  if (!GA_MEASUREMENT_ID || consent !== "granted") return null;

  return (
    <>
      <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`} strategy="afterInteractive" />
      <Script id="ga4-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${GA_MEASUREMENT_ID}');
        `}
      </Script>
    </>
  );
}
