import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { IpReputationProvider, IpReputationResult } from './types';

const PRIVATE_IP_PATTERNS = [/^10\./, /^127\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[0-1])\./, /^::1$/, /^fc00:/];

/**
 * Default provider with no external dependency: recognizes private/loopback
 * ranges (never flagged) and otherwise reports "unknown" (not flagged) since
 * a real VPN/proxy/Tor determination requires a live IP intelligence feed.
 * Swap in IpQualityScoreProvider by setting IPQUALITYSCORE_API_KEY.
 */
export class HeuristicIpReputationProvider implements IpReputationProvider {
  async lookup(ip: string): Promise<IpReputationResult> {
    const isPrivate = PRIVATE_IP_PATTERNS.some((pattern) => pattern.test(ip));
    return { isVpn: false, isProxy: false, isTor: false, countryCode: isPrivate ? 'LOCAL' : undefined };
  }
}

export class IpQualityScoreProvider implements IpReputationProvider {
  async lookup(ip: string): Promise<IpReputationResult> {
    try {
      const res = await fetch(`https://ipqualityscore.com/api/json/ip/${env.IPQUALITYSCORE_API_KEY}/${ip}`);
      const data = (await res.json()) as {
        vpn?: boolean;
        proxy?: boolean;
        tor?: boolean;
        country_code?: string;
        ASN?: string;
      };
      return {
        isVpn: Boolean(data.vpn),
        isProxy: Boolean(data.proxy),
        isTor: Boolean(data.tor),
        countryCode: data.country_code,
        asn: data.ASN,
      };
    } catch (err) {
      logger.warn({ err, ip }, 'IPQualityScore lookup failed, defaulting to unflagged');
      return { isVpn: false, isProxy: false, isTor: false };
    }
  }
}

// A score at or above this is treated as an anonymized connection. GetIPIntel
// itself recommends 0.90 as the threshold above which false positives become
// rare (https://getipintel.net/free-proxy-vpn-tor-detection-api/).
const GETIPINTEL_FLAG_THRESHOLD = 0.9;

/**
 * Free, keyless VPN/proxy probability lookup (getipintel.net) - no signup or
 * API key required, only a contact email for their abuse-prevention rate
 * limiting (500 queries/day, 15/min). It reports a single 0-1 "anonymized
 * connection" probability rather than distinct vpn/proxy/tor flags, so a
 * flagged IP sets both isVpn and isProxy (we can't tell them apart from this
 * signal) - isTor is left false since Tor exit nodes aren't separately
 * identified. Coarser than a dedicated IPQualityScore lookup, but real
 * signal instead of the Heuristic provider's private-IP-only check.
 */
export class GetIpIntelProvider implements IpReputationProvider {
  async lookup(ip: string): Promise<IpReputationResult> {
    try {
      const url = `https://check.getipintel.net/check.php?ip=${ip}&contact=${encodeURIComponent(env.SEED_ADMIN_EMAIL)}&format=json`;
      const res = await fetch(url);
      const data = (await res.json()) as { status?: string; result?: string };
      if (data.status !== 'success') throw new Error(`getipintel status: ${data.status}`);

      const score = Number.parseFloat(data.result ?? '-1');
      if (!Number.isFinite(score) || score < 0) throw new Error(`getipintel invalid result: ${data.result}`);

      const flagged = score >= GETIPINTEL_FLAG_THRESHOLD;
      return { isVpn: flagged, isProxy: flagged, isTor: false };
    } catch (err) {
      logger.warn({ err, ip }, 'GetIPIntel lookup failed, defaulting to unflagged');
      return { isVpn: false, isProxy: false, isTor: false };
    }
  }
}

export function getIpReputationProvider(): IpReputationProvider {
  if (env.IPQUALITYSCORE_API_KEY) return new IpQualityScoreProvider();
  return new GetIpIntelProvider();
}
