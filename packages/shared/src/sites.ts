import * as z from 'zod/mini';

import { LOOPBACK_HOSTS } from './network';

export const SiteSchema = z.object({
  id: z.string(),
  title: z.string(),
  address: z.optional(z.url({ protocol: /^https?$/ })),
  localUrl: z.string(),
  running: z.boolean(),
  icon: z.optional(z.string()),
  localIcon: z.optional(z.string()),
  owner: z.optional(
    z.object({
      key: z.string(),
      label: z.string(),
      service: z.optional(z.string()),
      /** Host mode's plain `localhost` address beside the site's proxy name, for what only localhost may load. */
      localhost: z.optional(z.string()),
    }),
  ),
});

export type Site = z.infer<typeof SiteSchema>;

export const SitesSchema = z.object({
  sites: z.array(SiteSchema),
  apis: z.array(z.string()),
  origins: z.record(z.string(), z.url({ protocol: /^https?$/ })),
});

export const siteId = (address: string) => {
  const url = URL.parse(address);

  if (!url) return undefined;

  return LOOPBACK_HOSTS.includes(url.hostname)
    ? `localhost-${url.port || (url.protocol === 'https:' ? 443 : 80)}`
    : url.hostname;
};

/** The title every Visor's page has, an agent's demo or another checkout's backend too. */
export const VISOR_TITLE = 'Visor';

const isPrivateIPv4 = (host: string) => {
  const parts = host.split('.');

  if (parts.length !== 4 || !parts.every((part) => /^\d+$/.test(part))) return false;

  const [first, second] = parts.map(Number);

  return (
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  );
};

// This computer or a name or private address on its network, where another Visor would run.
const isLocalHost = (host: string) =>
  LOOPBACK_HOSTS.includes(host) ||
  host.endsWith('.localhost') ||
  host.endsWith('.local') ||
  isPrivateIPv4(host);

/**
 * Whether a page looks like another Visor's: titled Visor at a local or private network address. The
 * server also asks it for Visor's app manifest; a phone keeps only what it saw.
 */
export const isVisorPage = (title: string, address: string) => {
  const host = URL.parse(address)?.hostname.toLowerCase();

  // A host the parser rewrote, like the IPv4 shorthand `10.0.0`, isn't taken as local, as the
  // iPhone, which reads the host as written, doesn't either.
  return (
    title === VISOR_TITLE &&
    host !== undefined &&
    address.toLowerCase().includes(host) &&
    isLocalHost(host)
  );
};
