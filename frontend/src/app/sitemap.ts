import type { MetadataRoute } from "next";
import { EDUCATION_ARTICLES } from "@/lib/educationData";

// `||` not `??`: a Docker ARG declared without a value at build time becomes
// an empty string, not undefined - `??` wouldn't catch that and `new
// URL('')` throws, failing the whole build.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

// lastModified is each route's real last-substantive-edit date (from git
// history), not build time - a sitemap where every URL always shows
// "modified right now" on every deploy is a signal crawlers learn to
// discount, and it was previously inconsistent with the honest,
// git-history-based dates already used for education articles below.
// Update the date here when a page's actual visible content changes -
// not on every unrelated deploy.
const routes = [
  { path: "", priority: 1, changeFrequency: "daily" as const, lastModified: "2026-08-01" },
  { path: "/pricing", priority: 0.9, changeFrequency: "weekly" as const, lastModified: "2026-08-02" },
  { path: "/challenges", priority: 0.9, changeFrequency: "weekly" as const, lastModified: "2026-08-05" },
  { path: "/payouts", priority: 0.8, changeFrequency: "daily" as const, lastModified: "2026-08-02" },
  { path: "/how-it-works", priority: 0.8, changeFrequency: "monthly" as const, lastModified: "2026-08-05" },
  { path: "/education", priority: 0.7, changeFrequency: "weekly" as const, lastModified: "2026-08-01" },
  { path: "/faq", priority: 0.7, changeFrequency: "monthly" as const, lastModified: "2026-08-02" },
  { path: "/about", priority: 0.6, changeFrequency: "monthly" as const, lastModified: "2026-08-05" },
  { path: "/trust", priority: 0.6, changeFrequency: "monthly" as const, lastModified: "2026-08-05" },
  { path: "/contact", priority: 0.5, changeFrequency: "yearly" as const, lastModified: "2026-08-03" },
  { path: "/support", priority: 0.5, changeFrequency: "yearly" as const, lastModified: "2026-08-05" },
  { path: "/status", priority: 0.4, changeFrequency: "daily" as const, lastModified: "2026-08-14" },
  { path: "/verify", priority: 0.4, changeFrequency: "monthly" as const, lastModified: "2026-08-14" },
  { path: "/terms", priority: 0.3, changeFrequency: "yearly" as const, lastModified: "2026-08-05" },
  { path: "/privacy", priority: 0.3, changeFrequency: "yearly" as const, lastModified: "2026-11-02" },
  { path: "/refund-policy", priority: 0.3, changeFrequency: "yearly" as const, lastModified: "2026-08-01" },
  { path: "/risk-disclosure", priority: 0.3, changeFrequency: "yearly" as const, lastModified: "2026-08-01" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const staticEntries = routes.map((route) => ({
    url: `${SITE_URL}${route.path}`,
    lastModified: new Date(route.lastModified),
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
  const educationEntries = EDUCATION_ARTICLES.map((article) => ({
    url: `${SITE_URL}/education/${article.slug}`,
    // The article's own real publish date, not build time - a sitemap
    // where every single URL always shows "modified right now" on every
    // deploy is a signal crawlers learn to discount; these actually only
    // change when the content does.
    lastModified: new Date(article.publishedAt),
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));
  return [...staticEntries, ...educationEntries];
}
