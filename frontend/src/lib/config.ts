// `||` not `??`: a Docker ARG declared without a value at build time becomes
// an empty string, not undefined - `??` wouldn't fall back to the default.
const CONFIGURED_API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api";

/**
 * Where to reach the API.
 *
 * A RELATIVE value (e.g. `/api`) is what you want in the browser: the
 * request stays same-origin and is resolved by nginx in production or the
 * dev rewrite locally, which avoids CORS entirely.
 *
 * But several pages under (site) fetch during server rendering and static
 * generation, and a relative URL has no origin to resolve against there.
 * `fetch("/api/...")` on the server does not fail fast - it hangs, which
 * surfaces as a page that "took more than 60 seconds" and fails the build
 * with nothing pointing at the cause.
 *
 * So a relative value is made absolute on the server only. This also
 * mirrors how a real deployment behaves: browser traffic goes through the
 * proxy, server-side calls talk to the service directly.
 */
export const API_URL =
  typeof window === "undefined" && CONFIGURED_API_URL.startsWith("/")
    ? `${process.env.INTERNAL_API_ORIGIN || "http://localhost:4000"}${CONFIGURED_API_URL}`
    : CONFIGURED_API_URL;

export const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:4000";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
