import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

// Anyone with the demo passcode can set an app URL, so it must not reach our own network.
const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3],
] as const) blocked.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

export const isBlockedAddress = (address: string) => blocked.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4');

export function appBaseUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return 'http://localhost:3000';
}

/** Turn a stored app URL into one that is safe to call. `sim://name` is a built-in test app. */
export async function resolveAppUrl(stored: string): Promise<string> {
  if (stored.startsWith('sim://')) return `${appBaseUrl()}/sim/${encodeURIComponent(stored.slice(6))}`;

  let url: URL;
  try {
    url = new URL(stored);
  } catch {
    throw new Error('Not a valid URL');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Use an http or https URL');

  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addresses.some((a) => isBlockedAddress(a.address))) throw new Error('That address is on a private network');
  return url.toString();
}
