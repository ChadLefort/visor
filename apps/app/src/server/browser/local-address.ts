import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const ranges = (subnets: [string, number][]) => {
  const list = new BlockList();

  for (const [base, prefix] of subnets) {
    list.addSubnet(base, prefix, isIP(base) === 6 ? 'ipv6' : 'ipv4');
  }

  return list;
};

// oxlint-disable-next-line visor/comments -- node BlockList matches IPv4-mapped IPv6 against IPv4 ranges
// BlockList reads an IPv4-mapped IPv6 address, like ::ffff:127.0.0.1, against the IPv4 ranges.
const THIS_COMPUTER = ranges([
  ['127.0.0.0', 8],
  ['0.0.0.0', 32],
  ['::', 128],
  ['::1', 128],
]);

// oxlint-disable-next-line visor/comments -- IANA special-purpose registry
// IANA's special-purpose ranges that aren't globally reachable, with multicast, 6to4, Teredo and
// SIIT's IPv4-translated addresses.
const NOT_PUBLIC = ranges([
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
  ['::', 96],
  ['::ffff:0:0:0', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
  ['5f00::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
]);

const NAT64_PREFIX = '64:ff9b::';
const NAT64 = ranges([[NAT64_PREFIX, 96]]);

// oxlint-disable-next-line visor/comments -- RFC 6052 NAT64 layout
// NAT64 (RFC 6052) carries the IPv4 address it reaches in its last 32 bits, which URL writes as
// at most two groups after the prefix.
const nat64Target = (address: string) => {
  const groups = address.slice(NAT64_PREFIX.length).split(':').filter(Boolean);

  return `::ffff:${['0', '0', ...groups].slice(-2).join(':')}`;
};

const ipAddress = (hostname: string) => hostname.replace(/\.$/, '').replace(/^\[(.*)\]$/, '$1');

const inRanges = (list: BlockList, address: string) => {
  const family = isIP(address);

  return family !== 0 && list.check(address, family === 4 ? 'ipv4' : 'ipv6');
};

const isLocalhostName = (hostname: string) => {
  const host = hostname.replace(/\.$/, '');

  return host === 'localhost' || host.endsWith('.localhost');
};

export const isThisComputer = (hostname: string) =>
  isLocalhostName(hostname) || inRanges(THIS_COMPUTER, ipAddress(hostname));

export const isPrivateHost = (hostname: string) => {
  const address = ipAddress(hostname);

  return (
    isLocalhostName(hostname) ||
    inRanges(NOT_PUBLIC, inRanges(NAT64, address) ? nat64Target(address) : address)
  );
};

export type ResolveHost = (hostname: string) => Promise<string[]>;

export const resolveHost: ResolveHost = async (hostname) =>
  (await lookup(hostname, { all: true })).map(({ address }) => address);

// oxlint-disable-next-line visor/comments -- URL refuses zoned IPv6 addresses
// A resolver answers bare addresses; URL writes them the way the checks above read hosts. A
// link-local answer can carry a zone, like fe80::1%en0, which URL refuses.
const urlHost = (address: string) => {
  const bare = address.replace(/%.*$/, '');

  return new URL(`http://${isIP(bare) === 6 ? `[${bare}]` : bare}`).hostname;
};

/** A URL hostname with every address it resolves to, so a name can't hide where it leads. */
export const reachedHosts = async (hostname: string, resolve: ResolveHost) => {
  if (isIP(hostname.replaceAll(/^\[|\]$/g, ''))) return [hostname];

  const addresses = await resolve(hostname).catch(() => []);

  return [hostname, ...addresses.map(urlHost)];
};

type PublicRequest = { url: string; headers: Record<string, string>; tls?: { serverName: string } };

// oxlint-disable-next-line visor/comments -- fetch re-resolves names (DNS rebinding)
/**
 * An http or https URL as one request per address its host has, each naming that address, or none
 * when any address is private or the name has none. fetch resolves a name again by itself, and
 * the name can answer differently by then.
 */
export const publicRequests = async (
  url: string,
  resolve: ResolveHost,
): Promise<PublicRequest[]> => {
  const target = URL.parse(url);

  if (!target || !['http:', 'https:'].includes(target.protocol)) return [];

  const hosts = await reachedHosts(target.hostname, resolve);

  if (hosts.some(isPrivateHost)) return [];

  if (isIP(ipAddress(target.hostname))) return [{ url, headers: {} }];

  return hosts.slice(1).map((address) => {
    const pinned = new URL(target);

    pinned.hostname = address;

    return {
      url: pinned.href,
      headers: { Host: target.host },
      tls: { serverName: target.hostname.replace(/\.$/, '') },
    };
  });
};

export const publicUrl = async (url: string, resolve: ResolveHost) =>
  (await publicRequests(url, resolve)).length > 0 ? url : undefined;
