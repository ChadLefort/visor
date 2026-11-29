import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, lstatSync, renameSync, type Stats } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';

import {
  type CreatedMcpClient,
  CreatedMcpClientSchema,
  CreateMcpClientSchema,
  type McpClient,
  McpClientNameSchema,
  McpClientsSchema,
} from '@visor/shared/agent-mcp';
import { type Appearance, parseAppearance } from '@visor/shared/appearance/themes';
import { readBoundedJson } from '@visor/shared/bounded-body';
import { type PaneSeen, PaneSeenSchema } from '@visor/shared/browser-pane-check';
import { isMissing } from '@visor/shared/fs-errors';
import { InstanceListSchema } from '@visor/shared/instances';
import {
  type ProviderUsageSnapshot,
  ProviderUsageSnapshotSchema,
} from '@visor/shared/models/provider-usage';
import { isLoopbackHost } from '@visor/shared/network';
import * as z from 'zod';

import type { TaggedInstanceList } from '~/server/settings/instance-list';
import {
  parseSharingOptions,
  parseSharingStatus,
  type SharingOptions,
  type SharingStatus,
} from '~/server/sharing/sharing-runtime';

import { type InstancesReport, InstancesReportSchema } from '../instances/check-report';
import { type LaunchTiming, LaunchTimingSchema } from '../runtime/launch-timing';
import {
  type ControlPaths,
  controlPaths,
  fail,
  optionalStat,
  readRecord,
  removeExact,
  safeStat,
  sameFile,
} from './control-files';

/** The script a backend runs from, and that file's identity, which a reinstall replaces. */
export type DaemonFile = { path: string; file: string };

type Descriptor = {
  version: 1;
  instanceId: string;
  pid: number;
  database: string;
  origin: string;
  token: string;
  daemon?: DaemonFile;
};

type SessionClaim = { claim: string; expiresAt: number };

export type BackendClient = {
  origin: string;
  instanceId: string;
  pid: number;
  daemon?: DaemonFile;
  claimSession: () => Promise<SessionClaim>;
  shutdown: () => Promise<void>;
  /** Shares on the LAN; at launch, only if the owner hasn't turned sharing off. */
  share: (options: SharingOptions, atLaunch?: boolean) => Promise<SharingStatus>;
  unshare: () => Promise<SharingStatus>;
  sharingStatus: () => Promise<SharingStatus>;
  appearance: () => Promise<Appearance>;
  chooseTheme: (theme: string) => Promise<Appearance>;
  /** Checks this instance and the linked ones from the backend, changing nothing. */
  instances: () => Promise<InstancesReport>;
  /**
   * The instance list once its tag is other than `tag`; the backend holds the call a few seconds
   * for a change before it answers with the list unchanged.
   */
  instanceList: (tag?: string) => Promise<TaggedInstanceList>;
  /** Each signed-in account's usage, as the Usage page reads it. */
  usage: () => Promise<ProviderUsageSnapshot[]>;
  /** Hands the desktop launcher's times to the backend's log. */
  reportLaunch: (timing: LaunchTiming) => Promise<void>;
  paneHost: () => Promise<string | undefined>;
  paneSeen: (seen: PaneSeen) => Promise<void>;
  /** The MCP clients the owner let in, as Settings lists them. */
  mcpClients: () => Promise<McpClient[]>;
  /** Lets a client in; its token comes back this once. */
  createMcpClient: (client: Pick<McpClient, 'name' | 'tier'>) => Promise<CreatedMcpClient>;
  /** False when no client has the name. */
  revokeMcpClient: (name: string) => Promise<boolean>;
};

type OwnerInput = {
  root: string;
  database: string;
  origin: string;
  assertOwner: () => Promise<void>;
  issueClaim: () => Promise<SessionClaim>;
  shutdown: () => Promise<void>;
  /** After a shutdown drained and this control has closed, so the process can end. */
  closed?: () => void;
  sharing?: {
    share: (options: SharingOptions, atLaunch: boolean) => Promise<SharingStatus>;
    unshare: () => Promise<SharingStatus>;
    status: () => SharingStatus;
  };
  /** The owner's appearance, for the CLI, which has no session; choosing saves as `POST /appearance` does. */
  appearance?: {
    read: () => Promise<Appearance>;
    choose: (theme: string) => Promise<Appearance>;
  };
  /** Logs the desktop launcher's times, which it has no log of its own for. */
  launchTiming?: (timing: LaunchTiming) => void;
  /** Checks this instance and the linked ones, for `backend-cli instances`. */
  instances?: () => Promise<InstancesReport>;
  /** The instance list, which the Mac app's window follows. */
  instanceList?: {
    next: (tag: string | undefined, signal: AbortSignal) => Promise<TaggedInstanceList>;
  };
  /** Each signed-in account's usage, for `backend-cli usage`, which visor's TUI shows. */
  usage?: () => Promise<ProviderUsageSnapshot[]>;
  paneHost?: () => Promise<string | undefined>;
  paneSeen?: (seen: PaneSeen) => void;
  /** The owner's MCP clients, for `backend-cli mcp`, as Settings manages them. */
  mcpClients?: {
    list: () => Promise<McpClient[]>;
    create: (client: Pick<McpClient, 'name' | 'tier'>) => Promise<CreatedMcpClient>;
    revoke: (name: string) => Promise<boolean>;
  };
};

type ControlAction =
  | 'verify'
  | 'claim'
  | 'shutdown'
  | 'share'
  | 'unshare'
  | 'sharing-status'
  | 'appearance'
  | 'choose-theme'
  | 'instances'
  | 'instance-list'
  | 'usage'
  | 'launch-timing'
  | 'pane-host'
  | 'pane-seen'
  | 'mcp-clients'
  | 'mcp-create'
  | 'mcp-revoke';

const random = () => randomBytes(32).toString('hex');

export const daemonFile = async (path: string): Promise<DaemonFile | undefined> => {
  try {
    const real = await realpath(path);
    const file = await stat(real);

    return { path: real, file: `${file.ino}:${file.size}:${Math.trunc(file.mtimeMs)}` };
  } catch {
    // An unresolved runtime cannot establish the identity of a backend executable.

    return undefined;
  }
};

// Whatever crosses the control socket is a JSON object first.
const ObjectSchema = z.record(z.string(), z.unknown());

const HexSchema = z.string().regex(/^[a-f0-9]{64}$/);

const DaemonFileSchema = z.object({
  path: z
    .string()
    .max(4096)
    .refine((path) => !/\p{Cc}/u.test(path)),
  file: z.string().regex(/^\d+:\d+:\d+$/),
});

const PaneHostReplySchema = z.object({ address: z.url().max(2048).optional() });

const SessionClaimSchema = z.object({
  claim: z.string().min(1).max(4096),
  expiresAt: z.int().refine((expiresAt) => expiresAt > Date.now()),
});

const localOrigin = (origin: string) => {
  try {
    const url = new URL(origin);

    return (
      url.origin === origin &&
      url.protocol === 'http:' &&
      isLoopbackHost(url.hostname) &&
      !url.username &&
      !url.password
    );
  } catch {
    // A malformed origin cannot authorize a local backend request.

    return false;
  }
};

const DescriptorSchema = z.object({
  version: z.literal(1),
  instanceId: HexSchema,
  token: HexSchema,
  pid: z.int().positive(),
  database: z.unknown(),
  origin: z.string().refine(localOrigin),
  daemon: DaemonFileSchema.optional(),
});

const parseDescriptor = (text: string, database: string): Descriptor => {
  let value: unknown;

  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('Local backend descriptor is malformed.');
  }

  const parsed = DescriptorSchema.safeParse(value);

  if (!parsed.success || parsed.data.database !== database) {
    throw new Error('Local backend descriptor has an unsupported protocol or profile.');
  }

  const { instanceId, pid, origin, token, daemon } = parsed.data;

  return { version: 1, instanceId, pid, database, origin, token, ...(daemon ? { daemon } : {}) };
};

const socketPath = (paths: ControlPaths, descriptor: Descriptor) =>
  join(paths.runtime, `${descriptor.instanceId.slice(0, 24)}.sock`);

// A control message is a few hundred bytes; one that's larger or still arriving after 3 seconds is refused.
const CONTROL_BODY = { limit: 8192, deadline: 3000 };

// Except the appearance, which carries up to twenty custom themes back.
const APPEARANCE_REPLY = { ...CONTROL_BODY, limit: 65_536 };

// And the instances check, with a line or two for each linked instance and each one nearby, the
// instance list, and the usage, with every signed-in account's limits.
const INSTANCES_REPLY = { ...CONTROL_BODY, limit: 262_144 };

const replyLimit = (action: ControlAction) => {
  if (['instances', 'instance-list', 'usage', 'mcp-clients'].includes(action))
    return INSTANCES_REPLY;

  return action === 'appearance' || action === 'choose-theme' ? APPEARANCE_REPLY : CONTROL_BODY;
};

// Bun ends a connection that has sent nothing for ten seconds, so a wait for the list answers first.
const LIST_HOLD_MS = 8000;

// Sharing waits as long as it takes; the instances check asks each linked one for a few seconds,
// and the instance list waits for a change.
const controlSignal = (action: ControlAction) => {
  if (action === 'instances') return AbortSignal.timeout(60_000);

  if (action === 'instance-list') return AbortSignal.timeout(LIST_HOLD_MS + 3000);

  return ['shutdown', 'share', 'unshare'].includes(action) ? undefined : AbortSignal.timeout(3000);
};

// A theme id, which the appearance check then has to know.
const themeId = (value: unknown) => {
  const parsed = z.string().min(1).max(64).safeParse(value);

  if (!parsed.success) throw new Error('Pick a theme there is.');

  return parsed.data;
};

const identity = (descriptor: Descriptor) => ({
  version: descriptor.version,
  instanceId: descriptor.instanceId,
  pid: descriptor.pid,
  database: descriptor.database,
  origin: descriptor.origin,
});

const matches = (value: Record<string, unknown>, descriptor: Descriptor) =>
  value.version === descriptor.version &&
  value.instanceId === descriptor.instanceId &&
  value.pid === descriptor.pid &&
  value.database === descriptor.database &&
  value.origin === descriptor.origin;

// What an action sends beside the identity: share's options, the theme to choose or launch times.
type ControlExtra = {
  options?: SharingOptions;
  atLaunch?: boolean;
  theme?: string;
  launch?: LaunchTiming;
  seen?: PaneSeen;
  client?: Pick<McpClient, 'name' | 'tier'>;
  name?: string;
  tag?: string;
};

const postControl = async (
  path: string,
  paths: ControlPaths,
  descriptor: Descriptor,
  action: ControlAction,
  challenge: string,
  extra: ControlExtra = {},
) => {
  try {
    return await fetch(`http://localhost/${action}`, {
      unix: path,
      method: 'POST',
      headers: { authorization: `Bearer ${descriptor.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...identity(descriptor), root: paths.root, challenge, ...extra }),
      signal: controlSignal(action),
      redirect: 'error',
    });
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ECONNREFUSED' || error.code === 'ENOENT')
    ) {
      return undefined;
    }

    throw new Error('Local backend control could not be verified.', { cause: error });
  }
};

const requestControl = async (
  paths: ControlPaths,
  descriptor: Descriptor,
  action: ControlAction,
  extra?: ControlExtra,
) => {
  paths.assertCurrent();

  const path = socketPath(paths, descriptor);
  const socket = await optionalStat(path);

  if (!socket) {
    return undefined;
  }

  safeStat(socket, paths.uid, 'socket');

  const challenge = random();
  const response = await postControl(path, paths, descriptor, action, challenge, extra);

  if (!response) {
    return undefined;
  }

  const parsed = ObjectSchema.safeParse(await readBoundedJson(response.body, replyLimit(action)));
  const value = parsed.success ? parsed.data : undefined;

  if (
    !value ||
    !matches(value, descriptor) ||
    value.challenge !== challenge ||
    value.root !== paths.root
  ) {
    throw new Error('Local backend control identity does not match the private descriptor.');
  }

  paths.assertCurrent();

  if (action !== 'shutdown') {
    const currentSocket = await optionalStat(path);

    if (!currentSocket || !sameFile(currentSocket, socket)) {
      fail();
    }

    safeStat(currentSocket, paths.uid, 'socket');
  }

  if (!response.ok) {
    throw new Error(
      typeof value.error === 'string'
        ? value.error
        : 'Local backend operation was denied or shutdown is blocked.',
    );
  }

  return value;
};

type SavedRecord = NonNullable<Awaited<ReturnType<typeof readRecord>>>;

const assertSameRecord = async (paths: ControlPaths, saved: SavedRecord) => {
  const current = await readRecord(paths);

  if (!current || !sameFile(current.identity, saved.identity) || current.text !== saved.text) {
    fail();
  }
};

const callControl = async (
  paths: ControlPaths,
  descriptor: Descriptor,
  saved: SavedRecord,
  action: Exclude<ControlAction, 'verify'>,
  extra?: ControlExtra,
) => {
  await assertSameRecord(paths, saved);

  const value = await requestControl(paths, descriptor, action, extra);

  if (!value) {
    throw new Error('Local backend is no longer available.');
  }

  return value;
};

const TaggedListSchema = z.object({ list: InstanceListSchema, tag: z.string().max(64) });

const paneHostOf = (value: Record<string, unknown>) => {
  const reply = PaneHostReplySchema.safeParse(value);

  if (!reply.success) throw new Error('Local backend returned an invalid pane host.');

  return reply.data.address;
};

const backendClient = (
  paths: ControlPaths,
  descriptor: Descriptor,
  saved: SavedRecord,
): BackendClient => {
  const call = (action: Exclude<ControlAction, 'verify'>, extra?: ControlExtra) =>
    callControl(paths, descriptor, saved, action, extra);

  const appearanceOf = (value: Record<string, unknown>) => {
    const appearance = parseAppearance(value.appearance);

    if (!appearance) throw new Error('Local backend returned an invalid appearance.');

    return appearance;
  };

  return {
    origin: descriptor.origin,
    instanceId: descriptor.instanceId,
    pid: descriptor.pid,
    ...(descriptor.daemon ? { daemon: descriptor.daemon } : {}),
    claimSession: async () => {
      const value = SessionClaimSchema.safeParse(await call('claim'));

      if (!value.success) {
        throw new Error('Local backend returned an invalid session claim.');
      }

      return value.data;
    },
    shutdown: async () => {
      await call('shutdown');
    },
    share: async (options, atLaunch = false) =>
      parseSharingStatus((await call('share', { options, atLaunch })).sharing),
    unshare: async () => parseSharingStatus((await call('unshare')).sharing),
    sharingStatus: async () => parseSharingStatus((await call('sharing-status')).sharing),
    appearance: async () => appearanceOf(await call('appearance')),
    chooseTheme: async (theme) => appearanceOf(await call('choose-theme', { theme })),
    instances: async () => {
      const report = InstancesReportSchema.safeParse((await call('instances')).report);

      if (!report.success) throw new Error('Local backend returned an invalid instances check.');

      return report.data;
    },
    instanceList: async (tag) => {
      const reply = TaggedListSchema.safeParse(await call('instance-list', { tag }));

      if (!reply.success) throw new Error('Local backend returned an invalid instance list.');

      return reply.data;
    },
    usage: async () => {
      const { usage } = await call('usage');

      if (!Array.isArray(usage)) throw new Error('Local backend returned invalid usage.');

      return usage.map((item) => {
        const snapshot = ProviderUsageSnapshotSchema.safeParse(item);

        if (!snapshot.success) throw new Error('Local backend returned invalid usage.');

        return snapshot.data;
      });
    },
    reportLaunch: async (launch) => {
      await call('launch-timing', { launch });
    },
    paneHost: async () => paneHostOf(await call('pane-host')),
    paneSeen: async (seen) => {
      await call('pane-seen', { seen });
    },
    mcpClients: async () => {
      const reply = McpClientsSchema.safeParse(await call('mcp-clients'));

      if (!reply.success) throw new Error('Local backend returned invalid MCP clients.');

      return reply.data.clients;
    },
    createMcpClient: async (client) => {
      const reply = CreatedMcpClientSchema.safeParse(await call('mcp-create', { client }));

      if (!reply.success) throw new Error('Local backend returned an invalid MCP client.');

      return reply.data;
    },
    revokeMcpClient: async (name) => (await call('mcp-revoke', { name })).revoked === true,
  };
};

export const connectBackend = async (input: {
  root: string;
  database: string;
}): Promise<BackendClient | undefined> => {
  const paths = await controlPaths(input.root, input.database, false);

  if (!paths) {
    return undefined;
  }

  const saved = await readRecord(paths);

  if (!saved) {
    return undefined;
  }

  const descriptor = parseDescriptor(saved.text, paths.database);

  if (!(await requestControl(paths, descriptor, 'verify'))) {
    return undefined;
  }

  await assertSameRecord(paths, saved);

  return backendClient(paths, descriptor, saved);
};

type ControlState = {
  input: OwnerInput;
  paths: ControlPaths;
  descriptor: Descriptor;
  socket: string;
  draining: boolean;
  published: boolean;
  closing?: Promise<void>;
  /** Ends the calls waiting for the instance list to change, so closing needn't wait on them. */
  held: AbortController;
  descriptorIdentity?: Stats;
  close: () => Promise<void>;
};

type ControlResponse = ReturnType<typeof identity> & { root: string; challenge: string };

const removePreviousBackend = async (input: OwnerInput, paths: ControlPaths) => {
  const previous = await readRecord(paths);

  if (!previous) {
    return;
  }

  const descriptor = parseDescriptor(previous.text, paths.database);
  const socket = socketPath(paths, descriptor);
  const before = await optionalStat(socket);

  if (await requestControl(paths, descriptor, 'verify')) {
    throw new Error('A verified local backend already owns this profile.');
  }

  await input.assertOwner();

  const current = await readRecord(paths);
  const after = await optionalStat(socket);

  if (
    !current ||
    current.text !== previous.text ||
    !sameFile(current.identity, previous.identity) ||
    (before ? !after || !sameFile(before, after) : after !== undefined)
  ) {
    fail();
  }

  if (before) {
    removeExact(paths, socket, before);
  }

  removeExact(paths, paths.descriptor, previous.identity);
};

const closeControl = async (
  state: ControlState,
  server: { stop: (closeActiveConnections?: boolean) => Promise<void> },
  socketIdentity: Stats,
) => {
  if (state.closing) {
    return state.closing;
  }

  const { paths } = state;

  state.held.abort();

  // Bun.stop unlinks its original pathname even if somebody replaced the socket.
  paths.assertCurrent();

  if (!sameFile(lstatSync(state.socket), socketIdentity)) {
    throw new Error('Local backend socket was replaced; refusing to unlink it.');
  }

  if (
    state.descriptorIdentity &&
    !sameFile(lstatSync(paths.descriptor), state.descriptorIdentity)
  ) {
    throw new Error('Local backend descriptor was replaced; refusing to remove it.');
  }

  state.published = false;
  state.closing = server.stop(false).then(() => {
    if (state.descriptorIdentity) {
      removeExact(paths, paths.descriptor, state.descriptorIdentity);
    }
  });

  return state.closing;
};

const authorized = (state: ControlState, request: Request) => {
  const auth = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${state.descriptor.token}`);

  return state.published && auth.length === expected.length && timingSafeEqual(auth, expected);
};

const allowedRequest = (value: Record<string, unknown>, action: string) => {
  const allowedKeys = ['version', 'instanceId', 'pid', 'database', 'origin', 'root', 'challenge'];

  if (action === '/share') allowedKeys.push('options', 'atLaunch');

  if (action === '/choose-theme') allowedKeys.push('theme');

  if (action === '/launch-timing') allowedKeys.push('launch');

  if (action === '/pane-seen') allowedKeys.push('seen');

  if (action === '/mcp-create') allowedKeys.push('client');

  if (action === '/mcp-revoke') allowedKeys.push('name');

  if (action === '/instance-list') allowedKeys.push('tag');

  return Object.keys(value).every((key) => allowedKeys.includes(key));
};

const shutdownControl = async (state: ControlState, response: ControlResponse) => {
  state.draining = true;

  try {
    await state.input.shutdown();
  } catch {
    state.draining = false;

    return Response.json(response, { status: 409 });
  }

  // Graceful stop lets this response flush before closing active connections.
  queueMicrotask(() => {
    try {
      void state.close().then(
        () => state.input.closed?.(),
        () => {},
      );
    } catch {
      // A replacement must survive even when the backend already drained.
    }
  });

  return Response.json(response, { headers: { connection: 'close' } });
};

const TagSchema = z.string().max(64).optional();

const instanceListControl = async (
  { input, held }: ControlState,
  value: Record<string, unknown>,
  response: ControlResponse,
) => {
  if (!input.instanceList) throw new Error('The instance list is unavailable.');

  const tag = TagSchema.parse(value.tag);
  const signal = AbortSignal.any([AbortSignal.timeout(LIST_HOLD_MS), held.signal]);

  return Response.json({ ...response, ...(await input.instanceList.next(tag, signal)) });
};

const paneHostControl = async (input: OwnerInput, response: ControlResponse) => {
  const address = await input.paneHost?.();

  return Response.json({ ...response, ...(address ? { address } : {}) });
};

const paneSeenControl = (
  input: OwnerInput,
  value: Record<string, unknown>,
  response: ControlResponse,
) => {
  input.paneSeen?.(PaneSeenSchema.parse(value.seen));

  return Response.json(response);
};

const mcpControl = async (
  { mcpClients }: OwnerInput,
  action: string,
  value: Record<string, unknown>,
  response: ControlResponse,
) => {
  if (!mcpClients) throw new Error('MCP clients are unavailable.');

  if (action === '/mcp-clients')
    return Response.json({ ...response, clients: await mcpClients.list() });

  if (action === '/mcp-create') {
    const client = CreateMcpClientSchema.safeParse(value.client);

    if (!client.success) throw new Error('Name the client in 60 characters or fewer.');

    return Response.json({ ...response, ...(await mcpClients.create(client.data)) });
  }

  const name = McpClientNameSchema.safeParse(value.name);

  if (!name.success) throw new Error('Name the client to revoke.');

  return Response.json({ ...response, revoked: await mcpClients.revoke(name.data) });
};

const runControlAction = async (
  state: ControlState,
  action: string,
  value: Record<string, unknown>,
  response: ControlResponse,
) => {
  const { input } = state;

  if (action === '/verify') {
    return Response.json(response);
  }

  if (action === '/claim') {
    const claim = SessionClaimSchema.safeParse(await input.issueClaim());

    if (!claim.success) {
      throw new Error('Invalid local session claim.');
    }

    return Response.json({ ...response, ...claim.data });
  }

  if (action === '/sharing-status') {
    return Response.json({
      ...response,
      sharing: input.sharing?.status() ?? { state: 'off' },
    });
  }

  if (action === '/share' || action === '/unshare') {
    if (!input.sharing) throw new Error('LAN sharing is unavailable.');

    const sharing =
      action === '/share'
        ? await input.sharing.share(parseSharingOptions(value.options), value.atLaunch === true)
        : await input.sharing.unshare();

    return Response.json({ ...response, sharing });
  }

  if (action === '/appearance' || action === '/choose-theme') {
    if (!input.appearance) throw new Error('The appearance is unavailable.');

    const appearance =
      action === '/appearance'
        ? await input.appearance.read()
        : await input.appearance.choose(themeId(value.theme));

    return Response.json({ ...response, appearance });
  }

  if (action === '/instances') {
    if (!input.instances) throw new Error('The instances check is unavailable.');

    return Response.json({ ...response, report: await input.instances() });
  }

  if (action === '/usage') {
    if (!input.usage) throw new Error('Usage is unavailable.');

    return Response.json({ ...response, usage: await input.usage() });
  }

  if (action === '/launch-timing') {
    input.launchTiming?.(LaunchTimingSchema.parse(value.launch));

    return Response.json(response);
  }

  if (action === '/instance-list') return instanceListControl(state, value, response);

  if (action === '/pane-host') return paneHostControl(input, response);

  if (action === '/pane-seen') return paneSeenControl(input, value, response);

  if (action.startsWith('/mcp-')) return mcpControl(input, action, value, response);

  if (action === '/shutdown') {
    return shutdownControl(state, response);
  }

  return Response.json(response, { status: 404 });
};

const handleControlRequest = async (state: ControlState, request: Request) => {
  if (!authorized(state, request)) {
    return Response.json({ error: 'Local backend authorization denied.' }, { status: 403 });
  }

  let body: unknown;

  try {
    body = await readBoundedJson(request.body, CONTROL_BODY);
  } catch {
    return Response.json({ error: 'Invalid control request.' }, { status: 400 });
  }

  const { descriptor, paths } = state;
  const parsed = ObjectSchema.safeParse(body);
  const value = parsed.success ? parsed.data : undefined;
  const challenge = HexSchema.safeParse(value?.challenge);

  if (
    request.method !== 'POST' ||
    !value ||
    !matches(value, descriptor) ||
    value.root !== paths.root ||
    !challenge.success
  ) {
    return Response.json({ error: 'Control profile or protocol mismatch.' }, { status: 409 });
  }

  const response = { ...identity(descriptor), root: paths.root, challenge: challenge.data };
  const action = new URL(request.url).pathname;

  if (!allowedRequest(value, action)) {
    return Response.json(response, { status: 400 });
  }

  try {
    paths.assertCurrent();
    await state.input.assertOwner();

    if (state.draining) {
      return Response.json(response, { status: 409 });
    }

    return await runControlAction(state, action, value, response);
  } catch (error) {
    return Response.json(
      { ...response, ...(error instanceof Error ? { error: error.message } : {}) },
      { status: 409 },
    );
  }
};

const publishDescriptor = async (state: ControlState) => {
  const { input, paths, descriptor } = state;
  const temporary = join(paths.runtime, `.backend-${descriptor.instanceId}.tmp`);
  const contents = JSON.stringify(descriptor);
  let temporaryIdentity: Stats | undefined;

  try {
    const file = await open(temporary, 'wx', 0o600);

    try {
      temporaryIdentity = await file.stat();
      await file.writeFile(contents);
      await file.sync();
    } finally {
      await file.close();
    }

    await input.assertOwner();
    paths.assertCurrent();

    const ready = safeStat(lstatSync(temporary), paths.uid, 'file');

    if (!sameFile(ready, temporaryIdentity) || ready.size !== Buffer.byteLength(contents)) {
      fail();
    }

    try {
      lstatSync(paths.descriptor);
      throw new Error('Local backend descriptor already exists; refusing to replace it.');
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
    }

    // Publish complete proof and readiness together, without yielding to another request.
    state.published = true;
    renameSync(temporary, paths.descriptor);
    state.descriptorIdentity = temporaryIdentity;
    temporaryIdentity = undefined;
  } catch (error) {
    await state.close();

    if (temporaryIdentity) {
      removeExact(paths, temporary, temporaryIdentity);
    }

    throw error;
  }
};

export const startBackendControl = async (
  input: OwnerInput,
): Promise<{ close: () => Promise<void> }> => {
  await input.assertOwner();

  if (!localOrigin(input.origin)) {
    throw new Error('Local backend control requires a loopback HTTP origin.');
  }

  const paths = await controlPaths(input.root, input.database, true);

  if (!paths) {
    fail();
  }

  await removePreviousBackend(input, paths);

  const daemon = await daemonFile(Bun.main);

  const descriptor: Descriptor = {
    version: 1,
    instanceId: random(),
    pid: process.pid,
    database: paths.database,
    origin: input.origin,
    token: random(),
    ...(daemon ? { daemon } : {}),
  };

  const state: ControlState = {
    input,
    paths,
    descriptor,
    socket: socketPath(paths, descriptor),
    draining: false,
    published: false,
    held: new AbortController(),
    close: async () => closeControl(state, server, socketIdentity),
  };

  const server = Bun.serve({
    unix: state.socket,
    maxRequestBodySize: 8192,
    fetch: (request) => handleControlRequest(state, request),
    error: () => Response.json({ error: 'Local backend control failed.' }, { status: 400 }),
  });

  chmodSync(state.socket, 0o600);

  const socketIdentity = safeStat(lstatSync(state.socket), paths.uid, 'socket');

  await publishDescriptor(state);

  return { close: state.close };
};
