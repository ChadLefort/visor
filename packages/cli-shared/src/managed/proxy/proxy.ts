import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath, rm } from 'node:fs/promises';
import { get } from 'node:http';
import { basename, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { HELD_LOCK, SHARED_LOCK_RETRIES, writeJsonFile } from '@visor/cli-shared/json-file';
import {
  PROXY_DASHBOARD_HOST,
  PROXY_ROUTE_KEY_LENGTH,
  proxyRouteName,
} from '@visor/shared/cli/managed-services';
import type { ManagedEndpoint as Endpoint } from '@visor/shared/cli/managed-services';
import { isMissing } from '@visor/shared/fs-errors';
import { JsonObjectSchema, ObjectOrEmptySchema } from '@visor/shared/wire';
import { execa } from 'execa';
import lockfile from 'proper-lockfile';
import * as z from 'zod/mini';

import { ComposeSchema } from '../containers/project';
import { ContainerFailure, runContainer } from '../containers/run';
import type { ContainerRun } from '../containers/run';
import { ManagedError, PROXY_HOST, PROXY_NAME } from '../provider';
import type { ManagedProvider } from '../provider';
import { workspaceFiles } from '../workspace-files';

export type Routing = { host: string; repo: string; key: string };

export const validateHost = (host: unknown) => {
  if (
    host !== undefined &&
    (typeof host !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host))
  ) {
    throw new ManagedError(
      'host must be a DNS label: 1-63 lowercase letters, digits or internal hyphens.',
    );
  }
};

const dnsLabel = (value: string) =>
  value
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, '-')
    .slice(0, 63)
    .replaceAll(/^-+|-+$/g, '') || 'repo';

const SavedRoutingSchema = z.object({ repo: z.string(), key: z.string() });

const RoutingSchema = z.extend(SavedRoutingSchema, { host: z.string().check(z.minLength(1)) });

const routingFile = async (workspace: string) => (await workspaceFiles(workspace)).routing;

export const readRouting = async (workspace: string): Promise<Routing | undefined> => {
  const path = await routingFile(workspace);

  const contents = await readFile(path, 'utf8').catch((error: unknown) => {
    if (!isMissing(error)) throw error;
  });

  return contents ? z.safeParse(RoutingSchema, JSON.parse(contents)).data : undefined;
};

export const hasRouting = async (workspace: string) => {
  try {
    const contents: unknown = JSON.parse(await readFile(await routingFile(workspace), 'utf8'));

    return z.safeParse(SavedRoutingSchema, contents).success;
  } catch (error) {
    if (isMissing(error)) return false;

    throw error;
  }
};

export const saveRouting = async (workspace: string, host?: string, sourceRepo?: string) => {
  validateHost(host);

  if (host === undefined && sourceRepo === undefined) return readRouting(workspace);

  const path = await routingFile(workspace);

  const release = await lockfile.lock(path, {
    realpath: false,
    retries: { retries: 20, minTimeout: 20 },
  });

  try {
    const existing = await readRouting(workspace);

    if (existing) {
      if (host !== undefined && existing.host !== host) {
        throw new ManagedError(`This workspace already uses host ${existing.host}.`);
      }

      return existing;
    }

    const saved: unknown = JSON.parse(await readFile(path, 'utf8').catch(() => '{}'));
    const savedRepo = z.safeParse(z.pick(SavedRoutingSchema, { repo: true }), saved).data?.repo;

    const common = (
      await execa('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
        cwd: workspace,
      })
    ).stdout.trim();

    const routing = {
      host,
      repo: savedRepo ?? dnsLabel(basename(sourceRepo ?? dirname(common))),
      key: createHash('sha256')
        .update(await realpath(workspace))
        .digest('hex')
        .slice(0, PROXY_ROUTE_KEY_LENGTH),
    };

    if (!writeJsonFile(path, routing)) throw new ManagedError('Could not save workspace host.');

    return host ? { ...routing, host } : undefined;
  } finally {
    await release();
  }
};

export const serviceOrigin = (
  { hosts }: Pick<ManagedProvider, 'hosts'>,
  routing: Routing | undefined,
  service: string,
  port: number,
) => {
  if (!routing) return `http://127.0.0.1:${port}`;

  return hosts
    ? `http://${routing.host}.${hosts.services[service] ?? service}.${hosts.domain}.localhost`
    : `http://${routing.host}.${dnsLabel(service)}.${routing.repo}.localhost`;
};

// oxlint-disable-next-line visor/comments
// The route files and lock keep the directory they had before the proxy's rename, which running proxies
// mount and running stacks have already written to.
export const proxyDirectory = () => sharedStatePath('managed-proxy');

const startProxy = async (run: ContainerRun) => {
  try {
    await run('docker', ['start', PROXY_NAME]);
  } catch (error) {
    if (
      error instanceof ManagedError &&
      /port.*(?:in use|allocated)|address already in use/i.test(error.message)
    ) {
      throw new ManagedError(
        'Port 80 is already in use. Check another Traefik container, a web server, or Docker port bindings (lsof -nP -iTCP:80 -sTCP:LISTEN).',
      );
    }

    throw error;
  }
};

// Kiri's engine runs as the user, and macOS lets only root bind a port under 1024 to one address, so
// there the proxy takes port 80 on every interface instead of loopback alone.
const publishedPort = async (run: ContainerRun) =>
  (await run('docker', ['info', '--format', '{{.OperatingSystem}}'])).stdout.trim() === 'Kiri'
    ? '80:80'
    : '127.0.0.1:80:80';

const createProxy = async (directory: string, run: ContainerRun) =>
  run('docker', [
    'create',
    '--name',
    PROXY_NAME,
    // Docker Desktop groups containers by Compose project, so the proxy lists under Visor's.
    '--label',
    'com.docker.compose.project=visor',
    '--label',
    'com.docker.compose.service=managed-proxy',
    '--restart',
    'unless-stopped',
    '--publish',
    await publishedPort(run),
    '--network',
    PROXY_NAME,
    '--volume',
    '/var/run/docker.sock:/var/run/docker.sock:ro',
    '--volume',
    `${directory}:/etc/traefik/dynamic:ro`,
    '--label',
    'traefik.enable=true',
    '--label',
    `traefik.http.routers.dashboard.rule=Host(\`${PROXY_DASHBOARD_HOST}\`)`,
    '--label',
    'traefik.http.routers.dashboard.entrypoints=web',
    '--label',
    'traefik.http.routers.dashboard.service=api@internal',
    'traefik:v3.7.15',
    '--api.dashboard=true',
    '--entrypoints.web.address=:80',
    '--providers.docker=true',
    '--providers.docker.exposedbydefault=false',
    '--providers.file.directory=/etc/traefik/dynamic',
    '--providers.file.watch=true',
  ]);

// Workspace containers reach the proxy by PROXY_HOST on their own stack network.
const connectProxy = (network: string, run: ContainerRun) =>
  run('docker', ['network', 'connect', '--alias', PROXY_HOST, network, PROXY_NAME]);

const withProxyLock = async <T>(action: () => Promise<T>) => {
  const directory = proxyDirectory();

  await mkdir(directory, { recursive: true });

  const release = await lockfile.lock(directory, { ...HELD_LOCK, retries: SHARED_LOCK_RETRIES });

  try {
    return await action();
  } finally {
    await release();
  }
};

export const ensureProxy = (run: ContainerRun = runContainer) =>
  withProxyLock(async () => {
    const directory = proxyDirectory();

    const network = await run('docker', [
      'network',
      'ls',
      '--filter',
      `name=^${PROXY_NAME}$`,
      '--format',
      '{{.Name}}',
    ]);

    if (!network.stdout.trim()) await run('docker', ['network', 'create', PROXY_NAME]);

    const container = await run('docker', [
      'ps',
      '--all',
      '--filter',
      `name=^/${PROXY_NAME}$`,
      '--format',
      '{{.State}}',
    ]);

    if (container.stdout.trim() !== 'running') {
      if (!container.stdout.trim()) await createProxy(directory, run);

      await startProxy(run);
    }
  });

export const removeRoutes = async (workspace: string) => {
  const routing = await readRouting(workspace);

  if (routing) await rm(join(proxyDirectory(), `${routing.key}.yaml`), { force: true });
};

export const writeRoutes = async (
  routing: Routing,
  endpoints: Endpoint[],
  target = 'host.docker.internal',
  port?: number,
) => {
  const routers: Record<string, { rule: string; entryPoints: string[]; service: string }> = {};
  const services: Record<string, { loadBalancer: { servers: { url: string }[] } }> = {};

  for (const endpoint of endpoints) {
    const id = proxyRouteName(routing.key, endpoint.service);

    routers[id] = {
      rule: `Host(\`${new URL(endpoint.origin).hostname}\`)`,
      entryPoints: ['web'],
      service: id,
    };
    services[id] = {
      loadBalancer: { servers: [{ url: `http://${target}:${port ?? endpoint.port}` }] },
    };
  }

  await mkdir(proxyDirectory(), { recursive: true });

  // JSON is valid YAML.
  if (
    !writeJsonFile(join(proxyDirectory(), `${routing.key}.yaml`), { http: { routers, services } })
  ) {
    throw new ManagedError('Could not write proxy routes.');
  }

  return { routers, services };
};

type DesiredRoutes = Awaited<ReturnType<typeof writeRoutes>>;

type RawData = { status?: number; body: string } | undefined;

export const traefikRawData = (port = 80) =>
  new Promise<RawData>((resolve) => {
    const request = get(
      {
        host: '127.0.0.1',
        port,
        path: '/api/rawdata',
        headers: { Host: PROXY_DASHBOARD_HOST },
        timeout: 2000,
      },
      (response) => {
        let body = '';

        response.setEncoding('utf8');
        response.on('error', () => resolve(undefined));
        response.on('data', (chunk: string) => {
          body += chunk;

          if (body.length > 1_000_000) {
            resolve(undefined);
            request.destroy();
          }
        });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      },
    );

    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(undefined));
  });

export type ProxyProbe = {
  rawData: () => Promise<RawData>;
  sleep: (ms: number) => Promise<unknown>;
};

export const traefikProbe: ProxyProbe = { rawData: () => traefikRawData(), sleep };

const RawDataSchema = z.object({
  routers: ObjectOrEmptySchema,
  services: ObjectOrEmptySchema,
});

const EnabledRouterSchema = z.object({ status: z.literal('enabled') });

const EnabledServiceSchema = z.object({
  status: z.literal('enabled'),
  loadBalancer: z.object({ servers: z.unknown() }),
});

const routesReady = async (desired: DesiredRoutes, probe: ProxyProbe) => {
  const response = await probe.rawData();

  if (response?.status !== 200) return false;

  try {
    const parsed = z.safeParse(RawDataSchema, JSON.parse(response.body));

    if (!parsed.success) return false;

    const { routers, services } = parsed.data;

    return Object.entries(desired.routers).every(([name, router]) => {
      const service = z.safeParse(EnabledServiceSchema, services[`${router.service}@file`]);

      return (
        z.safeParse(EnabledRouterSchema, routers[`${name}@file`]).success &&
        service.success &&
        JSON.stringify(service.data.loadBalancer.servers) ===
          JSON.stringify(desired.services[router.service]?.loadBalancer.servers)
      );
    });
  } catch {
    return false;
  }
};

const waitForRoutes = async (desired: DesiredRoutes, tries: number, probe: ProxyProbe) => {
  for (let attempt = 0; attempt < tries; attempt++) {
    if (await routesReady(desired, probe)) return true;

    if (attempt + 1 < tries) await probe.sleep(250);
  }

  return false;
};

export const awaitRoutes = async (
  desired: DesiredRoutes,
  run: ContainerRun = runContainer,
  probe = traefikProbe,
) => {
  const hostnames = Object.values(desired.routers).map(({ rule }) => rule.slice(6, -2));

  if (!hostnames.length || (await waitForRoutes(desired, 20, probe))) return;

  // Docker Desktop's file sharing can miss a watcher event for a newly published route file.
  const recovered = await withProxyLock(async () => {
    if (await routesReady(desired, probe)) return true;

    await run('docker', ['restart', PROXY_NAME]);

    return waitForRoutes(desired, 40, probe);
  });

  if (recovered) return;

  throw new ManagedError(
    `The proxy isn't serving ${hostnames.join(', ')}. Check the ${PROXY_NAME} routes and upstream service logs.`,
  );
};

// Separate stack networks keep repeated service names from resolving into another workspace.
const stackNetwork = (project: string) => `${project}_default`;

export const joinProxy = async (project: string, run: ContainerRun, preparing = false) => {
  const proxy = await run('docker', [
    'ps',
    '--all',
    '--filter',
    `name=^/${PROXY_NAME}$`,
    '--quiet',
  ]);

  if (!proxy.stdout.trim() && preparing) return;

  const networks = await run('docker', [
    'inspect',
    '--format',
    '{{json .NetworkSettings.Networks}}',
    PROXY_NAME,
  ]);

  const parsedNetworks = z.safeParse(JsonObjectSchema, JSON.parse(networks.stdout));

  if (parsedNetworks.success && Object.hasOwn(parsedNetworks.data, stackNetwork(project))) return;

  await connectProxy(stackNetwork(project), run);
};

// Compose can only delete a stack's network once nothing else is attached. A proxy that isn't on
// it, or isn't there at all, has already left.
export const leaveProxy = async (project: string, run: ContainerRun) => {
  await run('docker', ['network', 'disconnect', stackNetwork(project), PROXY_NAME]).catch(
    (error: unknown) => {
      if (
        !(error instanceof ContainerFailure) ||
        !/is not connected|No such container|network \S+ not found/i.test(error.output)
      ) {
        throw error;
      }
    },
  );
};

export const routeCompose = (
  compose: Record<string, unknown>,
  provider: Pick<ManagedProvider, 'hosts'>,
  routing: Routing | undefined,
  ports: Record<string, number>,
) => {
  if (!routing) return compose;

  const document = z.parse(ComposeSchema, compose);
  const workspace = document.services.workspace;

  if (!workspace) throw new ManagedError('Managed Compose requires a workspace service.');

  // A workspace with fixed names forwards its own port 80 to the proxy, so they resolve to itself.
  if (provider.hosts) {
    workspace.extra_hosts = Object.keys(provider.hosts.services).map(
      (service) => `${new URL(serviceOrigin(provider, routing, service, 80)).hostname}:127.0.0.1`,
    );
  }

  workspace.labels = {
    ...workspace.labels,
    'traefik.enable': String(Object.keys(ports).length > 0),
  };

  for (const [service, port] of Object.entries(ports)) {
    const id = proxyRouteName(routing.key, service);
    const domain = new URL(serviceOrigin(provider, routing, service, port)).hostname;

    workspace.labels[`traefik.http.routers.${id}.rule`] = `Host(\`${domain}\`)`;
    workspace.labels[`traefik.http.routers.${id}.entrypoints`] = 'web';
    workspace.labels[`traefik.http.routers.${id}.service`] = id;
    workspace.labels[`traefik.http.services.${id}.loadbalancer.server.port`] = String(port);
  }

  return document;
};
