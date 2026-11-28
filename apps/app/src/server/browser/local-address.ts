import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

import { LOOPBACK_HOSTS } from '@visor/shared/network';
import { isPrivateIPv4 } from '@visor/shared/sites';

// The IPv4 address inside an IPv4-mapped IPv6 host, which URL writes as two hex groups.
const mappedIpv4 = (host: string) => {
  const groups = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(host);

  if (!groups) return host;

  const [high, low] = [Number.parseInt(groups[1] ?? '', 16), Number.parseInt(groups[2] ?? '', 16)];

  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
};

export const isThisComputer = (hostname: string) => {
  const host = hostname.replace(/\.$/, '');
  const ipv4 = mappedIpv4(host);

  return (
    LOOPBACK_HOSTS.includes(host) ||
    host.endsWith('.localhost') ||
    host === '[::]' ||
    ipv4 === '0.0.0.0' ||
    /^127\.\d+\.\d+\.\d+$/.test(ipv4)
  );
};

/** This computer, or an address on a private network: unique local and link-local IPv6 included. */
export const isPrivateHost = (hostname: string) => {
  const host = hostname.replace(/\.$/, '');

  return (
    isThisComputer(host) || isPrivateIPv4(mappedIpv4(host)) || /^\[f(?:[cd]|e[89ab])/i.test(host)
  );
};

export type ResolveHost = (hostname: string) => Promise<string[]>;

export const resolveHost: ResolveHost = async (hostname) =>
  (await lookup(hostname, { all: true })).map(({ address }) => address);

// A resolver answers bare addresses; URL writes them the way the checks above read hosts.
const urlHost = (address: string) =>
  new URL(`http://${isIP(address) === 6 ? `[${address}]` : address}`).hostname;

/** A URL hostname with every address it resolves to, so a name can't hide where it leads. */
export const reachedHosts = async (hostname: string, resolve: ResolveHost) => {
  if (isIP(hostname.replace(/^\[|\]$/g, ''))) return [hostname];

  const addresses = await resolve(hostname).catch(
    () => /* A name that doesn't resolve reaches nothing a browser could load. */ [],
  );

  return [hostname, ...addresses.map(urlHost)];
};
