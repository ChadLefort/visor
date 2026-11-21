import { randomUUID } from 'node:crypto';
import { rename, rm } from 'node:fs/promises';
import { rootCertificates } from 'node:tls';

import { getLogger } from '@logtape/logtape';
import { BoundedBodyError, pumpBounded, readBoundedJson } from '@visor/shared/bounded-body';
import type { FrameChat } from '@visor/shared/frame';
import {
  LINK_INSTANCE_HEADER,
  LINK_SYNC_PATH,
  LINK_VERSION,
  type LinkedItems,
  type LinkMember,
} from '@visor/shared/link';
import { ErrorSchema, RequestError, WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { MAX_PHOTO_BYTES } from '@/server/auth/owner-photo';
import type { SecretRow } from '@/server/database/secret-rows';
import type { BackendRestart } from '@/server/local-backend/restart';

import {
  type Field,
  FIELDS,
  type Group,
  groupAuthority,
  type LinkConfig,
  memberFrom,
  mergeShared,
  newerGroup,
  parseGroup,
  parseShared,
  type Shared,
} from './config';
import type { RecordKind, RecordStore } from './record-store';

const logger = getLogger(['visor', 'link', 'trade']);

/**
 * Where a shared value lives on this instance. A read gives undefined while it's still the default,
 * and writing null puts the default back. A write throws for a value it won't keep.
 */
export type FieldStore = { read: () => Promise<unknown>; write: (value: unknown) => Promise<void> };

export type LinkOptions = {
  row: SecretRow;
  fields: Partial<Record<Field, FieldStore>>;
  /** This instance's name and badge, from its settings. */
  own: () => Promise<Omit<LinkMember, 'url'>>;
  /** The certificate authority this instance's own certificate is from, when it's Visor's. */
  authority?: () => Promise<string | undefined>;
  /** This instance's own authority, made when first needed, for holding the group's. */
  holdAuthority?: () => Promise<string | undefined>;
  setInstances: (members: LinkMember[]) => Promise<void>;
  /** A one-time sign-in for another linked instance to open this one with. */
  issueClaim?: () => string;
  /** What this instance has on now, for the others' sidebars. */
  nowItems?: () => Promise<LinkedItems>;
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
  /** When each field's value was turned down here as invalid, so the same one isn't tried again. */
  rejected: Map<Field, number>;
  running: Promise<void>;
  round?: Promise<void>;
  /** The config as last written, so a save that changes nothing writes nothing. */
  saved?: string;
  /** An authority pinned for one call before this instance is linked, as joining is. */
  pin?: string;
};

const CALL_MS = 10_000;

/**
 * The largest link message, a sync carrying a full base64 owner photo plus 64 KiB for the linked
 * group and shared preferences. Every reply from another instance is held to it.
 */
export const LINK_BODY_BYTES = Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 65_536;

export const publicMember = ({
  keyHash: _hash,
  ca: _ca,
  holds: _holds,
  ...member
}: Group['members'][number]): LinkMember => member;

/**
 * The authorities other instances' certificates may come from: those pinned when linking with a
 * matching code, the ones members say they use and the group's, besides the usual public ones. They count only
 * for `.local` names, which is all they may vouch for, so an instance at a public address, like
 * behind a reverse proxy, is trusted only as the public authorities say.
 */
export const pinnedTls = ({ config, pin }: LinkState, url: string) => {
  if (!URL.canParse(url) || !new URL(url).hostname.endsWith('.local')) return {};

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

export const exchangeBody = (config: LinkConfig) => ({
  version: LINK_VERSION,
  group: config.group,
  shared: config.shared,
});

const ExchangeSchema = z.object({
  version: z.number().optional().catch(undefined),
  group: z.unknown(),
  shared: z.unknown().optional(),
});

export const parseExchange = (value: unknown) => {
  const parsed = ExchangeSchema.safeParse(value);
  const group = parsed.success ? parseGroup(parsed.data.group) : undefined;

  if (!parsed.success || !group)
    throw new WorkflowControlError('invalid-request', 'Send the linked group and shared settings.');

  if (parsed.data.version !== undefined && parsed.data.version > LINK_VERSION)
    throw new WorkflowControlError('unavailable', 'A linked instance is newer. Update this one.');

  return { group, shared: parseShared(parsed.data.shared) };
};

// One change at a time, so a trade and an owner's action never write over each other.
export const serial = <T>(state: LinkState, work: () => Promise<T>) => {
  const next = state.running.then(work);

  state.running = next.then(
    () => {},
    () => {},
  );

  return next;
};

// Each round saves what it traded, which is mostly what was already there.
export const save = async (state: LinkState) => {
  const value = JSON.stringify(state.config) ?? '';

  if (value === state.saved) return;

  await state.options.row.write(state.config);
  state.saved = value;
};

/** The link key and address that sign a call from this instance. */
export const signature = (config: LinkConfig) => ({
  Authorization: `Bearer ${config.key}`,
  [LINK_INSTANCE_HEADER]: config.self,
});

/** The linked instance a call comes from, while this one is linked. */
export const callerOf = (state: LinkState, headers: Headers) =>
  state.config ? memberFrom(state.config.group, headers) : undefined;

/**
 * Posts to another instance, signed when given this one's config. A signed call never follows a
 * redirect, so the key only ever reaches the address it was meant for.
 */
export const post = (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  { signal, signedBy }: { signal: AbortSignal; signedBy?: LinkConfig },
) =>
  (state.options.fetch ?? fetch)(`${url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(signedBy ? signature(signedBy) : {}) },
    body: JSON.stringify(body),
    ...(signedBy ? { redirect: 'error' as const } : {}),
    ...pinnedTls(state, url),
    signal,
  });

/** What Bun says when a certificate doesn't check out, as opposed to nothing answering. */
const CERTIFICATE_ERRORS = new Set([
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'CERT_SIGNATURE_FAILURE',
  'CERT_UNTRUSTED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
]);

/** The TLS failure a fetch failed with, when that's why. */
export const certificateError = (error: unknown) => {
  const code =
    error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined;

  return code && CERTIFICATE_ERRORS.has(code) ? code : undefined;
};

/** Why another instance couldn't be reached: a certificate this one doesn't trust, or no answer. */
export const unreachable = (url: string, error: unknown) => {
  const host = new URL(url).host;
  const code = certificateError(error);

  return new WorkflowControlError(
    'unavailable',
    code
      ? `${host}'s certificate isn't one this instance trusts (${code}). Run the same Visor on both, or link its .local address by code.`
      : `${host} isn't answering.`,
  );
};

/** What an instance answers a path it has no keyed route for, past its public ones. */
const SIGN_IN_ERROR = 'Sign in to control agents.';

/**
 * A request another instance doesn't know, as an older Visor answers one: it finds no such route,
 * or asks for the owner's sign-in, which a linked call never needs.
 */
const unknownRequest = (url: string, status: number, error: string | undefined) =>
  (status === 404 && (error === undefined || error === 'Endpoint not found.')) ||
  (status === 401 && error === SIGN_IN_ERROR)
    ? new WorkflowControlError(
        'unavailable',
        `${new URL(url).host} doesn't know this request, so it may run an older Visor. Update it.`,
      )
    : undefined;

const send = (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  options: { signal: AbortSignal; signedBy?: LinkConfig },
) =>
  post(state, url, path, body, options).catch((error: unknown) => {
    throw unreachable(url, error);
  });

type CallOptions = {
  /** Signed with this instance's link key, as every call is but joining. */
  signed?: boolean;
  limit?: number;
  /** How long the other instance has to answer; a poll waits less than a trade. */
  timeoutMs?: number;
};

/** Calls another instance, signed with this one's link key unless it's joining. */
export const call = async (
  state: LinkState,
  url: string,
  path: string,
  body: unknown,
  { signed = true, limit = LINK_BODY_BYTES, timeoutMs = CALL_MS }: CallOptions = {},
) => {
  const signal = AbortSignal.timeout(timeoutMs);

  const response = await send(state, url, path, body, {
    signal,
    signedBy: signed ? state.config : undefined,
  });

  // Malformed or oversized peer JSON is rejected by the exchange schema or the failure below.
  const value = await readBoundedJson(response.body, {
    limit,
    signal,
  }).catch(() => undefined);

  if (response.ok) return value;

  const failure = ErrorSchema.safeParse(value);
  // A 4xx is the other instance refusing it; anything else may be passing.
  const refused = response.status < 500 && response.status !== 408 && response.status !== 429;

  throw (
    unknownRequest(url, response.status, failure.success ? failure.data.error : undefined) ??
    new WorkflowControlError(
      refused ? 'invalid-request' : 'unavailable',
      failure.success ? failure.data.error : `${new URL(url).host} didn't take the link request.`,
    )
  );
};

// A default nobody has changed isn't shared, so it never overrides what another one set.
const noticeFields = async (state: LinkState, current: LinkConfig) => {
  for (const field of FIELDS) {
    const store = state.options.fields[field];

    if (!store) continue;

    const value = (await store.read()) ?? null;
    const entry = current.shared[field];

    if ((entry || value !== null) && !Bun.deepEquals(value, entry?.value))
      current.shared[field] = { value, at: state.now() };
  }
};

// The leader holds the group's authority while nobody does, and the holder keeps it after handing
// the lead on, so members' certificates don't change with the leader.
const holding = async (state: LinkState, current: LinkConfig) => {
  const holder = groupAuthority(current.group)?.holder;

  return holder === current.self || (!holder && current.group.master === current.self)
    ? state.options.holdAuthority?.()
    : undefined;
};

const trusted = ({ ca, holds }: Group['members'][number]) => ({
  ...(ca ? { ca } : {}),
  ...(holds ? { holds } : {}),
});

/** Picks up what changed here since the last look, including this instance's own name and badge. */
export const notice = async (state: LinkState, current: LinkConfig) => {
  await noticeFields(state, current);

  const ca = await state.options.authority?.();
  const holds = await holding(state, current);

  const own = {
    url: current.self,
    ...(await state.options.own()),
    ...(ca ? { ca } : {}),
    ...(holds ? { holds } : {}),
  };

  const entry = current.group.members.find((member) => member.url === current.self);

  if (!entry || Bun.deepEquals({ ...publicMember(entry), ...trusted(entry) }, own)) return;

  current.group = {
    ...current.group,
    members: current.group.members.map((member) =>
      member.url === current.self ? { ...own, keyHash: member.keyHash } : member,
    ),
    at: state.now(),
  };
};

/** Back to standing alone, as when it's removed from the group elsewhere. */
export const unlink = async (state: LinkState) => {
  state.config = undefined;
  await save(state);
  await state.options.setInstances([]);
};

// Whether the value went in here. A storage failure is tried again on the next trade; a value this
// instance turned down as invalid waits for a newer one.
const install = async (state: LinkState, field: Field, entry: { value: unknown; at: number }) => {
  if (state.rejected.get(field) === entry.at) return false;

  try {
    await state.options.fields[field]?.write(entry.value);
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

/** Takes what's newer from the other side and writes it where it lives here. */
export const adopt = async (
  state: LinkState,
  current: LinkConfig,
  remote: { group: Group; shared: Shared },
) => {
  current.group = newerGroup(current.group, remote.group);

  const { merged, changed } = mergeShared(current.shared, remote.shared);
  const previous = current.shared;

  current.shared = merged;

  for (const field of changed) {
    const entry = merged[field];

    if (entry && (await install(state, field, entry))) continue;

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

  await serial(state, async () => {
    if (state.config === current) await adopt(state, current, remote);
  });
};

const tradeRound = async (state: LinkState) => {
  const current = state.config;

  if (!current) return;

  await serial(state, () => notice(state, current));

  const targets =
    current.group.master === current.self
      ? others(current.group, current.self).map((member) => member.url)
      : [current.group.master];

  for (const url of targets) {
    if (state.config !== current) break;

    await tradeWith(state, current, url).catch(() => {
      logger.debug('A linked-instance exchange could not complete.');
    });
  }

  await serial(state, async () => {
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
    const failure = ErrorSchema.safeParse(
      await readBoundedJson(response.body, { limit: 65_536, signal }).catch(() => undefined),
    );

    // Only the other instance refusing the file itself is final: it isn't this caller's, it's
    // another repository's, or it's too large. A sign-in refused while instances relink, or
    // anything else, may clear up, so the caller tries again.
    throw (
      unknownRequest(url, response.status, failure.success ? failure.data.error : undefined) ??
      new WorkflowControlError(
        FINAL_STATUSES.has(response.status) ? 'invalid-request' : 'unavailable',
        failure.success ? failure.data.error : `${new URL(url).host} didn't send it.`,
      )
    );
  }

  await saveReply(response.body, dest, options, signal);

  return true;
};
