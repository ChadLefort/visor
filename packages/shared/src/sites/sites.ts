import * as z from 'zod/mini';

import { LOOPBACK_HOSTS } from '../network';
import { WebUrlSchema } from '../wire';

export const SiteSchema = z.object({
  id: z.string(),
  title: z.string(),
  address: z.optional(WebUrlSchema),
  localUrl: z.string(),
  running: z.boolean(),
  icon: z.optional(z.string()),
  localIcon: z.optional(z.string()),
  owner: z.optional(
    z.object({
      key: z.string(),
      label: z.string(),
      service: z.optional(z.string()),
      localhost: z.optional(z.string()),
    }),
  ),
});

export type Site = z.infer<typeof SiteSchema>;

export const SitesSchema = z.object({
  sites: z.array(SiteSchema),
  apis: z.array(z.string()),
  origins: z.record(z.string(), WebUrlSchema),
});

export const siteId = (address: string) => {
  const url = URL.parse(address);

  if (!url) return undefined;

  return LOOPBACK_HOSTS.includes(url.hostname)
    ? `localhost-${url.port || (url.protocol === 'https:' ? 443 : 80)}`
    : url.hostname;
};

export const VISOR_TITLE = 'Visor';
export const SITE_TICKET_PARAM = 'visor-site-ticket';

export const isPrivateIPv4 = (host: string) => {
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

const isLocalHost = (host: string) =>
  LOOPBACK_HOSTS.includes(host) ||
  host.endsWith('.localhost') ||
  host.endsWith('.local') ||
  isPrivateIPv4(host);

export const isVisorPage = (title: string, address: string) => {
  const host = URL.parse(address)?.hostname.toLowerCase();

  // Reject parser-rewritten hosts like IPv4 shorthand `10.0.0` to match iOS URL parsing.
  return (
    title === VISOR_TITLE &&
    host !== undefined &&
    address.toLowerCase().includes(host) &&
    isLocalHost(host)
  );
};
