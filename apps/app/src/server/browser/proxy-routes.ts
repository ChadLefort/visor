import { proxyRouteService } from '@visor/shared/cli/managed-services';
import * as z from 'zod/mini';

const ProxyDataSchema = z.object({
  routers: z.optional(
    z.record(
      z.string(),
      z.object({
        rule: z.optional(z.string()),
        service: z.optional(z.string()),
        status: z.optional(z.string()),
      }),
    ),
  ),
  services: z.optional(
    z.record(
      z.string(),
      z.object({
        loadBalancer: z.optional(
          z.object({ servers: z.optional(z.array(z.object({ url: z.optional(z.string()) }))) }),
        ),
      }),
    ),
  ),
});

type ProxyData = z.infer<typeof ProxyDataSchema>;

export type ProxyRoute = { host: string; port?: number; service?: string };

// Workspace routes match one `.localhost` name each. A rule that matches more has no single address
// to offer, and a name from a container's label that leaves this machine isn't a local server.
const HOST_RULE = /^Host\(`([a-z\d.-]+\.localhost)`\)$/;

// Host processes sit behind `host.docker.internal`; a container's own address isn't a local port.
const localPort = (url: string | undefined) => {
  try {
    const { hostname, port } = new URL(url ?? '');

    return hostname === 'host.docker.internal' && port ? Number(port) : undefined;
  } catch {
    return undefined;
  }
};

// A router names its service without the provider when both come from the same one.
const serviceOf = (name: string, service: string, { services }: ProxyData) =>
  services?.[service.includes('@') ? service : `${service}${name.slice(name.lastIndexOf('@'))}`];

export const proxyRoutes = (data: unknown): ProxyRoute[] => {
  const parsed = ProxyDataSchema.safeParse(data);

  if (!parsed.success) return [];

  const routes = new Map<string, ProxyRoute>();

  for (const [name, { rule = '', service = '', status }] of Object.entries(
    parsed.data.routers ?? {},
  )) {
    const host = HOST_RULE.exec(rule)?.[1];

    if (!host || status !== 'enabled' || service.endsWith('@internal') || routes.has(host)) {
      continue;
    }

    const port = localPort(serviceOf(name, service, parsed.data)?.loadBalancer?.servers?.[0]?.url);
    const managed = proxyRouteService(service || name);

    routes.set(host, { host, ...(port ? { port } : {}), ...(managed ? { service: managed } : {}) });
  }

  return [...routes.values()].sort((a, b) => a.host.localeCompare(b.host));
};
