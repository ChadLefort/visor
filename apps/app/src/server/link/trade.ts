import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { rootCertificates } from 'node:tls';

import { getLogger } from '@logtape/logtape';
import { BoundedBodyError, pumpBounded, readBoundedJson } from '@visor/shared/bounded-body';
import type { FrameChat } from '@visor/shared/frame';
import {
  LINK_SYNC_PATH,
  LINK_VERSION,
  type LinkedItems,
  type LinkMember,
} from '@visor/shared/link';
import type { SharedNeeds } from '@visor/shared/linked-needs';
import { isLocalHostname } from '@visor/shared/network-names';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { MAX_PHOTO_BYTES } from '@/server/auth/owner-photo';
import type { SecretRow } from '@/server/database/secret-rows';
import type { BackendRestart } from '@/server/local-backend/restart';
import type { createSerial } from '@/server/runtime/serialize';

import {
  type Field,
  FIELDS,
  type LinkConfig,
  mergeShared,
  parseShared,
  RELINK,
  savedConfig,
  type Shared,
} from './config';
import {
  type Descriptor,
  DescriptorSchema,
  type Group,
  groupAuthority,
  type Member,
  publicMember,
  readGroup,
  sealGroup,
  succeeds,
} from './group-document';
import { PEER_CALL_MS, PeerErrorSchema, peerRefusal, unreachable } from './peer-call';
import type { RecordKind, RecordStore } from './record-store';
import { callClaim, callSigned, type createNonces, signedHeaders } from './signing';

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
  /** This instance's name and badge, from its settings. */
  own: () => Promise<Omit<LinkMember, 'url'>>;
  /** The certificate authority this instance's own certificate is from, when it's Visor's. */
  authority?: () => Promise<string | undefined>;
  /** This instance's own authority, made when first needed, for holding the group's. */
  holdAuthority?: () => Promise<string | undefined>;
  /** The `.local` name this instance shares under, which it registers with the group. */
  host?: () => Promise<string | undefined>;
  setInstances: (members: LinkMember[]) => Promise<void>;
  /** A one-time sign-in for another linked instance to open this one with. */
  issueClaim?: () => string;
  /** What this instance has on now and its own Needs you rows, for the others' sidebars. */
  nowItems?: () => Promise<LinkedItems & SharedNeeds>;
  /** Another linked instance's answer to what it has on now, for what else it carries. */
  heardNow?: (url: string, answer: unknown) => void;
  /** A chat as this instance's wall frame would show it, for another's; none it wouldn't show. */
  frameChat?: (key: string) => Promise<FrameChat | undefined>;
  /** Where the todos and events the group can sync live here. */
  records?: Partial<Record<RecordKind, RecordStore>>;
  backendRestart?: BackendRestart;
  /** Which build this is and how it shares, for another instance checking on it. */
  about?: () => Promise<{ build?: string; sharing?: string }>;
  /** Other instances; tests pass a fake. */
  fetch?: typeof fetch;
  now?: () => number;
};

export type LinkState = {
  options: LinkOptions;
  now: () => number;
  config?: LinkConfig;
  /** Its group ended with an update to how instances link, which Settings says until it links again. */
  relink?: boolean;
  /** The nonces of calls taken lately, so none is taken twice. */
  nonces: ReturnType<typeof createNonces>;
  /** When each field's value was turned down here as invalid, so the same one isn't tried again. */
  rejected: Map<Field, number>;
  serial: ReturnType<typeof createSerial>;
  round?: Promise<void>;
  /** The config as last written, so a save that changes nothing writes nothing. */
  saved?: string;
};

/**
 * The largest link message, a sync carrying a full base64 owner photo plus 64 KiB for the linked
 * group and shared preferences. Every reply from another instance is held to it.
 */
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

/** What two instances trade: the group as its leader signed it, what they share, and the sender. */
export const exchangeBody = (config: LinkConfig) => ({
  version: LINK_VERSION,
  group: config.group.signed,
  shared: config.shared,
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

  if (!parsed.success || !group)
    throw new WorkflowControlError('invalid-request', 'Send the linked group and shared settings.');

  if (parsed.data.version !== undefined && parsed.data.version > LINK_VERSION)
    throw new WorkflowControlError('unavailable', 'A linked instance is newer. Update this one.');

  // An older one reads the shared settings another way, the password among them, so nothing is
  // traded with it until it's updated.
  if ((parsed.data.version ?? 0) < LINK_VERSION)
    throw new WorkflowControlError(
      'unavailable',
      'A linked instance runs an older Visor. Update it to keep them in step.',
    );

  return { group, shared: parseShared(parsed.data.shared), member: parsed.data.member };
};

export const save = async (state: LinkState) => {
  const row = state.config ? savedConfig(state.config) : state.relink ? RELINK : undefined;
  const value = JSON.stringify(row) ?? '';

  if (value === state.saved) return;

  await state.options.row.write(row);
  state.saved = value;
};

/** A call to this instance as its route received it: what the caller signed. */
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

/** Whether a member a call came from is in the group still, under the key it signed with. */
export const stillMember = (state: LinkState, caller: Pick<Member, 'url' | 'key'>) =>
  Boolean(
    state.config?.group.members.some(
      (member) => member.url === caller.url && member.key === caller.key,
    ),
  );

/**
 * Posts to another instance, signed when given this one's config: each call with its own time and
 * nonce, over the address it's sent to and the bytes it carries. A signed call never follows a
 * redirect, as its signature holds for that address alone.
 */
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

/** What an instance answers a path it has no keyed route for, past its public ones. */
const SIGN_IN_ERROR = 'Sign in to control agents.';

/**
 * A request another instance doesn't know, as an older Visor answers one: it finds no such route,
 * asks for the owner's sign-in, which a linked call never needs, or its LAN listener turns away a
 * path it doesn't know as a keyed one, with no error of Visor's own.
 */
const unknownRequest = (url: string, status: number, error: string | undefined) =>
  ((status === 404 || status === 403) &&
    (error === undefined || error === 'Endpoint not found.')) ||
  (status === 401 && error === SIGN_IN_ERROR)
    ? new WorkflowControlError(
        'invalid-request',
        `${new URL(url).host} doesn't know this request, so it may run an older Visor. Update it.`,
      )
    : undefined;

const send = (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  options: { signal: AbortSignal; signedBy?: LinkConfig; pin?: string },
) =>
  post(state, url, path, body, options).catch((error: unknown) => {
    throw unreachable(url, error);
  });

type CallOptions = {
  signed?: boolean;
  limit?: number;
  /** How long the other instance has to answer; a poll waits less than a trade. */
  timeoutMs?: number;
  /** An authority pinned for one call before this instance is linked, as joining is. */
  pin?: string;
};

/** Calls another instance, signed by this one unless it's joining. */
export const call = async (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  { signed = true, limit = LINK_BODY_BYTES, timeoutMs = PEER_CALL_MS, pin }: CallOptions = {},
) => {
  const signal = AbortSignal.timeout(timeoutMs);

  const response = await send(state, url, path, body, {
    signal,
    signedBy: signed ? state.config : undefined,
    pin,
  });

  // Malformed or oversized peer JSON is rejected by the exchange schema or the failure below.
  const value = await readBoundedJson(response.body, {
    limit,
    signal,
  }).catch(() => undefined);

  if (response.ok) return value;

  const error = PeerErrorSchema.safeParse(value).data?.error;
  // A 4xx is the other instance refusing it; anything else may be passing.
  const refused = response.status < 500 && response.status !== 408 && response.status !== 429;

  throw (
    unknownRequest(url, response.status, error) ??
    new WorkflowControlError(refused ? 'invalid-request' : 'unavailable', peerRefusal(url, value))
  );
};

// A default nobody has changed isn't shared, so it never overrides what another one set. A change
// here is stamped past the value it replaces, so it wins over one stamped ahead of this clock.
const noticeFields = async (state: LinkState, current: LinkConfig) => {
  for (const field of FIELDS) {
    const store = state.options.fields[field];

    if (!store) continue;

    const value = (await store.read()) ?? null;
    const entry = current.shared[field];

    if ((entry || value !== null) && !Bun.deepEquals(value, entry?.value))
      current.shared[field] = { value, at: Math.max(state.now(), (entry?.at ?? 0) + 1) };
  }
};

// The leader holds the group's authority while nobody does, and the holder keeps it after handing
// the lead on, so members' certificates don't change with the leader.
const holding = async (state: LinkState, current: LinkConfig) => {
  const holder = groupAuthority(current.group)?.holder;

  return holder === current.self || (!holder && leads(current))
    ? state.options.holdAuthority?.()
    : undefined;
};

// A member the group knows by its `.local` address shares under that name and registers no other.
const registeredHost = async (state: LinkState, self: string) =>
  isLocalHostname(new URL(self).hostname) ? undefined : state.options.host?.();

/** What this instance says of itself: to the group it's in, or to one it's about to start or join. */
export const describe = async (
  state: LinkState,
  self: string,
  current?: LinkConfig,
): Promise<Descriptor> =>
  DescriptorSchema.parse({
    ...(await state.options.own()),
    ca: await state.options.authority?.(),
    host: await registeredHost(state, self),
    holding: current && (await holding(state, current)),
  });

const hostOf = (url: string) => new URL(url).hostname;

/** One `.local` name each, first come: never another member's address or the name it registered. */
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

/** Picks up what changed here since the last look, including this instance's own name and badge. */
export const notice = async (state: LinkState, current: LinkConfig) => {
  await noticeFields(state, current);

  current.own = await describe(state, current.self, current);
  describeMember(state, current, current.self, current.own);
};

/** Back to standing alone, as when it's removed from the group elsewhere. */
export const unlink = async (state: LinkState) => {
  state.config = undefined;
  await save(state);
  await state.options.setInstances([]);
};

// Whether the value went in here. A storage failure is tried again on the next trade; a value this
// instance turned down as invalid waits for a newer one.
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
    if (error instanceof RequestError && error.code === 'invalid-request')
      state.rejected.set(field, entry.at);

    logger.warning('A linked {field} could not be saved here: {reason}', {
      field,
      reason: error instanceof Error ? error.message : String(error),
    });

    return false;
  }
};

/**
 * Takes the group when it's the leader's own and newer than the one held, whoever passed it on,
 * and what's newer of the shared settings, written where each lives here.
 */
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

    if (entry && (await install(state, field, entry, previous[field]?.value))) continue;

    // Still the old value here, so it's kept as it was. Marked as taken, the unchanged value would
    // read as a newer edit and undo the change everywhere.
    if (previous[field]) merged[field] = previous[field];
    else delete merged[field];
  }

  if (!current.group.members.some((member) => member.url === current.self)) return unlink(state);

  await state.options.setInstances(others(current.group, current.self));
};

export const trade = async (state: LinkState, current: LinkConfig, url: string) =>
  adopt(
    state,
    current,
    parseExchange(await call(state, url, LINK_SYNC_PATH, exchangeBody(current))),
  );

const tradeWith = async (state: LinkState, current: LinkConfig, url: string) => {
  // The call itself waits outside the lock, so a peer that hangs never holds up the owner's actions
  // or another instance joining.
  const remote = parseExchange(await call(state, url, LINK_SYNC_PATH, exchangeBody(current)));

  await state.serial(async () => {
    if (state.config === current) await adopt(state, current, remote);
  });
};

const tradeRound = async (state: LinkState) => {
  const current = state.config;

  if (!current) return;

  await state.serial(() => notice(state, current));

  const targets = leads(current)
    ? others(current.group, current.self).map((member) => member.url)
    : [current.group.master];

  for (const url of targets) {
    if (state.config !== current) break;

    await tradeWith(state, current, url).catch(() => {
      logger.debug('A linked-instance exchange could not complete.');
    });
  }

  await state.serial(async () => {
    if (state.config) await save(state);
  });
};

/**
 * The leader trades with each of the others, and they trade with it. One at a time, each on what
 * the last brought; an instance that's away misses this round. A round still going answers for the
 * next one asked for.
 */
export const tick = (state: LinkState) => {
  state.round ??= tradeRound(state).finally(() => {
    state.round = undefined;
  });

  return state.round;
};

/** What a call that saves its reply to a file allows: its size, and how long it may take. */
type FileCallOptions = { limit: number; timeoutMs: number };

// The reply's bytes go to a `.part` beside `dest`, renamed only once all of it arrived in bounds.
const saveReply = async (
  body: ReadableStream<Uint8Array> | null,
  dest: string,
  options: FileCallOptions,
  signal: AbortSignal,
) => {
  const part = `${dest}.${randomUUID()}.part`;
  const sink = Bun.file(part).writer();

  try {
    await pumpBounded(body, { limit: options.limit, signal }, async (chunk) => {
      sink.write(chunk);
      await sink.flush();
    });
    await sink.end();
    await rename(part, dest);
  } catch (error) {
    await Promise.resolve(sink.end()).catch(() => undefined);
    await rm(part, { force: true });

    throw new WorkflowControlError(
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

/**
 * Like `call`, signed the same way, for a reply too large to hold: its bytes go to `dest`. False
 * when the other instance had nothing to send; a refusal or failure throws as `call` does.
 */
export const callToFile = async (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  dest: string,
  options: FileCallOptions,
) => {
  const signal = AbortSignal.timeout(options.timeoutMs);
  const response = await send(state, url, path, body, { signal, signedBy: state.config });

  if (response.status === 204) return false;

  if (!response.ok) {
    const error = PeerErrorSchema.safeParse(
      await readBoundedJson(response.body, { limit: 65_536, signal }).catch(() => undefined),
    ).data?.error;

    // Only the other instance refusing the file itself is final: it isn't this caller's, it's
    // another repository's, or it's too large. A sign-in refused while instances relink, or
    // anything else, may clear up, so the caller tries again.
    throw (
      unknownRequest(url, response.status, error) ??
      new WorkflowControlError(
        FINAL_STATUSES.has(response.status) ? 'invalid-request' : 'unavailable',
        error ?? `${new URL(url).host} didn't send it.`,
      )
    );
  }

  await saveReply(response.body, dest, options, signal);

  return true;
};
