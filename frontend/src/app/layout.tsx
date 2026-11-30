import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/Toaster";
import { ConfirmDialogHost } from "@/components/ui/ConfirmDialogHost";
import { ServiceWorkerRegistration } from "@/components/ServiceWorkerRegistration";
import { JsonLd } from "@/components/site/JsonLd";
import { CookieConsent } from "@/components/site/CookieConsent";
import { GoogleAnalytics } from "@/components/analytics/GoogleAnalytics";

// Plus Jakarta Sans for headings and display figures, Inter for everything
// read at length, JetBrains Mono for codes and IDs. Inter's tabular figures
// keep updating prices and balances from jittering in their columns.
const inter = Inter({
  variable: "--font-inter",
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  display: "swap",
});

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  weight: ["500", "600", "700", "800"],
  subsets: ["latin"],
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

// `||` not `??`: a Docker ARG declared without a value at build time becomes
// an empty string, not undefined - `??` wouldn't catch that and `new
// URL('')` throws, failing the whole build.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
// Google Search Console's HTML-tag verification method - set once the
// property is created there (Settings > Ownership verification > HTML
// tag), no DNS access required. Empty/undefined in any environment that
// hasn't set it, so no bogus verification meta tag ships in local dev.
const GOOGLE_SITE_VERIFICATION = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION || undefined;
const SITE_TITLE = "FundedNest — Prop Trading Evaluations";
const SITE_DESCRIPTION =
  "FundedNest is a next-generation proprietary trading firm. Pass a one-step, two-step, or instant funding evaluation and keep up to 90% of the profits you generate trading forex, metals, and crypto on live market data.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: "%s" },
  description: SITE_DESCRIPTION,
  keywords: [
    "prop firm",
    "proprietary trading firm",
    "funded trading account",
    "forex funding",
    "trading challenge",
    "get funded forex",
    "crypto prop firm",
    "funded crypto trading account",
    "prop firm scaling plan",
    "instant funding prop firm",
  ],
  openGraph: {
    type: "website",
    siteName: "FundedNest",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: SITE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  robots: { index: true, follow: true },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "FundedNest" },
  verification: GOOGLE_SITE_VERIFICATION ? { google: GOOGLE_SITE_VERIFICATION } : undefined,
};

export const viewport: Viewport = {
  // Matches --background in globals.css - this is a light theme; #05060a
  // (near-black) was a leftover from an earlier dark-theme version and made
  // mobile browser chrome/PWA splash screens render nearly black against an
  // otherwise light page.
  themeColor: "#0b0f19",
};

const ORGANIZATION_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "FundedNest",
  url: SITE_URL,
  logo: `${SITE_URL}/logo.png`,
  description: SITE_DESCRIPTION,
};

// No SearchAction - the site has no internal search endpoint, and Google
// explicitly documents that a WebSite schema claiming one without a real,
// working search URL gets the sitelinks-searchbox eligibility rejected (or
// worse, flagged) rather than just ignored. This still establishes the
// site's name/URL as a distinct entity for brand-query knowledge panels.
const WEBSITE_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: "FundedNest",
  url: SITE_URL,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jakarta.variable} ${jetbrainsMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:bg-surface focus:px-3 focus:py-2 focus:text-sm">
          Skip to content
        </a>
        <GoogleAnalytics />
        <JsonLd data={[ORGANIZATION_JSON_LD, WEBSITE_JSON_LD]} />
        <div id="main-content" className="contents">
          {children}
        </div>
        <CookieConsent />
        <Toaster />
        <ConfirmDialogHost />
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
