import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, realpath, rm } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { HELD_LOCK, SHARED_LOCK_RETRIES, writeJsonFile } from '@visor/cli-shared/json-file';
import { ownsProcess, ProcessOwnerSchema } from '@visor/cli-shared/process/process-owner';
import type { ProcessOwner } from '@visor/cli-shared/process/process-owner';
import {
  PROXY_DASHBOARD_HOST,
  PROXY_ROUTE_KEY_LENGTH,
  proxyRouteName,
  proxyRouteService,
} from '@visor/shared/cli/managed-services';
import type { ManagedEndpoint as Endpoint } from '@visor/shared/cli/managed-services';
import { branchHost } from '@visor/shared/cli/managed-workspace';
import { writeFileAtomicSync } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';
import { JsonObjectSchema, ObjectOrEmptySchema } from '@visor/shared/wire';
import { execa } from 'execa';
import lockfile from 'proper-lockfile';
import * as z from 'zod/mini';

import { ComposeSchema } from '../containers/project';
import { ContainerFailure, PortInUseError, runContainer } from '../containers/run';
import type { ContainerRun } from '../containers/run';
import { localOrigin, ManagedError, PROXY_HOST, PROXY_IMAGE, PROXY_NAME } from '../provider';
import type { ManagedProvider } from '../provider';
import { workspaceFiles } from '../workspace-files';
import { traefikRawData } from './traefik-raw-data';
import type { RawData } from './traefik-raw-data';

export type Routing = {
  host: string;
  repo: string;
  key: string;
  workspace: string;
  automatic?: boolean;
};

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

const RoutingSchema = z.extend(SavedRoutingSchema, {
  host: z.string().check(z.minLength(1)),
  automatic: z.optional(z.boolean()),
});

const routingFile = async (workspace: string) => (await workspaceFiles(workspace)).routing;

export const readRouting = async (workspace: string): Promise<Routing | undefined> => {
  const path = await routingFile(workspace);

  const contents = await readFile(path, 'utf8').catch((error: unknown) => {
    if (!isMissing(error)) throw error;
  });

  const routing = contents ? z.safeParse(RoutingSchema, JSON.parse(contents)).data : undefined;

  return routing && { ...routing, workspace };
};

const git = async (cwd: string, args: string[]) =>
  (await execa('git', args, { cwd })).stdout.trim();

const canonical = (path: string) => realpath(path).catch(() => path);

const NamesSchema = z.object({
  names: z.array(z.object({ workspace: z.string(), repo: z.string(), host: z.string() })),
});

const namesFile = () => sharedStatePath('managed-names.json');

const readNames = async () =>
  z.safeParse(NamesSchema, JSON.parse(await readFile(namesFile(), 'utf8').catch(() => '{}'))).data
    ?.names ?? [];

// oxlint-disable-next-line visor/comments -- clones of one repository share its directory name, and providers' fixed names share a domain
// Names are kept machine-wide too, so another clone's worktrees, which `git worktree list` doesn't show, count.
const takenHosts = async (workspace: string, repo: string) => {
  const self = await canonical(workspace);

  const siblings = (await git(workspace, ['worktree', 'list', '--porcelain']))
    .split('\n')
    .flatMap((line) => (line.startsWith('worktree ') ? [line.slice('worktree '.length)] : []));

  const routings = await Promise.all(
    siblings.map(async (path) =>
      (await canonical(path)) === self ? undefined : readRouting(path).catch(() => undefined),
    ),
  );

  const clones = (await readNames()).filter(
    (name) => name.repo === repo && name.workspace !== self && existsSync(name.workspace),
  );

  return new Set([
    ...routings.flatMap((routing) => (routing ? [routing.host] : [])),
    ...clones.map(({ host }) => host),
  ]);
};

const recordName = async (workspace: string, repo: string, host: string) => {
  const names = (await readNames()).filter(
    (name) => name.workspace !== workspace && existsSync(name.workspace),
  );

  writeJsonFile(namesFile(), { names: [...names, { workspace, repo, host }] });
};

const freeHost = (base: string, taken: Set<string>) => {
  for (let suffix = 1; ; suffix++) {
    const host = suffix === 1 ? base : `${base.slice(0, 62 - String(suffix).length)}-${suffix}`;

    if (!taken.has(host)) return host;
  }
};

const defaultBase = async (workspace: string, common: string) => {
  const [directory, branch] = await Promise.all([
    git(workspace, ['rev-parse', '--absolute-git-dir']),
    execa('git', ['symbolic-ref', '--quiet', '--short', 'HEAD'], {
      cwd: workspace,
      reject: false,
    }).then(({ stdout }) => stdout.trim()),
  ]);

  return directory === common ? 'main' : branchHost(branch || basename(workspace));
};

export const saveRouting = async (
  workspace: string,
  host?: string,
  sourceRepo?: string,
): Promise<Routing> => {
  validateHost(host);

  const asked = (name: string) => name === host || new RegExp(`^${host}-\\d+$`).test(name);

  const settled = (existing: Routing | undefined) => {
    if (!existing || host === undefined) return existing;

    if (!existing.automatic && asked(existing.host)) return existing;

    if (existing.automatic) return undefined;

    throw new ManagedError(`This workspace already uses host ${existing.host}.`);
  };

  const saved = settled(await readRouting(workspace));

  if (saved) return saved;

  const common = await git(workspace, ['rev-parse', '--path-format=absolute', '--git-common-dir']);

  // oxlint-disable-next-line visor/comments -- two visors or terminals can name worktrees at the same moment
  // One lock for every naming on this machine, so two worktrees naming themselves at once can't take the same name.
  await mkdir(dirname(namesFile()), { recursive: true });

  const release = await lockfile.lock(namesFile(), {
    realpath: false,
    retries: SHARED_LOCK_RETRIES,
  });

  try {
    const existing = settled(await readRouting(workspace));

    if (existing) return existing;

    const path = await routingFile(workspace);
    const previous: unknown = JSON.parse(await readFile(path, 'utf8').catch(() => '{}'));
    const savedRepo = z.safeParse(z.pick(SavedRoutingSchema, { repo: true }), previous).data?.repo;

    const repo = savedRepo ?? dnsLabel(basename(sourceRepo ?? dirname(common)));

    const routing = {
      host: freeHost(
        host ?? (await defaultBase(workspace, common)),
        await takenHosts(workspace, repo),
      ),
      repo,
      key: createHash('sha256')
        .update(await realpath(workspace))
        .digest('hex')
        .slice(0, PROXY_ROUTE_KEY_LENGTH),
      ...(host === undefined ? { automatic: true } : {}),
    };

    writeJsonFile(path, routing);
    await recordName(await canonical(workspace), repo, routing.host);

    return { ...routing, workspace };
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
  if (!routing) return localOrigin(port);

  return hosts
    ? `http://${routing.host}.${hosts.services[service] ?? service}.${hosts.domain}.localhost`
    : `http://${routing.host}.${dnsLabel(service)}.${routing.repo}.localhost`;
};

// oxlint-disable-next-line visor/comments
// The route files and lock keep the directory they had before the proxy's rename, which running proxies
// mount and running stacks have already written to.
const proxyDirectory = () => sharedStatePath('managed-proxy');

const startProxy = async (run: ContainerRun) => {
  try {
    await run('docker', ['start', PROXY_NAME]);
  } catch (error) {
    if (error instanceof PortInUseError) {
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

// oxlint-disable-next-line visor/comments -- Docker Desktop names the host itself, and Docker Engine on Linux doesn't
const HOST_NAME =
  process.platform === 'linux' ? ['--add-host', 'host.docker.internal:host-gateway'] : [];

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
    ...HOST_NAME,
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
    PROXY_IMAGE,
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

const proxyState = async (run: ContainerRun) =>
  (
    await run('docker', [
      'ps',
      '--all',
      '--filter',
      `name=^/${PROXY_NAME}$`,
      '--format',
      '{{.State}}',
    ])
  ).stdout.trim();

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

    const state = await proxyState(run);

    if (state !== 'running') {
      if (!state) await createProxy(directory, run);

      await startProxy(run);
    }
  });

export const stopProxy = (run: ContainerRun = runContainer) =>
  withProxyLock(async () => {
    if ((await proxyState(run)) !== 'running') return false;

    await run('docker', ['stop', PROXY_NAME]);

    return true;
  });

const RouteFileSchema = z.object({
  http: z.object({ routers: z.record(z.string(), z.object({ rule: z.string() })) }),
});

const WORKTREE_COMMENT = '# worktree ';
const OWNER_COMMENT = '# owner ';

// oxlint-disable-next-line visor/comments -- the worktree and each of its services can be served by different processes
// One file per service, so a run that serves one service never rewrites or removes another's route.
export const routeFile = (key: string, service: string) =>
  join(proxyDirectory(), `${key}.${service}.yaml`);

const listRouteFiles = async () =>
  (
    await readdir(proxyDirectory()).catch((error: unknown) => {
      if (isMissing(error)) return [];

      throw error;
    })
  ).filter((name) => name.endsWith('.yaml'));

export const parseRouteFile = (text: string) => {
  const lines = text.split('\n');

  const comment = (prefix: string) =>
    lines.find((line) => line.startsWith(prefix))?.slice(prefix.length);

  const parsed = z.safeParse(
    RouteFileSchema,
    JSON.parse(lines.filter((line) => !line.startsWith('#')).join('\n')),
  );

  const owner = comment(OWNER_COMMENT);

  return {
    hosts: parsed.success
      ? Object.values(parsed.data.http.routers).flatMap(
          ({ rule }) => /^Host\(`([^`]+)`\)$/.exec(rule)?.[1] ?? [],
        )
      : [],
    workspace: comment(WORKTREE_COMMENT),
    owner: owner ? ProcessOwnerSchema.safeParse(JSON.parse(owner)).data : undefined,
  };
};

export const readRouteFiles = async () => {
  const directory = proxyDirectory();

  const files = await Promise.all(
    (await listRouteFiles()).map(async (name) => ({
      name,
      key: name.slice(0, name.indexOf('.')),
      ...parseRouteFile(await readFile(join(directory, name), 'utf8')),
    })),
  );

  return files.sort((left, right) => left.name.localeCompare(right.name));
};

export const PROXY_DASHBOARD = `http://${PROXY_DASHBOARD_HOST}/dashboard/`;

export const proxyStatus = async (run: ContainerRun = runContainer) => ({
  state: (await proxyState(run)) || 'missing',
  dashboard: PROXY_DASHBOARD,
  hosts: (await readRouteFiles()).flatMap(({ hosts }) => hosts).sort(),
});

export const removeRouteFiles = (names: string[]) =>
  Promise.all(names.map((name) => rm(join(proxyDirectory(), name), { force: true })));

const SingleFileSchema = z.object({
  http: z.object({
    routers: z.record(z.string(), JsonObjectSchema),
    services: z.record(z.string(), JsonObjectSchema),
  }),
});

// oxlint-disable-next-line visor/comments -- earlier versions wrote all of a worktree's routers to one file, which running stacks still serve
// Traefik disables a router two files define, and a change to one service must keep the others' routes, so the
// worktree's single file becomes a file per service first.
const splitSingleFile = async (key: string) => {
  const path = join(proxyDirectory(), `${key}.yaml`);

  const text = await readFile(path, 'utf8').catch((error: unknown) => {
    if (!isMissing(error)) throw error;
  });

  if (text === undefined) return;

  const lines = text.split('\n');
  const comments = lines.filter((line) => line.startsWith('#'));

  const parsed = z.safeParse(
    SingleFileSchema,
    JSON.parse(lines.filter((line) => !line.startsWith('#')).join('\n')),
  );

  for (const [id, router] of Object.entries(parsed.data?.http.routers ?? {})) {
    const service = proxyRouteService(id);
    const upstream = parsed.data?.http.services[id];

    if (!service || !upstream) continue;

    writeFileAtomicSync(
      routeFile(key, service),
      [
        ...comments,
        JSON.stringify(
          { http: { routers: { [id]: router }, services: { [id]: upstream } } },
          null,
          2,
        ),
        '',
      ].join('\n'),
      0o600,
    );
  }

  await rm(path, { force: true });
};

const liveOwner = async (path: string) => {
  const text = await readFile(path, 'utf8').catch((error: unknown) => {
    if (!isMissing(error)) throw error;
  });

  const owner = text === undefined ? undefined : parseRouteFile(text).owner;

  return owner && (await ownsProcess(owner)) ? owner : undefined;
};

export const removeRoutes = async (workspace: string, services?: string[]) => {
  const routing = await readRouting(workspace);

  if (!routing) return;

  await splitSingleFile(routing.key);

  const names = (await listRouteFiles()).filter(
    (name) =>
      name.startsWith(`${routing.key}.`) &&
      (!services || services.some((service) => name === `${routing.key}.${service}.yaml`)),
  );

  const held = await Promise.all(names.map((name) => liveOwner(join(proxyDirectory(), name))));

  await removeRouteFiles(names.filter((_, index) => !held[index]));
};

export const writeRoutes = async (
  routing: Routing,
  endpoints: Endpoint[],
  {
    target = 'host.docker.internal',
    port,
    owner,
  }: { target?: string; port?: number; owner?: ProcessOwner } = {},
) => {
  const routers: Record<string, { rule: string; entryPoints: string[]; service: string }> = {};
  const services: Record<string, { loadBalancer: { servers: { url: string }[] } }> = {};
  const hostnames: string[] = [];

  await mkdir(proxyDirectory(), { recursive: true });
  await splitSingleFile(routing.key);

  for (const endpoint of endpoints) {
    const id = proxyRouteName(routing.key, endpoint.service);
    const { hostname } = new URL(endpoint.origin);
    const holder = await liveOwner(routeFile(routing.key, endpoint.service));

    if (
      !hostname.endsWith('.localhost') ||
      (holder && !(owner && holder.pid === owner.pid && holder.started === owner.started))
    ) {
      continue;
    }

    const router = { rule: `Host(\`${hostname}\`)`, entryPoints: ['web'], service: id };

    const service = {
      loadBalancer: { servers: [{ url: `http://${target}:${port ?? endpoint.port}` }] },
    };

    hostnames.push(hostname);
    routers[id] = router;
    services[id] = service;

    // oxlint-disable-next-line visor/comments -- Traefik's file provider parses YAML, which allows comments
    // JSON is valid YAML, and the comments name the worktree, since the file name is only a hash of its path, and the
    // process serving it when that isn't managed services.
    writeFileAtomicSync(
      routeFile(routing.key, endpoint.service),
      [
        `${WORKTREE_COMMENT}${routing.workspace}`,
        ...(owner ? [`${OWNER_COMMENT}${JSON.stringify(owner)}`] : []),
        JSON.stringify(
          { http: { routers: { [id]: router }, services: { [id]: service } } },
          null,
          2,
        ),
        '',
      ].join('\n'),
      0o600,
    );
  }

  return { routers, services, hostnames };
};

type DesiredRoutes = Awaited<ReturnType<typeof writeRoutes>>;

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
  if (!desired.hostnames.length || (await waitForRoutes(desired, 20, probe))) return;

  // Docker Desktop's file sharing can miss a watcher event for a newly published route file.
  const recovered = await withProxyLock(async () => {
    if (await routesReady(desired, probe)) return true;

    await run('docker', ['restart', PROXY_NAME]);

    return waitForRoutes(desired, 40, probe);
  });

  if (recovered) return;

  throw new ManagedError(
    `The proxy isn't serving ${desired.hostnames.join(', ')}. Check the ${PROXY_NAME} routes and upstream service logs.`,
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
