import * as z from 'zod/mini';

import { PortSchema } from '../network';
import { WebUrlSchema } from '../wire';

export const ServiceIdSchema = z.string().check(z.maxLength(128), z.regex(/^[a-z0-9][a-z0-9_-]*$/));

export const ManagedServiceSchema = z.object({
  id: z.string(),
  kind: z.enum(['api', 'client']),
  dependencies: z.array(z.string()),
  setupFiles: z.array(z.string()),
});

export type ManagedService = z.infer<typeof ManagedServiceSchema>;

export const PROXY_ROUTE_KEY_LENGTH = 20;

export const proxyRouteName = (key: string, service: string) => `${key}-${service}`;

const ROUTE_NAME = new RegExp(`^[a-f\\d]{${PROXY_ROUTE_KEY_LENGTH}}-([^@]+)(?:@[\\w-]+)?$`);

export const proxyRouteService = (name: string) => {
  const service = ROUTE_NAME.exec(name)?.[1];

  return service && ServiceIdSchema.safeParse(service).success ? service : undefined;
};

/**
 * The managed proxy's Traefik dashboard, on port 80. Worktree hosts always have three labels before
 * `.localhost` (host, service and repository or domain), so none can take these two.
 */
export const PROXY_DASHBOARD_HOST = 'proxy.visor.localhost';

export const ManagedEndpointSchema = z.object({
  service: ServiceIdSchema,
  port: PortSchema,
  origin: z.string(),
});

export type ManagedEndpoint = z.infer<typeof ManagedEndpointSchema>;

export const ManagedPhoneSchema = z.object({
  service: ServiceIdSchema,
  port: PortSchema,
  urls: z.array(WebUrlSchema),
});

export type ManagedPhone = z.infer<typeof ManagedPhoneSchema>;
