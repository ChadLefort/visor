import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { errorMessage } from '@visor/cli-shared/error-message';
import {
  HELD_LOCK,
  SHARED_LOCK_RETRIES,
  withJsonFileLock,
  writeJsonFile,
} from '@visor/cli-shared/json-file';
import { isListening, isPortFree, READY_TIMEOUT_MS } from '@visor/cli-shared/managed/ports';
import {
  ownsProcess,
  ProcessOwnerSchema,
  readProcesses,
  readProcessOwner,
} from '@visor/cli-shared/process/process-owner';
import type { ProcessOwner as Owner } from '@visor/cli-shared/process/process-owner';
import type { ManagedRequest } from '@visor/shared/cli/managed-protocol';
import { ManagedEndpointSchema } from '@visor/shared/cli/managed-services';
import type {
  ManagedEndpoint as Endpoint,
  ManagedPhone as PhoneEndpoint,
} from '@visor/shared/cli/managed-services';
import { MANAGED_PORTS } from '@visor/shared/network';
import type { PortRange } from '@visor/shared/network';
import lockfile from 'proper-lockfile';
import { z } from 'zod';

import { runDocker } from '../docker/run';
import type { DockerRun } from '../docker/run';
import { exists, hasPackages } from '../files';
import { planServices } from '../plan';
import { localOrigin, ManagedError } from '../provider';
import type { Launch, ManagedProvider, VmPorts } from '../provider';
import {
  awaitRoutes,
  ensureProxy,
  readRouting,
  removeRoutes,
  saveRouting,
  serviceOrigin,
  traefikProbe,
  writeRoutes,
} from '../proxy/proxy';
import type { ProxyProbe, Routing } from '../proxy/proxy';
import { copyOf } from '../vms/inside-vm';
import {
  closePorts,
  openPorts,
  serveSupport,
  vmFolderOf,
  vmLaunch,
  vmPlanOf,
} from '../vms/vm-workspace';
import { workspaceFiles } from '../workspace-files';
import type { WorkspaceFiles } from '../workspace-files';
import { savedMode } from './saved-mode';

const RecordedSchema = z.object({ ...ManagedEndpointSchema.shape, ...ProcessOwnerSchema.shape });

type Recorded = z.infer<typeof RecordedSchema>;

type SpawnRequest = {
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
  log?: number;
};

type ServiceSystem = {
  spawn: (request: SpawnRequest) => { pid?: number; completion: Promise<number> };
  kill: (pid: number, signal: NodeJS.Signals) => void;
  processes: typeof readProcesses;
  owner: typeof readProcessOwner;
  isPortFree: (port: number) => Promise<boolean>;
  isListening: (port: number) => Promise<boolean>;
  interfaces: typeof networkInterfaces;
  run: DockerRun;
  proxy: ProxyProbe;
  now: () => number;
  sleep: (ms: number) => Promise<unknown>;
};

const spawnGroup: ServiceSystem['spawn'] = ({ command, args, cwd, env, log }) => {
  const child = spawn(command, args, {
    cwd,
    detached: true,
    stdio: log === undefined ? 'inherit' : ['ignore', log, log],
    env,
  });

  const completion = new Promise<number>((resolve) => {
    child.once('error', () => resolve(1));
    child.once('exit', (code, signal) =>
      resolve(code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1)),
    );
  });

  if (log !== undefined) child.unref();

  return { pid: child.pid, completion };
};

const localSystem: ServiceSystem = {
  spawn: spawnGroup,
  kill: (pid, signal) => process.kill(pid, signal),
  processes: readProcesses,
  owner: readProcessOwner,
  isPortFree,
  isListening,
  interfaces: networkInterfaces,
  run: runDocker,
  proxy: traefikProbe,
  now: Date.now,
  sleep,
};

const endpointOf = ({ pid: _, started: __, ...endpoint }: Recorded): Endpoint => endpoint;

const ownerOf = ({ pid, started }: Owner): Owner => ({ pid, started });

const serving = async (system: ServiceSystem, record: Recorded) =>
  (await ownsProcess(record, system.owner)) && system.isListening(record.port);

const signalGroup = (system: ServiceSystem, pid: number, signal: NodeJS.Signals) => {
  try {
    system.kill(-pid, signal);
  } catch {
    // Already gone.
  }
};

const PortsSchema = z.record(z.string(), z.number().int());

const StateSchema = z.object({
  services: z.array(RecordedSchema),
  phone: z.array(RecordedSchema).optional(),
  support: PortsSchema.optional(),
});

type State = z.infer<typeof StateSchema>;

const portsOf = ({ services, phone = [], support = {} }: State) => [
  ...services.map(({ port }) => port),
  ...phone.map(({ port }) => port),
  ...Object.values(support),
];

const reservationSchema = z.object({
  workspace: z.string(),
  ports: z.array(z.number().int()),
  owners: z.array(ProcessOwnerSchema),
});

const reservationsSchema = z.object({ reservations: z.array(reservationSchema) });

type Reservation = z.infer<typeof reservationSchema>;

const STOP_TIMEOUT_MS = 10_000;
const PORT_RELEASE_TIMEOUT_MS = 2000;

const readState = async (files: WorkspaceFiles): Promise<State | undefined> =>
  readFile(files.state, 'utf8').then(
    (text) => StateSchema.parse(JSON.parse(text)),
    () => undefined,
  );

export const describeWorkspace = async (workspace: string) => {
  const saved = await savedMode(workspace);

  if (saved) return { mode: saved };

  const recorded = await exists((await workspaceFiles(workspace)).state);
  const host = recorded || (await hasPackages(workspace));

  return { mode: host ? ('host' as const) : ('new' as const) };
};

const withWorkspaceLock = async <T>(
  workspace: string,
  action: (files: WorkspaceFiles) => Promise<T>,
): Promise<T> => {
  const files = await workspaceFiles(workspace);
  const result = await withJsonFileLock(files.state, () => action(files));

  if (result === null) throw new ManagedError("Couldn't lock the worktree's managed state.");

  return result;
};

const saveState = (files: WorkspaceFiles, state: State) => writeJsonFile(files.state, state);

const reservationsPath = () => sharedStatePath('managed-ports.json');

const readReservations = async (path: string): Promise<Reservation[]> => {
  try {
    return reservationsSchema.parse(JSON.parse(await readFile(path, 'utf8'))).reservations;
  } catch {
    return [];
  }
};

const live = async (system: ServiceSystem, reservation: Reservation) =>
  existsSync(reservation.workspace) &&
  (await Promise.all(reservation.owners.map((owner) => ownsProcess(owner, system.owner)))).some(
    Boolean,
  );

const reserve = async (
  system: ServiceSystem,
  workspace: string,
  next: (reserved: Set<number>) => Promise<Reservation | undefined>,
) => {
  const path = reservationsPath();

  await mkdir(dirname(path), { recursive: true });

  const written = await withJsonFileLock(path, async (throwIfCompromised) => {
    const all = await readReservations(path);
    const checks = await Promise.all(all.map((item) => live(system, item)));
    const others = all.filter((item, index) => checks[index] && item.workspace !== workspace);

    const reservation = await next(new Set(others.flatMap((item) => item.ports)));

    throwIfCompromised();

    writeJsonFile(path, { reservations: reservation ? [...others, reservation] : others });

    return true;
  });

  if (!written) throw new ManagedError(`Couldn't lock the port reservations in ${path}.`);
};

const allocate = async (
  system: ServiceSystem,
  services: string[],
  range: PortRange,
  reserved: Set<number>,
) => {
  const endpoints: Endpoint[] = [];
  let port = range.min;

  for (const service of services) {
    while (port <= range.max && (reserved.has(port) || !(await system.isPortFree(port)))) port++;

    if (port > range.max) {
      throw new ManagedError(
        `No free port left in ${range.min}–${range.max}. Stop another worktree's dev servers first.`,
      );
    }

    endpoints.push({ service, port, origin: localOrigin(port) });
    port++;
  }

  return endpoints;
};

const logTail = async (path: string) => (await readFile(path, 'utf8').catch(() => '')).slice(-2000);

export const serviceLog = async (workspace: string, service: string) =>
  logTail((await workspaceFiles(workspace)).serviceLog(service));

const statusOf = async (system: ServiceSystem, files: WorkspaceFiles) => {
  const state = await readState(files);
  const phones = state?.phone ?? [];

  const checks = await Promise.all(phones.map((record) => serving(system, record)));

  const phone = phones
    .filter((_, index) => checks[index])
    .map((record) => phoneEndpoint(system, record));

  const services = state?.services ?? [];
  const serves = await Promise.all(services.map((record) => serving(system, record)));

  return {
    running: services.length > 0 && serves.every(Boolean),
    ...(phone.length ? { phone } : {}),
    services: services.filter((_, index) => serves[index]).map(endpointOf),
  };
};

export const status = async (workspace: string, system = localSystem) =>
  statusOf(system, await workspaceFiles(workspace));

export const runningWorkspaces = async (system = localSystem) => {
  const workspaces = new Set(
    (await readReservations(reservationsPath())).map((item) => item.workspace),
  );

  const found = await Promise.all(
    [...workspaces]
      .filter((workspace) => existsSync(workspace))
      .map((workspace) =>
        status(workspace, system).then(
          (result) => (result.running || result.phone ? [{ workspace, ...result }] : []),
          () => [],
        ),
      ),
  );

  return found.flat();
};

const stopProcesses = async (system: ServiceSystem, services: Recorded[]) => {
  // Once its leader has exited, a group's ID can belong to something else, so it's left alone.
  const table = await system.processes();

  const owns = ({ pid, started }: Owner) =>
    table.some((row) => row.pid === pid && row.started === started);

  const groups = services.map((service) => ({
    pid: service.pid,
    members: owns(service) ? table.filter((row) => row.pgid === service.pid) : [],
  }));

  const running = async () => {
    if (!groups.some(({ members }) => members.length)) return [];

    const current = await system.processes();

    return groups.filter(({ members }) =>
      current.some((row) =>
        members.some((known) => known.pid === row.pid && known.started === row.started),
      ),
    );
  };

  const signal = async (name: NodeJS.Signals) => {
    for (const { pid } of await running()) signalGroup(system, pid, name);
  };

  await signal('SIGTERM');

  for (
    const deadline = system.now() + STOP_TIMEOUT_MS;
    (await running()).length > 0 && system.now() < deadline;
  ) {
    await system.sleep(200);
  }

  await signal('SIGKILL');
};

const stopWorkspace = async (system: ServiceSystem, workspace: string, files: WorkspaceFiles) => {
  const state = await readState(files);
  const services = [...(state?.services ?? []), ...(state?.phone ?? [])];

  await stopProcesses(system, services);
  await removeRoutes(
    workspace,
    services.map(({ service }) => service),
  );
  await rm(files.state, { force: true });
  await reserve(system, workspace, async () => undefined).catch(() => undefined);

  if (state) await closePorts(workspace, portsOf(state)).catch(() => undefined);

  return { stopped: services.length };
};

const stopSome = async (
  system: ServiceSystem,
  workspace: string,
  files: WorkspaceFiles,
  services: string[],
) => {
  const state = await readState(files);
  const stopping = state?.services.filter(({ service }) => services.includes(service)) ?? [];

  if (!state || stopping.length === state.services.length) {
    return stopWorkspace(system, workspace, files);
  }

  await stopProcesses(system, stopping);
  await removeRoutes(
    workspace,
    stopping.map(({ service }) => service),
  );
  state.services = state.services.filter((record) => !stopping.includes(record));
  saveState(files, state);
  await reserveState(system, workspace, state);
  await closePorts(
    workspace,
    stopping.map(({ port }) => port),
  ).catch(() => undefined);

  return { stopped: stopping.length };
};

export const stop = (workspace: string, services?: string[], system = localSystem) =>
  withWorkspaceLock(workspace, (files) =>
    services
      ? stopSome(system, workspace, files, services)
      : stopWorkspace(system, workspace, files),
  );

const spawnService = (
  system: ServiceSystem,
  launch: Launch,
  workspace: string,
  endpoint: Endpoint,
  files: WorkspaceFiles,
  foreground = false,
) => {
  const log = foreground ? undefined : openSync(files.serviceLog(launch.service), 'w');

  try {
    return system.spawn({
      command: launch.command,
      args: launch.args,
      cwd: launch.cwd ?? workspace,
      env: { ...process.env, ...launch.env, PORT: String(endpoint.port) },
      log,
    });
  } finally {
    if (log !== undefined) closeSync(log);
  }
};

const launchServices = async (
  system: ServiceSystem,
  workspace: string,
  files: WorkspaceFiles,
  endpoints: Endpoint[],
  launches: Launch[],
  state: State = { services: [] },
  onRecord?: () => Promise<void>,
) => {
  const byService = new Map(endpoints.map((endpoint) => [endpoint.service, endpoint]));
  const vm = await vmFolderOf(workspace);

  for (const launch of launches) {
    const endpoint = byService.get(launch.service);

    if (!endpoint) throw new ManagedError(`No port for ${launch.service}.`);

    const started = vm ? vmLaunch(launch, endpoint.port, workspace) : launch;

    const { pid } = spawnService(system, started, workspace, endpoint, files);

    if (!pid) throw new ManagedError(`${launch.service} did not start.`);

    const record = { ...endpoint, ...(await system.owner(pid)) };
    const index = state.services.findIndex((service) => service.service === launch.service);

    if (index < 0) state.services.push(record);
    else state.services[index] = record;

    saveState(files, state);
    await onRecord?.();
  }

  return state;
};

const waitForServices = async (system: ServiceSystem, files: WorkspaceFiles, state: State) => {
  for (const deadline = system.now() + READY_TIMEOUT_MS; ; await system.sleep(500)) {
    const checks = await Promise.all(
      state.services.map((service) => ownsProcess(service, system.owner)),
    );

    const exited = state.services.find((_, index) => !checks[index]);

    if (exited) {
      throw new ManagedError(
        `${exited.service} exited before it was ready:\n${await logTail(files.serviceLog(exited.service))}`,
      );
    }

    const waiting = await Promise.all(
      state.services.map((service) => system.isListening(service.port)),
    );

    if (waiting.every(Boolean)) return;

    if (system.now() > deadline) {
      const pending = state.services
        .filter((_, index) => !waiting[index])
        .map(({ service, port }) => `${service} (port ${port})`)
        .join(', ');

      throw new ManagedError(
        `${pending} didn't listen within ${READY_TIMEOUT_MS / 1000} seconds. Check managed-<service>.log in ${files.directory}.`,
      );
    }
  }
};

// oxlint-disable-next-line visor/comments -- a provider bakes its dependencies' origins into a service's launch env
// A missing service the kept ones depend on gets new origins, so those go too and start again with it.
const keepable = (provider: ManagedProvider, kept: Recorded[], missing: Set<string>) => {
  let keep = kept;

  for (let changed = true; changed;) {
    const before = keep.length;

    keep = keep.filter(
      ({ service }) =>
        !provider.services
          .find(({ id }) => id === service)
          ?.dependencies.some((dependency) => missing.has(dependency)),
    );

    for (const { service } of kept) {
      if (!keep.some((record) => record.service === service)) missing.add(service);
    }

    changed = keep.length !== before;
  }

  return keep;
};

const planStart = async (
  system: ServiceSystem,
  provider: ManagedProvider,
  routing: Routing | undefined,
  services: string[],
  state: State,
) => {
  const checks = await Promise.all(state.services.map((record) => serving(system, record)));

  const running = state.services.filter(
    (record, index) =>
      checks[index] &&
      services.includes(record.service) &&
      record.origin === serviceOrigin(provider, routing, record.service, record.port),
  );

  const missing = new Set(services.filter((id) => !running.some(({ service }) => service === id)));

  const keep = keepable(provider, running, missing);

  return {
    keep,
    drop: state.services.filter((record) => !keep.includes(record)),
    missing: services.filter((id) => missing.has(id)),
  };
};

const servesNames = async (system: ServiceSystem, state: State) =>
  (
    await Promise.all(
      state.services.map(
        async (record) =>
          record.origin !== localOrigin(record.port) && (await serving(system, record)),
      ),
    )
  ).some(Boolean);

const proxied = async (system: ServiceSystem, routing: Routing) => {
  try {
    await ensureProxy(system.run);

    return { routing };
  } catch (error) {
    return { failure: errorMessage(error) };
  }
};

const sharedSupport = (copy: string) => join(copy, '.git', 'managed-support.json');

const supportOf = async (workspace: string, { support = {} }: State): Promise<VmPorts> => {
  const copy = await copyOf(workspace);

  if (!copy) return support;

  const saved = await readFile(sharedSupport(copy), 'utf8').catch(() => '{}');

  return PortsSchema.parse(JSON.parse(saved));
};

const serveShared = async (
  system: ServiceSystem,
  provider: ManagedProvider,
  copy: string,
  support: VmPorts,
) => {
  const release = await lockfile.lock(sharedSupport(copy), {
    ...HELD_LOCK,
    realpath: false,
    retries: SHARED_LOCK_RETRIES,
  });

  try {
    const ports = Object.values(support);
    const up = await Promise.all(ports.map(system.isListening));

    if (ports.length && up.every(Boolean)) return;

    const plan = await vmPlanOf(provider, copy);

    if (plan) await serveSupport(provider, copy, plan, support);
  } finally {
    await release();
  }
};

const launchesOf = async (
  provider: ManagedProvider,
  workspace: string,
  endpoints: Endpoint[],
  state: State,
) => {
  const plan = await vmPlanOf(provider, workspace);
  const support = await supportOf(workspace, state);

  return plan
    ? (await plan.launches(endpoints, support)).map((launch) => ({
        ...launch,
        env: { ...plan.env, ...launch.env },
      }))
    : provider.launches(workspace, endpoints);
};

const launchMissing = async (
  system: ServiceSystem,
  provider: ManagedProvider,
  input: ManagedRequest<'start'>,
  files: WorkspaceFiles,
  routing: Routing | undefined,
  state: State,
  missing: string[],
) => {
  const range = input.portRange ?? MANAGED_PORTS;
  const self = await system.owner(process.pid);
  const kept = [...state.services, ...(state.phone ?? [])];
  const plan = await vmPlanOf(provider, input.workspace);
  const copy = await copyOf(input.workspace);
  let support: VmPorts = {};
  let added: Endpoint[] = [];

  await reserve(system, input.workspace, async (reserved) => {
    support = await supportOf(input.workspace, state);

    for (const port of [...portsOf(state), ...Object.values(support)]) reserved.add(port);

    const known = support;
    const asked = (plan?.ports ?? []).filter((name) => !(name in known));
    const allocated = await allocate(system, [...missing, ...asked], range, reserved);

    added = allocated.slice(0, missing.length).map((endpoint) => ({
      ...endpoint,
      origin: serviceOrigin(provider, routing, endpoint.service, endpoint.port),
    }));

    if (asked.length) {
      const leased = allocated
        .slice(missing.length)
        .map(({ service, port }) => [service, port] as const);

      support = { ...support, ...Object.fromEntries(leased) };

      if (copy) writeJsonFile(sharedSupport(copy), support);
      else state.support = support;
    }

    return {
      workspace: input.workspace,
      ports: [...portsOf(state), ...added.map(({ port }) => port)],
      owners: [...kept.map(ownerOf), self],
    };
  });

  const endpoints = [...state.services.map(endpointOf), ...added];

  await openPorts(input.workspace, [...portsOf(state), ...added.map(({ port }) => port)]);

  if (plan && !kept.length) {
    if (copy) await serveShared(system, provider, copy, support);
    else await serveSupport(provider, input.workspace, plan, support);
  }

  const launches = (await launchesOf(provider, input.workspace, endpoints, state)).filter(
    ({ service }) => missing.includes(service),
  );

  await launchServices(system, input.workspace, files, added, launches, state);
  await reserveState(system, input.workspace, state);
  await waitForServices(system, files, {
    services: state.services.filter(({ service }) => missing.includes(service)),
  });

  return endpoints;
};

const startWorkspace = async (
  system: ServiceSystem,
  provider: ManagedProvider,
  input: ManagedRequest<'start'>,
  files: WorkspaceFiles,
) => {
  const services = planServices(provider, input.services);

  const { routing, failure } = await proxied(
    system,
    await saveRouting(input.workspace, input.host),
  );

  const state = (await readState(files)) ?? { services: [] };

  if (failure && (await servesNames(system, state))) {
    throw new ManagedError(
      `The proxy can't start, so the running services keep their names and nothing changed: ${failure}`,
    );
  }

  const notes = failure ? [`No .localhost names, so the services use their ports: ${failure}`] : [];

  const { keep, drop, missing } = await planStart(system, provider, routing, services, state);
  const plan = await vmPlanOf(provider, input.workspace);

  const result = async (endpoints: Endpoint[]) => {
    const support = await supportOf(input.workspace, state);
    const said = [...(plan?.notes?.(support) ?? []), ...notes];

    return { services: endpoints, ...(said.length ? { notes: said } : {}) };
  };

  if (!missing.length && !drop.length) {
    if (routing) {
      await awaitRoutes(await writeRoutes(routing, state.services), system.run, system.proxy);
    }

    return result(state.services.map(endpointOf));
  }

  if (!keep.length) {
    await stopWorkspace(system, input.workspace, files);
    state.services = [];
    state.phone = [];
    delete state.support;
  } else {
    // oxlint-disable-next-line visor/comments -- a phone server proxies to the API ports it started with
    // Phone servers call the APIs, so they go with any service that stops or starts again.
    const phones = drop.length ? (state.phone ?? []) : [];

    await stopProcesses(system, [...drop, ...phones]);
    await removeRoutes(
      input.workspace,
      drop.map(({ service }) => service),
    );
    state.services = [...keep];
    state.phone = (state.phone ?? []).filter((record) => !phones.includes(record));
    saveState(files, state);
  }

  try {
    const endpoints = await launchMissing(system, provider, input, files, routing, state, missing);

    if (routing) await awaitRoutes(await writeRoutes(routing, endpoints), system.run, system.proxy);

    return await result(endpoints);
  } catch (error) {
    if (keep.length) {
      await stopProcesses(
        system,
        state.services.filter(({ service }) => missing.includes(service)),
      );
      await removeRoutes(input.workspace, missing);
      state.services = [...keep];
      saveState(files, state);
      await reserveState(system, input.workspace, state);
    } else {
      await stopWorkspace(system, input.workspace, files);
    }

    throw error;
  }
};

export const start = (
  provider: ManagedProvider,
  input: ManagedRequest<'start'>,
  system = localSystem,
) => withWorkspaceLock(input.workspace, (files) => startWorkspace(system, provider, input, files));

// A killed process group can hold its port for a moment after it exits.
const occupiedPort = async (system: ServiceSystem, services: Recorded[]) => {
  for (const deadline = system.now() + PORT_RELEASE_TIMEOUT_MS; ; await system.sleep(100)) {
    const free = await Promise.all(services.map(({ port }) => system.isPortFree(port)));
    const occupied = services.find((_, index) => !free[index]);

    if (!occupied || system.now() > deadline) return occupied;
  }
};

const restartPlan = async (
  provider: ManagedProvider,
  input: ManagedRequest<'restart'>,
  state: State,
) => {
  const requested = new Set(input.services ?? state.services.map(({ service }) => service));

  if (
    !requested.size ||
    [...requested].some(
      (id) =>
        !state.services.some(({ service }) => service === id) ||
        !provider.services.some(({ id: service }) => service === id),
    )
  ) {
    throw new ManagedError('Restart requires service ids already recorded in this workspace.');
  }

  const selected = state.services.filter(({ service }) => requested.has(service));

  const launches = (await launchesOf(provider, input.workspace, state.services, state)).filter(
    ({ service }) => requested.has(service),
  );

  if (selected.some(({ service }) => !launches.some((launch) => launch.service === service))) {
    throw new ManagedError('The provider cannot launch every requested service.');
  }

  return { requested, selected, launches };
};

const restartWorkspace = async (
  system: ServiceSystem,
  provider: ManagedProvider,
  input: ManagedRequest<'restart'>,
  files: WorkspaceFiles,
) => {
  const state = await readState(files);

  if (!state?.services.length) {
    throw new ManagedError('No managed services are recorded. Use managed start first.');
  }

  const { requested, selected, launches } = await restartPlan(provider, input, state);
  const self = await system.owner(process.pid);

  await reserveState(system, input.workspace, state, self);

  try {
    await stopProcesses(system, selected);

    const occupied = await occupiedPort(system, selected);

    if (occupied) {
      throw new ManagedError(
        `Port ${occupied.port} for ${occupied.service} is still in use. No unowned process was stopped; free the port before retrying.`,
      );
    }

    await openPorts(input.workspace, portsOf(state));
    await launchServices(system, input.workspace, files, state.services, launches, state, () =>
      reserveState(system, input.workspace, state, self),
    );

    const restarted = state.services.filter(({ service }) => requested.has(service));

    await waitForServices(system, files, { services: restarted });

    const routing = await readRouting(input.workspace);

    if (routing) {
      await awaitRoutes(await writeRoutes(routing, state.services), system.run, system.proxy);
    }

    await reserveState(system, input.workspace, state);

    return { services: restarted.map(endpointOf) };
  } catch (error) {
    await reserveState(system, input.workspace, state).catch(() => undefined);
    throw error;
  }
};

export const restart = (
  provider: ManagedProvider,
  input: ManagedRequest<'restart'>,
  system = localSystem,
) =>
  withWorkspaceLock(input.workspace, (files) => restartWorkspace(system, provider, input, files));

const phoneUrls = (system: ServiceSystem, port: number) => [
  ...new Set(
    Object.values(system.interfaces()).flatMap((addresses) =>
      (addresses ?? [])
        .filter((address) => address.family === 'IPv4' && !address.internal)
        .map((address) => `http://${address.address}:${port}`),
    ),
  ),
];

const phoneEndpoint = (system: ServiceSystem, { service, port }: Endpoint): PhoneEndpoint => ({
  service,
  port,
  urls: phoneUrls(system, port),
});

const reserveState = (system: ServiceSystem, workspace: string, state: State, starting?: Owner) =>
  reserve(system, workspace, async (reserved) => {
    const records = [...state.services, ...(state.phone ?? [])];
    const ports = portsOf(state);

    if (ports.some((port) => reserved.has(port))) {
      throw new ManagedError('A recorded port is reserved by another workspace.');
    }

    return {
      workspace,
      ports,
      owners: [...records.map(ownerOf), ...(starting ? [starting] : [])],
    };
  });

const phoneDependencies = async (
  system: ServiceSystem,
  provider: ManagedProvider,
  requested: string[],
  state: State,
) => {
  const dependencies = planServices(provider, requested).filter((id) =>
    provider.services.some((item) => item.id === id && item.kind === 'api'),
  );

  const byService = new Map(state.services.map((item) => [item.service, item]));
  const apis = dependencies.map((id) => byService.get(id));

  const checks = await Promise.all(
    apis.map(async (api) => Boolean(api && (await serving(system, api)))),
  );

  const missing = dependencies.find((_, index) => !checks[index]);

  if (missing) throw new ManagedError(`Start ${missing} first.`);

  return apis.flatMap((api) =>
    api ? [{ service: api.service, port: api.port, origin: api.origin }] : [],
  );
};

const reservePhone = async (
  system: ServiceSystem,
  workspace: string,
  service: string,
  state: State,
) => {
  const records = [...state.services, ...(state.phone ?? [])];
  const self = await system.owner(process.pid);
  let endpoint: Endpoint | undefined;

  await reserve(system, workspace, async (reserved) => {
    for (const record of records) reserved.add(record.port);

    const [allocated] = await allocate(system, [service], { min: 3100, max: 3199 }, reserved);

    if (!allocated) throw new ManagedError('No phone port allocated.');

    endpoint = allocated;

    return {
      workspace,
      ports: [...records.map(({ port }) => port), allocated.port],
      owners: [...records, self],
    };
  });

  if (!endpoint) throw new ManagedError('No phone port allocated.');

  return endpoint;
};

const forwardPhoneSignals = (system: ServiceSystem, pid: number) => {
  const signal = () => signalGroup(system, pid, 'SIGTERM');

  process.once('SIGINT', signal);
  process.once('SIGTERM', signal);

  return () => {
    process.off('SIGINT', signal);
    process.off('SIGTERM', signal);
  };
};

const startPhone = async (
  system: ServiceSystem,
  provider: ManagedProvider,
  workspace: string,
  files: WorkspaceFiles,
  service: string,
  foreground: boolean,
) => {
  const entry = provider.services.find((item) => item.id === service && item.kind === 'client');

  if (!entry || !provider.phone) throw new ManagedError(`Phone mode does not support ${service}.`);

  const state = (await readState(files)) ?? { services: [] };
  const endpoints = await phoneDependencies(system, provider, entry.dependencies, state);
  const existing = state.phone?.find((item) => item.service === service);

  if (existing && (await serving(system, existing))) {
    if (foreground) {
      throw new ManagedError(`${service} phone mode is already running on port ${existing.port}.`);
    }

    return { endpoint: phoneEndpoint(system, existing) };
  }

  if (existing) await stopProcesses(system, [existing]);

  state.phone = (state.phone ?? []).filter((item) => item.service !== service);

  const endpoint = await reservePhone(system, workspace, service, state);
  let record: Recorded | undefined;
  let detachSignals = () => {};

  try {
    const launch = await provider.phone(
      workspace,
      service,
      endpoints,
      endpoint.port,
      files.directory,
    );

    const { pid, completion } = spawnService(
      system,
      { ...launch, service: `phone-${service}` },
      workspace,
      endpoint,
      files,
      foreground,
    );

    if (!pid) throw new ManagedError(`${service} phone mode did not start.`);

    if (foreground) detachSignals = forwardPhoneSignals(system, pid);

    record = { ...endpoint, ...(await system.owner(pid)) };
    state.phone.push(record);
    saveState(files, state);
    await reserveState(system, workspace, state);
    await waitForServices(system, files, {
      services: [{ ...record, service: `phone-${service}` }],
    });

    return {
      endpoint: phoneEndpoint(system, endpoint),
      completion: foreground ? completion : undefined,
      record,
      detachSignals,
    };
  } catch (error) {
    detachSignals();

    if (record) await stopProcesses(system, [record]);

    state.phone = state.phone.filter((item) => item !== record);
    saveState(files, state);
    await reserveState(system, workspace, state);
    throw error;
  }
};

export const phone = async (
  provider: ManagedProvider,
  input: ManagedRequest<'phone'>,
  system = localSystem,
) => {
  const { workspace, service } = input;

  return (
    await withWorkspaceLock(workspace, (files) =>
      startPhone(system, provider, workspace, files, service, false),
    )
  ).endpoint;
};

export const foregroundPhone = async (
  provider: ManagedProvider,
  input: ManagedRequest<'phone'>,
  system = localSystem,
) => {
  const { workspace, service } = input;

  const started = await withWorkspaceLock(workspace, (files) =>
    startPhone(system, provider, workspace, files, service, true),
  );

  if (!started.completion) throw new ManagedError('Phone mode did not start in the foreground.');

  try {
    return await started.completion;
  } finally {
    started.detachSignals?.();
    await withWorkspaceLock(workspace, async (files) => {
      const state = await readState(files);

      if (!state) return;

      state.phone = state.phone?.filter(
        (item) => item.pid !== started.record?.pid || item.started !== started.record?.started,
      );
      saveState(files, state);
      await reserveState(system, workspace, state);
    });
  }
};
