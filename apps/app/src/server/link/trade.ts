import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { rootCertificates } from 'node:tls';

import { getLogger } from '@logtape/logtape';
import type { FrameChatWords } from '@visor/frame-shared/wire/frame';
import { BoundedBodyError, pumpBounded, readBoundedJson } from '@visor/shared/bounded-body';
import { LINK_SYNC_PATH, LINK_VERSION } from '@visor/shared/link/link';
import type { LinkedItems, LinkedVm, LinkMember, LinkView } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';
import { isLocalHostname } from '@visor/shared/sharing/network-names';
import * as z from 'zod';

import { MAX_PHOTO_BYTES } from '~/server/auth/owner-photo';
import type { SecretRow } from '~/server/database/secret-rows';
import type { BackendRestart } from '~/server/local-backend/restart';
import type { SharedNeeds } from '~/server/needs/linked-needs';
import type { Updater } from '~/server/new-release/updater';
import type { createSerial } from '~/server/runtime/serialize';

import { FIELDS, mergeShared, nextStamp, parseShared, savedConfig } from './config';
import type { Field, LinkConfig, Shared } from './config';
import {
  DescriptorSchema,
  groupAuthority,
  publicMember,
  readGroup,
  sealGroup,
  succeeds,
} from './group-document';
import type { Descriptor, Group, Member } from './group-document';
import {
  NEWER_PEER,
  PEER_CALL_MS,
  PeerErrorSchema,
  peerRefusal,
  PeerRefusedError,
  unreachable,
  unrecognizedBy,
} from './peer-call';
import type { RecordKind, RecordStore } from './record-store';
import { callClaim, callSigned, signedHeaders } from './signing';
import type { createNonces } from './signing';

const logger = getLogger(['visor', 'link', 'trade']);

/**
 * Where a shared value lives on this instance. A read gives undefined while it's still the default,
 * and writing null puts the default back. A write is told the group's value it replaces, none when
 * this instance had no say in the group yet, as on joining. It throws for a value it won't keep.
 */
export type FieldStore = {
  read: () => Promise<unknown>;
  write: (value: unknown, replaced?: unknown) => Promise<void>;
};

export type LinkOptions = {
  row: SecretRow;
  fields: Partial<Record<Field, FieldStore>>;
  own: () => Promise<Omit<LinkMember, 'url'>>;
  authority: () => Promise<string | undefined>;
  holdAuthority: () => Promise<string | undefined>;
  host: () => Promise<string | undefined>;
  setInstances: (members: LinkMember[]) => Promise<void>;
  issueClaim?: () => string;
  nowItems: () => Promise<LinkedItems & SharedNeeds>;
  heardNow: (url: string, answer: unknown) => void;
  vms: () => readonly LinkedVm[];
  loadVms: () => Promise<unknown>;
  forVms?: (known: {
    machines: readonly LinkMember[];
    vms: readonly LinkMember[];
  }) => LinkView['forVms'];
  given?: (() => readonly LinkMember[]) | undefined;
  frameChat: (key: string) => Promise<FrameChatWords | undefined>;
  records: Partial<Record<RecordKind, RecordStore>>;
  backendRestart?: Pick<BackendRestart, 'status' | 'request'>;
  updater?: Pick<Updater, 'status' | 'update' | 'leads'>;
  about: () => Promise<{ build?: string; sharing?: string }>;
  fetch?: typeof fetch;
  now?: () => number;
};

export type LinkState = {
  options: LinkOptions;
  now: () => number;
  config?: LinkConfig;
  nonces: ReturnType<typeof createNonces>;
  rejected: Map<Field, number>;
  vms: Map<string, readonly LinkedVm[]>;
  serial: ReturnType<typeof createSerial>;
  changed: () => Promise<void>;
  unsaved?: boolean;
  saved?: string;
};

export const LINK_BODY_BYTES = Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 65_536;

/**
 * The authorities other instances' certificates may come from: those pinned when linking with a
 * matching code, the ones members say they use and the group's, besides the usual public ones. They count only
 * for `.local` names, which is all they may vouch for, so an instance at a public address, like
 * behind a reverse proxy, is trusted only as the public authorities say.
 */
export const pinnedTls = ({ config }: LinkState, url: string, pin?: string) => {
  if (!URL.canParse(url) || !isLocalHostname(new URL(url).hostname)) return {};

  const pins = [
    ...(pin ? [pin] : []),
    ...(config?.cas ?? []),
    ...(config?.group.members.flatMap((member) =>
      [member.ca, member.holds].filter((ca) => ca !== undefined),
    ) ?? []),
  ];

  return pins.length ? { tls: { ca: [...new Set(pins), ...rootCertificates] } } : {};
};

export const others = (group: Group, self: string) =>
  group.members.filter((member) => member.url !== self).map(publicMember);

export const leads = (config: LinkConfig) => config.group.master === config.self;

export const exchangeBody = (config: LinkConfig) => ({
  version: LINK_VERSION,
  group: config.group.signed,
  shared: Object.fromEntries(Object.entries(config.shared).filter(([, { at }]) => at > 0)),
  ...(config.own ? { member: config.own } : {}),
});

const ExchangeSchema = z.object({
  version: z.number().optional().catch(undefined),
  group: z.unknown(),
  shared: z.unknown().optional(),
  member: DescriptorSchema.optional().catch(undefined),
});

export const parseExchange = (value: unknown) => {
  const parsed = ExchangeSchema.safeParse(value);
  const group = parsed.success ? readGroup(parsed.data.group) : undefined;

  if (!parsed.success || !group) {
    throw new RequestError('invalid-request', 'Send the linked group and shared settings.');
  }

  if (parsed.data.version !== undefined && parsed.data.version > LINK_VERSION) {
    throw new RequestError('unavailable', NEWER_PEER);
  }

  if ((parsed.data.version ?? 0) < LINK_VERSION) {
    throw new RequestError(
      'unavailable',
      'A linked instance runs an older Visor. Update it to keep them in step.',
    );
  }

  return { group, shared: parseShared(parsed.data.shared), member: parsed.data.member };
};

export type Exchange = ReturnType<typeof parseExchange>;

export const save = async (state: LinkState) => {
  const row = state.config ? savedConfig(state.config) : undefined;
  const value = JSON.stringify(row) ?? '';

  if (value === state.saved) return;

  await state.options.row.write(row);
  state.saved = value;
  void state.changed();
};

export type ReceivedCall = { method: string; path: string; headers: Headers; body: Uint8Array };

const claimOf = (state: LinkState, headers: Headers) => {
  const claim = callClaim(headers, state.now());
  const member = claim && state.config?.group.members.find((item) => item.url === claim.url);

  return claim && member ? { claim, member } : undefined;
};

/**
 * Whether a call names a current member, a time near this instance's clock and a well-formed
 * nonce and signature. Asked before the body is read, so a stranger can't hold a request open.
 */
export const claimed = (state: LinkState, headers: Headers) =>
  claimOf(state, headers) !== undefined;

/**
 * The member a call comes from, once its signature over the call and its exact bytes checks out
 * against that member's key, for this instance's own address, with a nonce not seen before. Asked
 * once per call: a second look at the same call is a replay.
 */
export const verifiedCaller = (state: LinkState, call: ReceivedCall) => {
  const { config } = state;
  const found = claimOf(state, call.headers);

  if (!config || !found) return undefined;

  const signed = callSigned(found.member.key, found.claim, {
    method: call.method,
    origin: config.self,
    path: call.path,
    body: call.body,
  });

  return signed && state.nonces.take(found.member.url, found.claim.nonce)
    ? found.member
    : undefined;
};

export const stillMember = (state: LinkState, caller: Pick<Member, 'url' | 'key'>) =>
  Boolean(
    state.config?.group.members.some(
      (member) => member.url === caller.url && member.key === caller.key,
    ),
  );

/** A signed call never follows a redirect, as its signature holds for that address alone. */
export const post = (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  { signal, signedBy, pin }: { signal: AbortSignal; signedBy?: LinkConfig; pin?: string },
) => {
  const text = JSON.stringify(body);

  return (state.options.fetch ?? fetch)(`${url}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(signedBy
        ? signedHeaders(signedBy, { method: 'POST', origin: url, path, body: text }, state.now())
        : {}),
    },
    body: text,
    ...(signedBy ? { redirect: 'error' as const } : {}),
    ...pinnedTls(state, url, pin),
    signal,
  });
};

const SIGN_IN_ERROR = 'Sign in to control agents.';

/**
 * A request another instance doesn't know, as an older Visor answers one: it finds no such route,
 * asks for the owner's sign-in, which a linked call never needs, or its LAN listener turns away a
 * path it doesn't know as a keyed one, with no error of Visor's own.
 */
const unknownRequest = (
  url: string,
  status: number,
  error: string | undefined,
  name = new URL(url).host,
) =>
  ((status === 404 || status === 403) &&
    (error === undefined || error === 'Endpoint not found.')) ||
  (status === 401 && error === SIGN_IN_ERROR)
    ? new PeerRefusedError(
        'outdated',
        `${name} doesn't know this request, so it may run an older Visor. Update it.`,
      )
    : undefined;

const send = (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  { name, ...options }: { signal: AbortSignal; signedBy?: LinkConfig; pin?: string; name?: string },
) =>
  post(state, url, path, body, options).catch((error: unknown) => {
    throw unreachable(url, error, name);
  });

type CallOptions = {
  signed?: boolean;
  limit?: number;
  timeoutMs?: number;
  pin?: string;
  name?: string;
};

const refusal = (
  url: string,
  { status }: Response,
  value: unknown,
  name = new URL(url).host,
): RequestError => {
  const older = unknownRequest(url, status, PeerErrorSchema.safeParse(value).data?.error, name);

  if (older) return older;

  if (status === 401) return new PeerRefusedError('unrecognized', unrecognizedBy(name));

  const message = peerRefusal(url, value, name);

  if (status >= 500 || status === 408 || status === 429) {
    return new RequestError('unavailable', message);
  }

  return new PeerRefusedError(status === 400 ? 'invalid' : 'refused', message);
};

export const holdOpen = async (
  state: LinkState,
  url: string,
  path: string,
  signal: AbortSignal,
) => {
  const slow = new AbortController();
  const timer = setTimeout(() => slow.abort(), PEER_CALL_MS);

  const response = await send(
    state,
    url,
    path,
    {},
    {
      signal: AbortSignal.any([signal, slow.signal]),
      signedBy: state.config,
    },
  ).finally(() => clearTimeout(timer));

  if (response.ok) return response;

  throw refusal(
    url,
    response,
    await readBoundedJson(response.body, { limit: LINK_BODY_BYTES, signal }).catch(() => undefined),
  );
};

export const call = async (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  { signed = true, limit = LINK_BODY_BYTES, timeoutMs = PEER_CALL_MS, pin, name }: CallOptions = {},
) => {
  const signal = AbortSignal.timeout(timeoutMs);

  const response = await send(state, url, path, body, {
    signal,
    signedBy: signed ? state.config : undefined,
    pin,
    name,
  });

  const value = await readBoundedJson(response.body, {
    limit,
    signal,
  }).catch((error: unknown) => {
    const arrived = error instanceof BoundedBodyError && error.reason !== 'cancelled';

    if (response.ok && !arrived) throw unreachable(url, error, name);
  });

  if (response.ok) return value;

  throw refusal(url, response, value, name);
};

// A default nobody has changed isn't shared, so it never overrides what another one set. A change
// here is stamped past the value it replaces, so it wins over one stamped ahead of this clock.
const noticeFields = async (state: LinkState, current: LinkConfig) => {
  for (const field of FIELDS) {
    const store = state.options.fields[field];

    if (!store) continue;

    const value = (await store.read()) ?? null;
    const entry = current.shared[field];

    if ((entry || value !== null) && !Bun.deepEquals(value, entry?.value)) {
      const unread = entry && entry.value === undefined;

      current.shared[field] = { value, at: unread ? entry.at : nextStamp(state.now(), entry?.at) };
    }
  }
};

// The leader holds the group's authority while nobody does, and the holder keeps it after handing
// the lead on, so members' certificates don't change with the leader.
const holding = async (state: LinkState, current: LinkConfig) => {
  const holder = groupAuthority(current.group)?.holder;

  return holder === current.self || (!holder && leads(current))
    ? state.options.holdAuthority()
    : undefined;
};

const registeredHost = async (state: LinkState, self: string) =>
  isLocalHostname(new URL(self).hostname) ? undefined : state.options.host();

export const describe = async (
  state: LinkState,
  self: string,
  current?: LinkConfig,
): Promise<Descriptor> =>
  DescriptorSchema.parse({
    ...(await state.options.own()),
    ca: await state.options.authority(),
    host: await registeredHost(state, self),
    holding: current && (await holding(state, current)),
  });

const hostOf = (url: string) => new URL(url).hostname;

export const freeHost = (group: Group, url: string, host: string | undefined) =>
  host !== undefined &&
  !group.members.some(
    (member) => member.url !== url && (hostOf(member.url) === host || member.host === host),
  )
    ? host
    : undefined;

/**
 * The leader writes what a member says of itself into the group. The group's authority stays with
 * the member the leader gave it to for as long as that member still holds the same one; no member
 * can name itself the holder or swap the authority, and only the leader takes it up when it's free.
 */
export const describeMember = (
  state: LinkState,
  current: LinkConfig,
  url: string,
  { holding: held, host, ...said }: Descriptor,
) => {
  const entry = current.group.members.find((member) => member.url === url);

  if (!entry || !leads(current)) return;

  const holds = url === current.self || entry.holds === held ? held : undefined;
  const registered = freeHost(current.group, url, host);

  const next: Member = {
    url,
    key: entry.key,
    ...said,
    ...(holds ? { holds } : {}),
    ...(registered ? { host: registered } : {}),
  };

  if (Bun.deepEquals(next, entry)) return;

  current.group = sealGroup(current.signing, {
    ...current.group,
    members: current.group.members.map((member) => (member.url === url ? next : member)),
    version: current.group.version + 1,
  });
};

export const notice = async (state: LinkState, current: LinkConfig) => {
  await noticeFields(state, current);

  current.own = await describe(state, current.self, current);
  describeMember(state, current, current.self, current.own);
};

export const unlink = async (state: LinkState) => {
  state.config = undefined;
  await save(state);
  await state.options.setInstances([]);
};

const install = async (
  state: LinkState,
  field: Field,
  entry: { value: unknown; at: number },
  replaced: unknown,
) => {
  if (state.rejected.get(field) === entry.at) return false;

  try {
    await state.options.fields[field]?.write(entry.value, replaced);
    state.rejected.delete(field);

    return true;
  } catch (error) {
    if (error instanceof RequestError && error.code === 'invalid-request') {
      state.rejected.set(field, entry.at);
    } else state.unsaved = true;

    logger.warning('A linked {field} could not be saved here: {reason}', {
      field,
      reason: error instanceof Error ? error.message : String(error),
    });

    return false;
  }
};

export const adopt = async (
  state: LinkState,
  current: LinkConfig,
  remote: { group: Group; shared: Shared },
) => {
  if (succeeds(current.group, remote.group)) current.group = remote.group;

  const { merged, changed } = mergeShared(current.shared, remote.shared, state.now());
  const previous = current.shared;

  current.shared = merged;

  for (const field of changed) {
    const entry = merged[field];
    const before = previous[field];

    if (entry && (await install(state, field, entry, before?.at ? before.value : undefined))) {
      continue;
    }

    // Still the old value here, so it's kept as it was. Marked as taken, the unchanged value would
    // read as a newer edit and undo the change everywhere.
    merged[field] = before ?? {
      value: await state.options.fields[field]?.read().then(
        (value) => value ?? null,
        () => undefined,
      ),
      at: 0,
    };
  }

  if (!current.group.members.some((member) => member.url === current.self)) return unlink(state);

  await state.options.setInstances(others(current.group, current.self)).catch((error: unknown) => {
    state.unsaved = true;
    logger.warning('The linked instances could not be saved here: {reason}', {
      reason: error instanceof Error ? error.message : String(error),
    });
  });
};

export const trade = async (state: LinkState, current: LinkConfig, url: string) =>
  adopt(
    state,
    current,
    parseExchange(await call(state, url, LINK_SYNC_PATH, exchangeBody(current))),
  );

export const tradeWith = async (state: LinkState, current: LinkConfig, url: string) => {
  // The call itself waits outside the lock, so a peer that hangs never holds up the owner's actions
  // or another instance joining.
  const remote = parseExchange(await call(state, url, LINK_SYNC_PATH, exchangeBody(current)));

  await state.serial(async () => {
    if (state.config === current) await adopt(state, current, remote);
  });
};

const RUN_BUNDLE_BYTES = 512 * 1024 * 1024;
const RUN_BUNDLE_MS = 10 * 60_000;

export const saveBundle = async (
  body: ReadableStream<Uint8Array> | null,
  dest: string,
  signal = AbortSignal.timeout(RUN_BUNDLE_MS),
) => {
  const part = `${dest}.${randomUUID()}.part`;
  const sink = Bun.file(part).writer();

  try {
    await pumpBounded(body, { limit: RUN_BUNDLE_BYTES, signal }, async (chunk) => {
      await sink.write(chunk);
      await sink.flush();
    });
    await sink.end();
    await rename(part, dest);
  } catch (error) {
    await Promise.resolve(sink.end()).catch(() => undefined);
    await rm(part, { force: true });

    throw new RequestError(
      error instanceof BoundedBodyError && error.reason === 'too-large'
        ? 'invalid-request'
        : 'unavailable',
      error instanceof BoundedBodyError && error.reason === 'too-large'
        ? 'The reply was too large to take.'
        : "The reply didn't arrive whole.",
    );
  }
};

const FINAL_STATUSES = new Set([404, 409, 413]);

export const keepBundle = async (
  response: Response,
  dest: string,
  { url, signal, name }: { url?: string; signal?: AbortSignal; name?: string } = {},
) => {
  if (response.status === 204) return false;

  if (!response.ok) {
    const error = PeerErrorSchema.safeParse(
      await readBoundedJson(response.body, { limit: 65_536, signal }).catch(() => undefined),
    ).data?.error;

    // Only the other instance refusing the file itself is final: it isn't this caller's, it's
    // another repository's, or it's too large. A sign-in refused while instances relink, or
    // anything else, may clear up, so the caller tries again.
    throw (
      (url && unknownRequest(url, response.status, error, name)) ||
      new RequestError(
        FINAL_STATUSES.has(response.status) ? 'invalid-request' : 'unavailable',
        error ?? `${name ?? (url ? new URL(url).host : 'This computer')} didn't send it.`,
      )
    );
  }

  await saveBundle(response.body, dest, signal);

  return true;
};

export const callForBundle = async (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  dest: string,
  name?: string,
) => {
  const signal = AbortSignal.timeout(RUN_BUNDLE_MS);
  const response = await send(state, url, path, body, { signal, signedBy: state.config, name });

  return keepBundle(response, dest, { url, signal, name });
};
