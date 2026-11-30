import { env } from './env';

/**
 * Every origin allowed to make authenticated (cookie/credentialed) requests
 * against this API - both the HTTP CORS check (app.ts) and Socket.IO's own
 * CORS config (sockets/index.ts) need the exact same list, so it's computed
 * once here rather than duplicated. CLIENT_URL/ADMIN_URL cover the primary
 * (canonical) domain; ADDITIONAL_ALLOWED_ORIGINS is a comma-separated list
 * for every other domain that should keep working side-by-side with it -
 * e.g. a previous domain kept alive after a rebrand, so traders who still
 * have it bookmarked don't get silently CORS-blocked.
 */
export function getAllowedOrigins(): string[] {
  const additional = env.ADDITIONAL_ALLOWED_ORIGINS
    ? env.ADDITIONAL_ALLOWED_ORIGINS.split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
    : [];
  return [env.CLIENT_URL, env.ADMIN_URL, ...additional];
}
