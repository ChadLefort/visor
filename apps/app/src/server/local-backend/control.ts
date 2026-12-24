import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, lstatSync, renameSync } from 'node:fs';
import type { Stats } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { parseAppearance } from '@visor/shared/appearance/themes';
import type { Appearance } from '@visor/shared/appearance/themes';
import { readBoundedJson } from '@visor/shared/bounded-body';
import type { BoundedBodyOptions } from '@visor/shared/bounded-body';
import { compiledBackend, isCompiled } from '@visor/shared/build/bun-executable.node';
import { PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';
import { NewReleaseSchema } from '@visor/shared/build/new-release';
import type { NewRelease } from '@visor/shared/build/new-release';
import { isMissing } from '@visor/shared/fs-errors';
import { InstanceListSchema } from '@visor/shared/link/instances';
import { isSafeNext, LinkMemberChoiceSchema } from '@visor/shared/link/link';
import { ProviderUsageSnapshotSchema } from '@visor/shared/models/provider-usage';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { isLoopbackHost } from '@visor/shared/network';
import {
  CreatedMcpClientSchema,
  CreateMcpClientSchema,
  McpClientNameSchema,
  McpClientsSchema,
} from '@visor/shared/tools/agent-mcp';
import type { CreatedMcpClient, McpClient } from '@visor/shared/tools/agent-mcp';
import * as z from 'zod';

import { PaneSeenSchema } from '~/server/browser/relay/pane-check';
import type { PaneSeen } from '~/server/browser/relay/pane-check';
import type { TaggedInstanceList } from '~/server/settings/instance-list';
import { parseSharingOptions, parseSharingStatus } from '~/server/sharing/sharing-schemas';
import type { SharingOptions, SharingStatus } from '~/server/sharing/sharing-schemas';

import { InstancesReportSchema } from '../instances/check-report';
import type { InstancesReport } from '../instances/check-report';
import { LaunchTimingSchema } from '../runtime/launch-timing';
import type { LaunchTiming } from '../runtime/launch-timing';
import {
  controlPaths,
  fail,
  optionalStat,
  readRecord,
  removeExact,
  safeStat,
  sameFile,
} from './control-files';
import type { ControlPaths } from './control-files';

export type DaemonFile = { path: string; file: string };

type Descriptor = {
  version: 1;
  instanceId: string;
  pid: number;
  database: string;
  origin: string;
  token: string;
  daemon?: DaemonFile;
  build?: string;
};

type SessionClaim = { claim: string; expiresAt: number };

export type BackendClient = {
  origin: string;
  instanceId: string;
  pid: number;
  daemon?: DaemonFile;
  build?: string;
  claimSession: () => Promise<SessionClaim>;
  shutdown: () => Promise<void>;
  /** Shares on the LAN; at launch, only if the owner hasn't turned sharing off. */
  share: (options: SharingOptions, atLaunch?: boolean) => Promise<SharingStatus>;
  unshare: () => Promise<SharingStatus>;
  sharingStatus: () => Promise<SharingStatus>;
  appearance: () => Promise<Appearance>;
  chooseTheme: (theme: string) => Promise<Appearance>;
  instances: () => Promise<InstancesReport>;
  /**
   * The instance list once its tag is other than `tag`; the backend holds the call a few seconds
   * for a change before it answers with the list unchanged.
   */
  instanceList: (tag?: string) => Promise<TaggedInstanceList>;
  signInInstance: (url: string, next?: string) => Promise<string | undefined>;
  usage: () => Promise<ProviderUsageSnapshot[]>;
  reportLaunch: (timing: LaunchTiming) => Promise<void>;
  paneHost: () => Promise<string | undefined>;
  paneSeen: (seen: PaneSeen) => Promise<void>;
  mcpClients: () => Promise<McpClient[]>;
  createMcpClient: (client: Pick<McpClient, 'name' | 'tier'>) => Promise<CreatedMcpClient>;
  revokeMcpClient: (name: string) => Promise<boolean>;
  newRelease: () => Promise<NewRelease | undefined>;
};

type OwnerInput = {
  root: string;
  database: string;
  origin: string;
  build?: string;
  assertOwner: () => Promise<void>;
  issueClaim: () => Promise<SessionClaim>;
  shutdown: () => Promise<void>;
  closed?: () => void;
  sharing: {
    share: (options: SharingOptions, atLaunch: boolean) => Promise<SharingStatus>;
    unshare: () => Promise<SharingStatus>;
    status: () => SharingStatus;
  };
  appearance: {
    read: () => Promise<Appearance>;
    choose: (theme: string) => Promise<Appearance>;
  };
  launchTiming: (timing: LaunchTiming) => void;
  instances: () => Promise<InstancesReport>;
  instanceList: {
    next: (tag: string | undefined, signal: AbortSignal) => Promise<TaggedInstanceList>;
  };
  signInInstance?: (target: { url: string; next?: string }) => Promise<string | undefined>;
  listHoldMs?: number;
  usage: () => Promise<ProviderUsageSnapshot[]>;
  paneHost: () => Promise<string | undefined>;
  paneSeen: (seen: PaneSeen) => void;
  mcpClients: {
    list: () => Promise<McpClient[]>;
    create: (client: Pick<McpClient, 'name' | 'tier'>) => Promise<CreatedMcpClient>;
    revoke: (name: string) => Promise<boolean>;
  };
  newRelease: () => NewRelease | undefined;
};

type ControlAction = keyof typeof CONTROL_ACTIONS;

const random = () => randomBytes(32).toString('hex');

export const daemonFile = async (path: string): Promise<DaemonFile | undefined> => {
  try {
    const real = await realpath(path);
    const file = await stat(real);

    return { path: real, file: `${file.ino}:${file.size}:${Math.trunc(file.mtimeMs)}` };
  } catch {
    return undefined;
  }
};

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
const NewReleaseReplySchema = z.object({ release: z.optional(NewReleaseSchema) });
const LinkSignInReplySchema = z.object({ url: z.url().max(4096).optional() });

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
  build: z
    .string()
    .max(256)
    .refine((build) => !/\p{Cc}/u.test(build))
    .optional(),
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

  const { instanceId, pid, origin, token, daemon, build } = parsed.data;

  return {
    version: 1,
    instanceId,
    pid,
    database,
    origin,
    token,
    ...(daemon ? { daemon } : {}),
    ...(build ? { build } : {}),
  };
};

const socketPath = (paths: ControlPaths, descriptor: Descriptor) =>
  join(paths.runtime, `${descriptor.instanceId.slice(0, 24)}.sock`);

const CONTROL_BODY = { limit: 8192, deadline: 3000 };
const APPEARANCE_REPLY = { ...CONTROL_BODY, limit: 65_536 };
const INSTANCES_REPLY = { ...CONTROL_BODY, limit: 262_144 };

const replyLimit = (action: ControlAction) => {
  const spec: ControlActionSpec = CONTROL_ACTIONS[action];

  return spec.reply ?? CONTROL_BODY;
};

// Bun ends a connection that has sent nothing for ten seconds, so a wait for the list answers first.
const LIST_HOLD_MS = 8000;
const CALL_MS = 3000;

const controlSignal = (action: ControlAction, callMs: number) => {
  const { timeout }: ControlActionSpec = CONTROL_ACTIONS[action];

  if (timeout === 'none') return undefined;

  return AbortSignal.timeout(timeout === 'list' ? LIST_HOLD_MS + callMs : (timeout ?? callMs));
};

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

type ControlExtra = {
  options?: SharingOptions;
  atLaunch?: boolean;
  theme?: string;
  launch?: LaunchTiming;
  seen?: PaneSeen;
  client?: Pick<McpClient, 'name' | 'tier'>;
  name?: string;
  tag?: string;
  target?: { url: string; next?: string };
};

const postControl = async (
  path: string,
  paths: ControlPaths,
  descriptor: Descriptor,
  action: ControlAction,
  challenge: string,
  extra: ControlExtra,
  callMs: number,
) => {
  try {
    return await fetch(`http://localhost/${action}`, {
      unix: path,
      method: 'POST',
      headers: { authorization: `Bearer ${descriptor.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ...identity(descriptor), root: paths.root, challenge, ...extra }),
      signal: controlSignal(action, callMs),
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
  extra: ControlExtra = {},
  callMs = CALL_MS,
) => {
  paths.assertCurrent();

  const path = socketPath(paths, descriptor);
  const socket = await optionalStat(path);

  if (!socket) {
    return undefined;
  }

  safeStat(socket, paths.uid, 'socket');

  const challenge = random();
  const response = await postControl(path, paths, descriptor, action, challenge, extra, callMs);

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
  callMs: number,
  action: Exclude<ControlAction, 'verify'>,
  extra?: ControlExtra,
) => {
  await assertSameRecord(paths, saved);

  const value = await requestControl(paths, descriptor, action, extra, callMs);

  if (!value) {
    throw new Error('Local backend is no longer available.');
  }

  return value;
};

const TaggedListSchema = z.object({ list: InstanceListSchema, tag: z.string().max(64) });

const replyOf = <S extends z.core.$ZodType>(
  schema: S,
  value: unknown,
  message: string,
): z.output<S> => {
  const reply = z.safeParse(schema, value);

  if (!reply.success) throw new Error(message);

  return reply.data;
};

const paneHostOf = (value: Record<string, unknown>) =>
  replyOf(PaneHostReplySchema, value, 'Local backend returned an invalid pane host.').address;

const appearanceOf = (value: Record<string, unknown>) => {
  const appearance = parseAppearance(value.appearance);

  if (!appearance) throw new Error('Local backend returned an invalid appearance.');

  return appearance;
};

type ControlCall = (
  action: Exclude<ControlAction, 'verify'>,
  extra?: ControlExtra,
) => ReturnType<typeof callControl>;

const mcpClientCalls = (
  call: ControlCall,
): Pick<BackendClient, 'mcpClients' | 'createMcpClient' | 'revokeMcpClient'> => ({
  mcpClients: async () =>
    replyOf(
      McpClientsSchema,
      await call('mcp-clients'),
      'Local backend returned invalid MCP clients.',
    ).clients,
  createMcpClient: async (client) =>
    replyOf(
      CreatedMcpClientSchema,
      await call('mcp-create', { client }),
      'Local backend returned an invalid MCP client.',
    ),
  revokeMcpClient: async (name) => (await call('mcp-revoke', { name })).revoked === true,
});

const backendClient = (
  paths: ControlPaths,
  descriptor: Descriptor,
  saved: SavedRecord,
  callMs: number,
): BackendClient => {
  const call: ControlCall = (action, extra) =>
    callControl(paths, descriptor, saved, callMs, action, extra);

  return {
    origin: descriptor.origin,
    instanceId: descriptor.instanceId,
    pid: descriptor.pid,
    ...(descriptor.daemon ? { daemon: descriptor.daemon } : {}),
    ...(descriptor.build ? { build: descriptor.build } : {}),
    claimSession: async () =>
      replyOf(
        SessionClaimSchema,
        await call('claim'),
        'Local backend returned an invalid session claim.',
      ),
    shutdown: async () => {
      await call('shutdown');
    },
    share: async (options, atLaunch = false) =>
      parseSharingStatus((await call('share', { options, atLaunch })).sharing),
    unshare: async () => parseSharingStatus((await call('unshare')).sharing),
    sharingStatus: async () => parseSharingStatus((await call('sharing-status')).sharing),
    appearance: async () => appearanceOf(await call('appearance')),
    chooseTheme: async (theme) => appearanceOf(await call('choose-theme', { theme })),
    instances: async () =>
      replyOf(
        InstancesReportSchema,
        (await call('instances')).report,
        'Local backend returned an invalid instances check.',
      ),
    instanceList: async (tag) =>
      replyOf(
        TaggedListSchema,
        await call('instance-list', { tag }),
        'Local backend returned an invalid instance list.',
      ),
    signInInstance: async (url, next) =>
      replyOf(
        LinkSignInReplySchema,
        await call('link-sign-in', { target: { url, ...(next ? { next } : {}) } }),
        'Local backend returned an invalid instance sign-in.',
      ).url,
    newRelease: async () =>
      replyOf(
        NewReleaseReplySchema,
        await call('new-release'),
        'Local backend returned an invalid release.',
      ).release,
    usage: async () =>
      replyOf(
        z.array(ProviderUsageSnapshotSchema),
        (await call('usage')).usage,
        'Local backend returned invalid usage.',
      ),
    reportLaunch: async (launch) => {
      await call('launch-timing', { launch });
    },
    paneHost: async () => paneHostOf(await call('pane-host')),
    paneSeen: async (seen) => {
      await call('pane-seen', { seen });
    },
    ...mcpClientCalls(call),
  };
};

export const connectBackend = async ({
  root,
  callMs = CALL_MS,
}: {
  root: string;
  callMs?: number;
}): Promise<BackendClient | undefined> => {
  const paths = await controlPaths(root, join(root, PROFILE_DATABASE), false);

  if (!paths) {
    return undefined;
  }

  const saved = await readRecord(paths);

  if (!saved) {
    return undefined;
  }

  const descriptor = parseDescriptor(saved.text, paths.database);

  if (!(await requestControl(paths, descriptor, 'verify', {}, callMs))) {
    return undefined;
  }

  await assertSameRecord(paths, saved);

  return backendClient(paths, descriptor, saved, callMs);
};

type ControlState = {
  input: OwnerInput;
  paths: ControlPaths;
  descriptor: Descriptor;
  socket: string;
  draining: boolean;
  published: boolean;
  closing?: Promise<void>;
  held: AbortController;
  descriptorIdentity?: Stats;
  close: () => Promise<void>;
};

type ControlResponse = ReturnType<typeof identity> & { root: string; challenge: string };

type ControlRequest = {
  state: ControlState;
  value: Record<string, unknown>;
  response: ControlResponse;
};

type ControlActionSpec = {
  keys?: readonly (keyof ControlExtra)[];
  reply?: BoundedBodyOptions;
  timeout?: 'none' | 'list' | number;
  run: (request: ControlRequest) => Response | Promise<Response>;
};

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

  // Bun's server.stop unlinks its original pathname even if somebody replaced the socket.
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

const IDENTITY_KEYS = ['version', 'instanceId', 'pid', 'database', 'origin', 'root', 'challenge'];

const allowedRequest = (value: Record<string, unknown>, spec: ControlActionSpec | undefined) => {
  const allowedKeys = new Set<string>([...IDENTITY_KEYS, ...(spec?.keys ?? [])]);

  return Object.keys(value).every((key) => allowedKeys.has(key));
};

const shutdownControl = async ({ state, response }: ControlRequest) => {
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

const instanceListControl = async ({ state: { input, held }, value, response }: ControlRequest) => {
  const tag = TagSchema.parse(value.tag);

  const signal = AbortSignal.any([
    AbortSignal.timeout(input.listHoldMs ?? LIST_HOLD_MS),
    held.signal,
  ]);

  return Response.json({ ...response, ...(await input.instanceList.next(tag, signal)) });
};

const claimControl = async ({ state, response }: ControlRequest) => {
  const claim = replyOf(
    SessionClaimSchema,
    await state.input.issueClaim(),
    'Invalid local session claim.',
  );

  return Response.json({ ...response, ...claim });
};

const paneHostControl = async ({ state, response }: ControlRequest) => {
  const address = await state.input.paneHost();

  return Response.json({ ...response, ...(address ? { address } : {}) });
};

const linkSignInControl = async ({ state, value, response }: ControlRequest) => {
  const parsed = LinkMemberChoiceSchema.safeParse(value.target);

  if (!parsed.success || !parsed.data.url) throw new Error('Pick an instance to open.');

  const next = parsed.data.next && isSafeNext(parsed.data.next) ? parsed.data.next : undefined;
  const url = await state.input.signInInstance?.({ url: parsed.data.url, next });

  return Response.json({ ...response, ...(url ? { url } : {}) });
};

const mcpCreateControl = async ({ state, value, response }: ControlRequest) => {
  const client = CreateMcpClientSchema.safeParse(value.client);

  if (!client.success) throw new Error('Name the client in 60 characters or fewer.');

  return Response.json({ ...response, ...(await state.input.mcpClients.create(client.data)) });
};

const mcpRevokeControl = async ({ state, value, response }: ControlRequest) => {
  const name = McpClientNameSchema.safeParse(value.name);

  if (!name.success) throw new Error('Name the client to revoke.');

  return Response.json({ ...response, revoked: await state.input.mcpClients.revoke(name.data) });
};

const CONTROL_ACTIONS = {
  verify: { run: ({ response }) => Response.json(response) },
  claim: { run: claimControl },
  shutdown: { timeout: 'none', run: shutdownControl },
  share: {
    keys: ['options', 'atLaunch'],
    timeout: 'none',
    run: async ({ state, value, response }) =>
      Response.json({
        ...response,
        sharing: await state.input.sharing.share(
          parseSharingOptions(value.options),
          value.atLaunch === true,
        ),
      }),
  },
  unshare: {
    timeout: 'none',
    run: async ({ state, response }) =>
      Response.json({ ...response, sharing: await state.input.sharing.unshare() }),
  },
  'sharing-status': {
    run: ({ state, response }) =>
      Response.json({ ...response, sharing: state.input.sharing.status() }),
  },
  appearance: {
    reply: APPEARANCE_REPLY,
    run: async ({ state, response }) =>
      Response.json({ ...response, appearance: await state.input.appearance.read() }),
  },
  'choose-theme': {
    keys: ['theme'],
    reply: APPEARANCE_REPLY,
    run: async ({ state, value, response }) =>
      Response.json({
        ...response,
        appearance: await state.input.appearance.choose(themeId(value.theme)),
      }),
  },
  instances: {
    reply: INSTANCES_REPLY,
    timeout: 60_000,
    run: async ({ state, response }) =>
      Response.json({ ...response, report: await state.input.instances() }),
  },
  'instance-list': {
    keys: ['tag'],
    reply: INSTANCES_REPLY,
    timeout: 'list',
    run: instanceListControl,
  },
  'link-sign-in': {
    keys: ['target'],
    timeout: 10_000,
    run: linkSignInControl,
  },
  usage: {
    reply: INSTANCES_REPLY,
    run: async ({ state, response }) =>
      Response.json({ ...response, usage: await state.input.usage() }),
  },
  'launch-timing': {
    keys: ['launch'],
    run: ({ state, value, response }) => {
      state.input.launchTiming(LaunchTimingSchema.parse(value.launch));

      return Response.json(response);
    },
  },
  'pane-host': { run: paneHostControl },
  'pane-seen': {
    keys: ['seen'],
    run: ({ state, value, response }) => {
      state.input.paneSeen(PaneSeenSchema.parse(value.seen));

      return Response.json(response);
    },
  },
  'mcp-clients': {
    reply: INSTANCES_REPLY,
    run: async ({ state, response }) =>
      Response.json({ ...response, clients: await state.input.mcpClients.list() }),
  },
  'mcp-create': { keys: ['client'], run: mcpCreateControl },
  'mcp-revoke': { keys: ['name'], run: mcpRevokeControl },
  'new-release': {
    run: ({ state, response }) => Response.json({ ...response, release: state.input.newRelease() }),
  },
} satisfies Record<string, ControlActionSpec>;

const ACTION_SPECS = new Map<string, ControlActionSpec>(Object.entries(CONTROL_ACTIONS));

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
  const spec = ACTION_SPECS.get(new URL(request.url).pathname.slice(1));

  if (!allowedRequest(value, spec)) {
    return Response.json(response, { status: 400 });
  }

  try {
    paths.assertCurrent();
    await state.input.assertOwner();

    if (state.draining) {
      return Response.json(response, { status: 409 });
    }

    if (!spec) return Response.json(response, { status: 404 });

    return await spec.run({ state, value, response });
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

  const daemon = await daemonFile(isCompiled() ? compiledBackend() : Bun.main);

  const descriptor: Descriptor = {
    version: 1,
    instanceId: random(),
    pid: process.pid,
    database: paths.database,
    origin: input.origin,
    token: random(),
    ...(daemon ? { daemon } : {}),
    ...(input.build ? { build: input.build } : {}),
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
