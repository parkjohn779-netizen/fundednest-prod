import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs";

const nextConfig: NextConfig = {
  output: "standalone",
  // Also set at the nginx layer for the docker-compose deployment path, but
  // set here too so the frontend is safe by default even if it's ever
  // deployed somewhere without nginx in front (Vercel, Railway, etc.) or
  // hit directly in dev/staging.
  // In production nginx serves the app and proxies /api and /socket.io under
  // the same origin, so nothing the browser does is cross-origin. Local dev
  // runs the frontend on :3000 and the API on :4000, which made every call
  // cross-origin and left local dev depending on CORS, CORP and the
  // browser's own cross-origin policy all lining up. They did not.
  //
  // Proxying /api in dev makes the two topologies match: the browser sees
  // same-origin requests locally exactly as it does in production, which
  // removes a class of bug that only ever appeared on developer machines.
  //
  // Production is untouched - the rewrite is dev-only, and nginx already
  // does this there.
  async rewrites() {
    if (process.env.NODE_ENV === "production") return [];
    const apiOrigin = process.env.DEV_API_ORIGIN || "http://localhost:4000";
    return [
      { source: "/api/:path*", destination: `${apiOrigin}/api/:path*` },
      { source: "/socket.io/:path*", destination: `${apiOrigin}/socket.io/:path*` },
    ];
  },

  async headers() {
    // No CSP existed anywhere in the app before this - helmet()'s default CSP
    // on the backend only ever lands on JSON API responses, which browsers
    // don't enforce as page-level CSP, so the actual HTML app had zero CSP
    // protection. This doesn't need to be watertight against every future
    // change (nonce-based strict-dynamic would be the gold standard, but
    // needs per-request middleware this app doesn't have yet) - even with
    // 'unsafe-inline' script/style (required for Next.js's own inline
    // hydration data and critical CSS), a restrictive connect-src/img-src
    // still blocks the exact exfiltration path that matters most: a future
    // XSS trying to fetch()/img-beacon a stolen token to an attacker-
    // controlled domain, which is why connect-src names its hosts rather than
    // allowing any https:. /api and /socket.io are same-origin in production
    // (nginx proxies both under the app's own domain - see nginx/nginx.conf),
    // so 'self' covers them without needing the actual API domain baked in.
    const csp = [
      "default-src 'self'",
      // 'unsafe-eval' and blob: are both required by the self-hosted
      // TradingView charting library (public/charting_library) - it JIT-
      // compiles indicator/study code (needs eval), and its actual chart
      // rendering runs inside a `blob:` iframe with a `blob:`-loaded Web
      // Worker (chartapi-local-backend.worker.*.js, confirmed by inspecting
      // the rendered iframe's src) - without these the terminal's chart
      // silently renders as a blank pane, since the browser drops the
      // iframe/worker with no console-visible error tied back to "the
      // chart." Confirmed by reproducing locally with NODE_ENV=production.
      // https://connect.facebook.net is the Meta Pixel loader, used on the
      // /ads landing page (see frontend/src/app/ads/page.tsx).
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://checkout.razorpay.com https://connect.facebook.net https://www.googletagmanager.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "worker-src 'self' blob:",
      `connect-src 'self' blob: https://*.razorpay.com https://*.sentry.io https://fundednest.in wss://fundednest.in https://*.google-analytics.com https://www.facebook.com ${process.env.CSP_EXTRA_CONNECT ?? ""}`.trim(),
      "frame-src 'self' blob: https://api.razorpay.com https://checkout.razorpay.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ');

    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(), camera=(), microphone=()" },
          // Dev-only: React's own debugging tooling uses eval() for better
          // stack traces (never in production, per React's own console
          // message) - enforcing the CSP in dev just spams the console
          // without protecting anything real, since a local dev server
          // isn't the thing being defended.
          ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: csp }] : []),
        ],
      },
    ];
  },
};

// withSentryConfig is safe to apply even without SENTRY_DSN set - it just
// skips uploading source maps if SENTRY_AUTH_TOKEN/SENTRY_ORG aren't present.
export default withSentryConfig(nextConfig, {
  silent: true,
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  webpack: { treeshake: { removeDebugLogging: true } },
});
