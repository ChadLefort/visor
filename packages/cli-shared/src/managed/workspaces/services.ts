import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { withJsonFileLock, writeJsonFile } from '@visor/cli-shared/json-file';
import { isListening, isPortFree, READY_TIMEOUT_MS } from '@visor/cli-shared/managed/ports';
import {
  ownsProcess as alive,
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
import { z } from 'zod';

import { isContainer } from '../containers/container';
import { runContainer } from '../containers/run';
import type { ContainerRun } from '../containers/run';
import { exists, hasPackages } from '../files';
import { planServices } from '../plan';
import { ManagedError } from '../provider';
import type { Launch, ManagedProvider } from '../provider';
import {
  awaitRoutes,
  ensureProxy,
  hasRouting,
  readRouting,
  removeRoutes,
  saveRouting,
  serviceOrigin,
  writeRoutes,
} from '../proxy/proxy';
import { workspaceFiles } from '../workspace-files';
import type { WorkspaceFiles } from '../workspace-files';

const RecordedSchema = z.object({ ...ManagedEndpointSchema.shape, ...ProcessOwnerSchema.shape });

type Recorded = z.infer<typeof RecordedSchema>;

const endpointOf = ({ pid: _, started: __, ...endpoint }: Recorded): Endpoint => endpoint;

const ownerOf = ({ pid, started }: Owner): Owner => ({ pid, started });

const serving = async (record: Recorded) => (await alive(record)) && isListening(record.port);

const signalGroup = (pid: number, signal: NodeJS.Signals) => {
  try {
    process.kill(-pid, signal);
  } catch {
    // Already gone.
  }
};

const StateSchema = z.object({
  services: z.array(RecordedSchema),
  phone: z.array(RecordedSchema).optional(),
});

type State = z.infer<typeof StateSchema>;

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
  if (await isContainer(workspace)) return { mode: 'container' as const, managed: true };

  const recorded = await exists((await workspaceFiles(workspace)).state);
  const managed = recorded || (await hasRouting(workspace));
  const host = recorded || (await hasPackages(workspace));

  return { mode: host ? ('host' as const) : ('new' as const), managed };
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

const saveState = (files: WorkspaceFiles, state: State) => {
  if (!writeJsonFile(files.state, state)) throw new ManagedError("Couldn't save managed state.");
};

const allReady = async (services: Recorded[]) =>
  (await Promise.all(services.map(serving))).every(Boolean);

// A port remains free until its server listens, so concurrent CLIs need shared reservations.
const reservationsPath = () => sharedStatePath('managed-ports.json');

const readReservations = async (path: string): Promise<Reservation[]> => {
  try {
    return reservationsSchema.parse(JSON.parse(await readFile(path, 'utf8'))).reservations;
  } catch {
    return [];
  }
};

const live = async (reservation: Reservation) =>
  existsSync(reservation.workspace) &&
  (await Promise.all(reservation.owners.map(alive))).some(Boolean);

const reserve = async (
  workspace: string,
  next: (reserved: Set<number>) => Promise<Reservation | undefined>,
) => {
  const path = reservationsPath();

  await mkdir(dirname(path), { recursive: true });

  const written = await withJsonFileLock(path, async (throwIfCompromised) => {
    const all = await readReservations(path);
    const checks = await Promise.all(all.map(live));
    const others = all.filter((item, index) => checks[index] && item.workspace !== workspace);

    const reservation = await next(new Set(others.flatMap((item) => item.ports)));

    throwIfCompromised();

    return writeJsonFile(path, { reservations: reservation ? [...others, reservation] : others });
  });

  if (!written) throw new ManagedError(`Couldn't update the port reservations in ${path}.`);
};

const allocate = async (
  services: string[],
  range: { min: number; max: number },
  reserved: Set<number>,
) => {
  const endpoints: Endpoint[] = [];
  let port = range.min;

  for (const service of services) {
    while (port <= range.max && (reserved.has(port) || !(await isPortFree(port)))) port++;

    if (port > range.max) throw new ManagedError(`No free port left in ${range.min}–${range.max}.`);

    endpoints.push({ service, port, origin: `http://127.0.0.1:${port}` });
    port++;
  }

  return endpoints;
};

const logTail = async (path: string) => (await readFile(path, 'utf8').catch(() => '')).slice(-2000);

const statusOf = async (files: WorkspaceFiles) => {
  const state = await readState(files);
  const phones = state?.phone ?? [];

  const checks = await Promise.all(phones.map(serving));

  const phone = phones.filter((_, index) => checks[index]).map(phoneEndpoint);
  const running = Boolean(state?.services.length && (await allReady(state.services)));

  return {
    running,
    ...(phone.length ? { phone } : {}),
    services: running ? (state?.services ?? []).map(endpointOf) : [],
  };
};

export const status = async (workspace: string) => statusOf(await workspaceFiles(workspace));

export const runningWorkspaces = async () => {
  const workspaces = new Set(
    (await readReservations(reservationsPath())).map((item) => item.workspace),
  );

  const found = await Promise.all(
    [...workspaces]
      .filter((workspace) => existsSync(workspace))
      .map((workspace) =>
        status(workspace).then(
          (result) => (result.running || result.phone ? [{ workspace, ...result }] : []),
          () => [],
        ),
      ),
  );

  return found.flat();
};

const stopProcesses = async (services: Recorded[]) => {
  // Once its leader has exited, a group's ID can belong to something else, so it's left alone.
  const table = await readProcesses();

  const owns = ({ pid, started }: Owner) =>
    table.some((row) => row.pid === pid && row.started === started);

  const groups = services.map((service) => ({
    pid: service.pid,
    members: owns(service) ? table.filter((row) => row.pgid === service.pid) : [],
  }));

  const running = async () => {
    if (!groups.some(({ members }) => members.length)) return [];

    const current = await readProcesses();

    return groups.filter(({ members }) =>
      current.some((row) =>
        members.some((known) => known.pid === row.pid && known.started === row.started),
      ),
    );
  };

  const signal = async (name: NodeJS.Signals) => {
    for (const { pid } of await running()) signalGroup(pid, name);
  };

  await signal('SIGTERM');

  for (
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    (await running()).length > 0 && Date.now() < deadline;
  ) {
    await sleep(200);
  }

  await signal('SIGKILL');
};

const stopWorkspace = async (workspace: string, files: WorkspaceFiles) => {
  const state = await readState(files);
  const services = [...(state?.services ?? []), ...(state?.phone ?? [])];

  await stopProcesses(services);
  await removeRoutes(workspace);
  await rm(files.state, { force: true });
  await reserve(workspace, async () => undefined).catch(() => undefined);

  return { stopped: services.length };
};

export const stop = (workspace: string) =>
  withWorkspaceLock(workspace, (files) => stopWorkspace(workspace, files));

const spawnService = (
  launch: Launch,
  workspace: string,
  endpoint: Endpoint,
  files: WorkspaceFiles,
  foreground = false,
) => {
  const log = foreground ? undefined : openSync(files.serviceLog(launch.service), 'w');

  const child = spawn(launch.command, launch.args, {
    cwd: launch.cwd ?? workspace,
    detached: true,
    stdio: log === undefined ? 'inherit' : ['ignore', log, log],
    env: { ...process.env, ...launch.env, PORT: String(endpoint.port) },
  });

  if (log !== undefined) closeSync(log);

  const completion = new Promise<number>((resolve) => {
    child.once('error', () => resolve(1));
    child.once('exit', (code, signal) =>
      resolve(code ?? (signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : 1)),
    );
  });

  if (!foreground) child.unref();

  return { child, completion };
};

const launchServices = async (
  workspace: string,
  files: WorkspaceFiles,
  endpoints: Endpoint[],
  launches: Launch[],
  state: State = { services: [] },
  onRecord?: () => Promise<void>,
) => {
  const byService = new Map(endpoints.map((endpoint) => [endpoint.service, endpoint]));

  for (const launch of launches) {
    const endpoint = byService.get(launch.service);

    if (!endpoint) throw new ManagedError(`No port for ${launch.service}.`);

    const { child } = spawnService(launch, workspace, endpoint, files);

    if (!child.pid) throw new ManagedError(`${launch.service} did not start.`);

    const record = { ...endpoint, ...(await readProcessOwner(child.pid)) };
    const index = state.services.findIndex((service) => service.service === launch.service);

    if (index < 0) state.services.push(record);
    else state.services[index] = record;

    saveState(files, state);
    await onRecord?.();
  }

  return state;
};

const waitForServices = async (files: WorkspaceFiles, state: State) => {
  for (const deadline = Date.now() + READY_TIMEOUT_MS; ; await sleep(500)) {
    const checks = await Promise.all(state.services.map(alive));
    const exited = state.services.find((_, index) => !checks[index]);

    if (exited) {
      throw new ManagedError(
        `${exited.service} exited before it was ready:\n${await logTail(files.serviceLog(exited.service))}`,
      );
    }

    const waiting = await Promise.all(state.services.map((service) => isListening(service.port)));

    if (waiting.every(Boolean)) return;

    if (Date.now() > deadline) {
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

const startWorkspace = async (
  provider: ManagedProvider,
  input: ManagedRequest<'start'>,
  files: WorkspaceFiles,
  run: ContainerRun,
) => {
  const services = planServices(provider, input.services);
  const routing = await saveRouting(input.workspace, input.host);

  if (routing) await ensureProxy(run);

  const current = await statusOf(files);

  if (
    current.running &&
    current.services.length === services.length &&
    services.every((id) =>
      current.services.some(
        (service) =>
          service.service === id &&
          service.origin === serviceOrigin(provider, routing, id, service.port),
      ),
    )
  ) {
    if (routing) {
      await awaitRoutes(await writeRoutes(routing, current.services), run);
    }

    return { services: current.services };
  }

  await stopWorkspace(input.workspace, files);

  try {
    const range = input.portRange ?? { min: 3000, max: 3999 };
    let endpoints: Endpoint[] = [];

    const self = await readProcessOwner(process.pid);

    await reserve(input.workspace, async (reserved) => {
      endpoints = (await allocate(services, range, reserved)).map((endpoint) => ({
        ...endpoint,
        origin: serviceOrigin(provider, routing, endpoint.service, endpoint.port),
      }));

      return {
        workspace: input.workspace,
        ports: endpoints.map(({ port }) => port),
        owners: [self],
      };
    });

    const launches = await provider.launches(input.workspace, endpoints);
    const state = await launchServices(input.workspace, files, endpoints, launches);

    await reserve(input.workspace, async () => ({
      workspace: input.workspace,
      ports: endpoints.map(({ port }) => port),
      owners: state.services.map(ownerOf),
    }));
    await waitForServices(files, state);

    if (routing) {
      await awaitRoutes(await writeRoutes(routing, endpoints), run);
    }

    return { services: endpoints };
  } catch (error) {
    await stopWorkspace(input.workspace, files);
    throw error;
  }
};

export const start = (
  provider: ManagedProvider,
  input: ManagedRequest<'start'>,
  run: ContainerRun = runContainer,
) => withWorkspaceLock(input.workspace, (files) => startWorkspace(provider, input, files, run));

// A killed process group can hold its port for a moment after it exits.
const occupiedPort = async (services: Recorded[]) => {
  for (const deadline = Date.now() + PORT_RELEASE_TIMEOUT_MS; ; await sleep(100)) {
    const free = await Promise.all(services.map(({ port }) => isPortFree(port)));
    const occupied = services.find((_, index) => !free[index]);

    if (!occupied || Date.now() > deadline) return occupied;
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

  const launches = (await provider.launches(input.workspace, state.services)).filter(
    ({ service }) => requested.has(service),
  );

  if (selected.some(({ service }) => !launches.some((launch) => launch.service === service))) {
    throw new ManagedError('The provider cannot launch every requested service.');
  }

  return { requested, selected, launches };
};

const restartWorkspace = async (
  provider: ManagedProvider,
  input: ManagedRequest<'restart'>,
  files: WorkspaceFiles,
  run: ContainerRun,
) => {
  const state = await readState(files);

  if (!state?.services.length) {
    throw new ManagedError('No managed services are recorded. Use managed start first.');
  }

  const { requested, selected, launches } = await restartPlan(provider, input, state);
  const self = await readProcessOwner(process.pid);

  await reserveState(input.workspace, state, self);

  try {
    await stopProcesses(selected);

    const occupied = await occupiedPort(selected);

    if (occupied) {
      throw new ManagedError(
        `Port ${occupied.port} for ${occupied.service} is still in use. No unowned process was stopped; free the port before retrying.`,
      );
    }

    await launchServices(input.workspace, files, state.services, launches, state, () =>
      reserveState(input.workspace, state, self),
    );

    const restarted = state.services.filter(({ service }) => requested.has(service));

    await waitForServices(files, { services: restarted });

    const routing = await readRouting(input.workspace);

    if (routing) {
      await awaitRoutes(await writeRoutes(routing, state.services), run);
    }

    await reserveState(input.workspace, state);

    return { services: restarted.map(endpointOf) };
  } catch (error) {
    await reserveState(input.workspace, state).catch(() => undefined);
    throw error;
  }
};

export const restart = (
  provider: ManagedProvider,
  input: ManagedRequest<'restart'>,
  run: ContainerRun = runContainer,
) => withWorkspaceLock(input.workspace, (files) => restartWorkspace(provider, input, files, run));

const phoneUrls = (port: number) => [
  ...new Set(
    Object.values(networkInterfaces()).flatMap((addresses) =>
      (addresses ?? [])
        .filter((address) => address.family === 'IPv4' && !address.internal)
        .map((address) => `http://${address.address}:${port}`),
    ),
  ),
];

const phoneEndpoint = ({ service, port }: Endpoint): PhoneEndpoint => ({
  service,
  port,
  urls: phoneUrls(port),
});

const reserveState = (workspace: string, state: State, starting?: Owner) =>
  reserve(workspace, async (reserved) => {
    const records = [...state.services, ...(state.phone ?? [])];

    if (records.some(({ port }) => reserved.has(port))) {
      throw new ManagedError('A recorded port is reserved by another workspace.');
    }

    return {
      workspace,
      ports: records.map(({ port }) => port),
      owners: [...records.map(ownerOf), ...(starting ? [starting] : [])],
    };
  });

const phoneDependencies = async (provider: ManagedProvider, requested: string[], state: State) => {
  const dependencies = planServices(provider, requested).filter((id) =>
    provider.services.some((item) => item.id === id && item.kind === 'api'),
  );

  const byService = new Map(state.services.map((item) => [item.service, item]));
  const apis = dependencies.map((id) => byService.get(id));

  const checks = await Promise.all(apis.map(async (api) => Boolean(api && (await serving(api)))));

  const missing = dependencies.find((_, index) => !checks[index]);

  if (missing) throw new ManagedError(`Start ${missing} first.`);

  return apis.flatMap((api) =>
    api ? [{ service: api.service, port: api.port, origin: api.origin }] : [],
  );
};

const reservePhone = async (workspace: string, service: string, state: State) => {
  const records = [...state.services, ...(state.phone ?? [])];
  const self = await readProcessOwner(process.pid);
  let endpoint: Endpoint | undefined;

  await reserve(workspace, async (reserved) => {
    for (const record of records) reserved.add(record.port);

    const [allocated] = await allocate([service], { min: 3100, max: 3199 }, reserved);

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

const forwardPhoneSignals = (pid: number) => {
  const signal = () => signalGroup(pid, 'SIGTERM');

  process.once('SIGINT', signal);
  process.once('SIGTERM', signal);

  return () => {
    process.off('SIGINT', signal);
    process.off('SIGTERM', signal);
  };
};

const startPhone = async (
  provider: ManagedProvider,
  workspace: string,
  files: WorkspaceFiles,
  service: string,
  foreground: boolean,
) => {
  const entry = provider.services.find((item) => item.id === service && item.kind === 'client');

  if (!entry || !provider.phone) throw new ManagedError(`Phone mode does not support ${service}.`);

  const state = (await readState(files)) ?? { services: [] };
  const endpoints = await phoneDependencies(provider, entry.dependencies, state);
  const existing = state.phone?.find((item) => item.service === service);

  if (existing && (await serving(existing))) {
    if (foreground) {
      throw new ManagedError(`${service} phone mode is already running on port ${existing.port}.`);
    }

    return { endpoint: phoneEndpoint(existing) };
  }

  if (existing) await stopProcesses([existing]);

  state.phone = (state.phone ?? []).filter((item) => item.service !== service);

  const endpoint = await reservePhone(workspace, service, state);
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

    const { child, completion } = spawnService(
      { ...launch, service: `phone-${service}` },
      workspace,
      endpoint,
      files,
      foreground,
    );

    if (!child.pid) throw new ManagedError(`${service} phone mode did not start.`);

    const pid = child.pid;

    if (foreground) detachSignals = forwardPhoneSignals(pid);

    record = { ...endpoint, ...(await readProcessOwner(pid)) };
    state.phone.push(record);
    saveState(files, state);
    await reserveState(workspace, state);
    await waitForServices(files, { services: [{ ...record, service: `phone-${service}` }] });

    return {
      endpoint: phoneEndpoint(endpoint),
      completion: foreground ? completion : undefined,
      record,
      detachSignals,
    };
  } catch (error) {
    detachSignals();

    if (record) await stopProcesses([record]);

    state.phone = state.phone.filter((item) => item !== record);
    saveState(files, state);
    await reserveState(workspace, state);
    throw error;
  }
};

export const phone = async (provider: ManagedProvider, input: ManagedRequest<'phone'>) => {
  const { workspace, service } = input;

  return (
    await withWorkspaceLock(workspace, (files) =>
      startPhone(provider, workspace, files, service, false),
    )
  ).endpoint;
};

export const foregroundPhone = async (
  provider: ManagedProvider,
  input: ManagedRequest<'phone'>,
) => {
  const { workspace, service } = input;

  const started = await withWorkspaceLock(workspace, (files) =>
    startPhone(provider, workspace, files, service, true),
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
      await reserveState(workspace, state);
    });
  }
};
