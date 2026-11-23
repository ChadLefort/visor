import * as z from 'zod/mini';

import { PortSchema } from './network';

/** A managed workspace's service, like `api` or `web`, as visor names it. */
export const ServiceIdSchema = z.string().check(z.maxLength(128), z.regex(/^[a-z0-9][a-z0-9_-]*$/));

export const ManagedServiceSchema = z.object({
  id: z.string(),
  kind: z.enum(['api', 'client']),
  dependencies: z.array(z.string()),
  setupFiles: z.array(z.string()),
});

export type ManagedService = z.infer<typeof ManagedServiceSchema>;

/**
 * The managed proxy's Traefik dashboard, on port 80. Worktree hosts always have three labels before
 * `.localhost` (host, service and repository or domain), so none can take these two.
 */
export const PROXY_DASHBOARD_HOST = 'proxy.visor.localhost';

export const ManagedEndpointSchema = z.object({
  service: z.string(),
  port: PortSchema,
  origin: z.string(),
});

export type ManagedEndpoint = z.infer<typeof ManagedEndpointSchema>;

export const ManagedPhoneSchema = z.object({
  service: ServiceIdSchema,
  port: PortSchema,
  urls: z.array(z.url({ protocol: /^https?$/ })),
});

export type ManagedPhone = z.infer<typeof ManagedPhoneSchema>;
