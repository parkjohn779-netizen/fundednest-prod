import dns from 'dns/promises';
import net from 'net';

/**
 * A user-supplied webhook URL is the first URL this server ever fetches on
 * a trader's behalf - without validation, an API key holder could point it
 * at an internal service (metadata endpoint, admin panel, database UI) and
 * use FundedNest' own server as an SSRF proxy into its private network.
 * This is a best-effort mitigation (blocks the common cases: loopback,
 * private/link-local ranges, the cloud metadata address, non-http(s)
 * schemes) - it resolves the hostname once at save time, which does not
 * fully defeat DNS rebinding, but that's an acceptable tradeoff for a
 * webhook feature at this scale rather than standing up an egress proxy.
 */
export async function assertSafeWebhookUrl(rawUrl: string): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Webhook URL is not a valid URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use http or https');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '169.254.169.254' || hostname === 'metadata.google.internal') {
    throw new Error('Webhook URL points to a disallowed host');
  }

  const addresses = net.isIP(hostname) ? [hostname] : (await dns.lookup(hostname, { all: true })).map((a) => a.address);
  for (const address of addresses) {
    if (isPrivateOrReservedIp(address)) {
      throw new Error('Webhook URL resolves to a private or reserved IP address');
    }
  }
}

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a === 100 // shared address space, includes CGNAT
    );
  }
  const lower = ip.toLowerCase();
  // An IPv4 address written as IPv6 reaches the same host, so judge it as IPv4.
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice('::ffff:'.length);
    return net.isIPv4(mapped) ? isPrivateOrReservedIp(mapped) : true;
  }
  return lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd');
}
