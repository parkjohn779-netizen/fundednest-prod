"use client";

import Script from "next/script";
import { useConsent } from "@/lib/consent";

// Base pixel only - fires PageView on load. Deliberately no fbq('track', ...)
// calls beyond that here; conversion/lead events are added by hand elsewhere
// (e.g. in AdsLeadForm's submit handler) rather than wired in automatically.
const META_PIXEL_ID = "1923718488586587";

/** Loads only after the visitor has accepted advertising cookies. */
export function MetaPixel() {
  const consent = useConsent();
  if (consent !== "granted") return null;

  return (
    <Script id="meta-pixel" strategy="afterInteractive">
      {`
        !function(f,b,e,v,n,t,s)
        {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
        n.callMethod.apply(n,arguments):n.queue.push(arguments)};
        if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
        n.queue=[];t=b.createElement(e);t.async=!0;
        t.src=v;s=b.getElementsByTagName(e)[0];
        s.parentNode.insertBefore(t,s)}(window, document,'script',
        'https://connect.facebook.net/en_US/fbevents.js');
        fbq('init', '${META_PIXEL_ID}');
        fbq('track', 'PageView');
      `}
    </Script>
  );
}
