import type { MetadataRoute } from "next";

// `||` not `??`: a Docker ARG declared without a value at build time becomes
// an empty string, not undefined - `??` wouldn't catch that and `new
// URL('')` throws, failing the whole build.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Auth flows are thin, user-specific, and offer nothing worth
      // ranking - crawling them just spends crawl budget that should go to
      // actual content pages, and login/register pages showing up in
      // search results is a common source of "why does this random page
      // rank" confusion for users searching the brand name.
      disallow: ["/dashboard", "/admin", "/checkout", "/login", "/register", "/forgot-password", "/reset-password", "/reset-required", "/verify-email"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
