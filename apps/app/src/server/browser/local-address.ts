import { LOOPBACK_HOSTS } from '@visor/shared/network';

// The IPv4 address inside an IPv4-mapped IPv6 host, which URL writes as two hex groups.
const mappedIpv4 = (host: string) => {
  const groups = /^\[::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})\]$/.exec(host);

  if (!groups) return host;

  const [high, low] = [Number.parseInt(groups[1] ?? '', 16), Number.parseInt(groups[2] ?? '', 16)];

  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
};

/** Whether a hostname URL has already normalised names this computer, by name or by address. */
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
