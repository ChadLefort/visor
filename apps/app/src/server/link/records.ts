import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import { LINK_RECORDS_PATH, LINK_VERSION, type LinkSync, LinkSyncSchema } from '@visor/shared/link';
import type { HeldReminders } from '@visor/shared/needs-you-calendar';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import { type LinkConfig, STAMP_SKEW_MS } from './config';
import { RECORD_KINDS, type RecordKind, type RecordStore, type SyncRecord } from './record-store';
import { call, type LinkState, save } from './trade';

const logger = getLogger(['visor', 'link', 'records']);

/** At most this many records travel each way per kind and round; the rest follow next round. */
export const RECORD_BATCH = 100;

/** A round's largest message: a batch of each kind, with room for the offer around them. */
export const RECORDS_BODY_BYTES = 8 * 1024 * 1024;

/** Each kind's records in one message stop at this size, so both kinds fit in one. */
export const RECORD_BATCH_BYTES = 3 * 1024 * 1024;

// The furthest from 1970 a Date reaches, so every record's time reads as one.
const MAX_AT = 8.64e15;

// How many refused versions each kind remembers, oldest forgotten first.
const REFUSED_LIMIT = 1000;

/** Records each side refused, by id, with the version refused, so that version isn't traded again. */
type Refused = Record<RecordKind, Map<string, string>>;

// Up to a batch's count and size, and always the first, so even the largest gets through.
const batch = (records: SyncRecord[]) => {
  const out: SyncRecord[] = [];
  let bytes = 0;

  for (const record of records) {
    const size = Buffer.byteLength(JSON.stringify(record));

    if (out.length >= RECORD_BATCH || (out.length && bytes + size > RECORD_BATCH_BYTES)) break;

    out.push(record);
    bytes += size;
  }

  return out;
};

// Sorted keys, so the same record reads the same on every instance whatever order it was built in.
const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;

  if (value && typeof value === 'object')
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
      .join(',')}}`;

  return JSON.stringify(value) ?? 'null';
};

/** A record's version: when it was last edited, then what it holds, so equal times still agree. */
export const recordStamp = (record: SyncRecord) =>
  `${record.at}:${createHash('sha256')
    .update(record.deleted ? 'deleted' : canonical(record.value))
    .digest('hex')
    .slice(0, 16)}`;

const stampParts = (stamp: string) => {
  const split = stamp.indexOf(':');

  return { at: Number(stamp.slice(0, split)), hash: stamp.slice(split + 1) };
};

const compareStamps = (a: string, b: string) => {
  const left = stampParts(a);
  const right = stampParts(b);

  if (left.at !== right.at) return left.at - right.at;

  return left.hash < right.hash ? -1 : left.hash > right.hash ? 1 : 0;
};

/** Whether a record should replace this instance's copy: the newest edit wins, tombstones too. */
export const isNewerRecord = (record: SyncRecord, current: SyncRecord | undefined) =>
  !current || compareStamps(recordStamp(record), recordStamp(current)) > 0;

/**
 * What each side sends the other: its newer records, and the ids it wants the other's copy of.
 * Neither trades a version again once the side receiving it refused it: `refused` is what this
 * side refused, and `theirs` what the other did.
 */
export const answerOffer = (
  mine: SyncRecord[],
  offered: Record<string, string>,
  refused: { mine?: Map<string, string>; theirs?: Record<string, string> } = {},
) => {
  const records: SyncRecord[] = [];
  const want: string[] = [];
  const seen = new Set<string>();
  const wanted = (id: string, stamp: string) => refused.mine?.get(id) !== stamp;

  for (const record of mine) {
    seen.add(record.id);

    const stamp = recordStamp(record);
    const theirs = offered[record.id];
    const order = theirs === undefined ? 1 : compareStamps(stamp, theirs);

    if (order > 0 && refused.theirs?.[record.id] !== stamp) records.push(record);
    else if (order < 0 && theirs !== undefined && wanted(record.id, theirs)) want.push(record.id);
  }

  for (const [id, stamp] of Object.entries(offered))
    if (!seen.has(id) && wanted(id, stamp)) want.push(id);

  return { records: batch(records), want: want.slice(0, RECORD_BATCH) };
};

/**
 * Another instance's records, each stamped no later than a little past this instance's clock, so
 * one stamped far ahead can't hold its place against every later edit.
 */
export const clampStamps = (records: SyncRecord[], now: number) =>
  records.map((record) =>
    record.at > now + STAMP_SKEW_MS ? { ...record, at: now + STAMP_SKEW_MS } : record,
  );

/** Remembers the versions just refused, newest last, forgetting the oldest past the limit. */
export const rememberRefused = (memory: Map<string, string>, refused: SyncRecord[]) => {
  for (const record of refused) {
    memory.delete(record.id);
    memory.set(record.id, recordStamp(record));
  }

  for (const id of memory.keys()) {
    if (memory.size <= REFUSED_LIMIT) break;

    memory.delete(id);
  }
};

type Keeping = { store: RecordStore; memory: Map<string, string>; self: string; now: number };

const keep = async ({ store, memory, self, now }: Keeping, given: SyncRecord[]) => {
  const records = clampStamps(given, now);
  const refused = new Set(await store.write(records, self));

  rememberRefused(
    memory,
    records.filter((record) => refused.has(record.id)),
  );

  return [...refused];
};

/** The group's sync switches, each off until someone turns it on. */
export const linkSync = (config: LinkConfig | undefined): LinkSync => {
  const parsed = LinkSyncSchema.safeParse(config?.shared.sync?.value);

  return parsed.success ? parsed.data : { todos: false, calendar: false };
};

const syncedKinds = (state: LinkState, config: LinkConfig) => {
  const sync = linkSync(config);
  const on: Record<RecordKind, boolean> = { todos: sync.todos, events: sync.calendar };

  return RECORD_KINDS.flatMap((kind) => {
    const store = state.options.records?.[kind];

    return on[kind] && store ? [{ kind, store }] : [];
  });
};

export const RecordSchema = z.object({
  id: z.string().max(100),
  at: z.number().int().min(-MAX_AT).max(MAX_AT),
  value: z.unknown().optional(),
  deleted: z.literal(true).optional(),
});

/** Each record's version by its id, which is all a side needs to say what it has. */
export const ManifestSchema = z.record(z.string().max(100), z.string().max(100));

const IdsSchema = z.array(z.string().max(100)).max(RECORD_BATCH);

// `refused` is what the sender refused before, by the version it refused.
const RecordsRequestSchema = z.object({
  version: z.number(),
  offer: z.partialRecord(z.enum(RECORD_KINDS), ManifestSchema).optional(),
  refused: z.partialRecord(z.enum(RECORD_KINDS), ManifestSchema).optional(),
  give: z.partialRecord(z.enum(RECORD_KINDS), z.array(RecordSchema).max(RECORD_BATCH)).optional(),
});

// `refused` is what the receiver refused of what it was given.
const RecordsReplySchema = z.object({
  version: z.number(),
  kinds: z.partialRecord(
    z.enum(RECORD_KINDS),
    z.object({
      records: z.array(RecordSchema).max(RECORD_BATCH),
      want: IdsSchema,
      refused: IdsSchema.optional(),
    }),
  ),
});

const NEWER = 'A linked instance is newer. Update this one.';

type Kept = { state: LinkState; current: LinkConfig; refused: Refused };

const keeping = ({ state, current, refused }: Kept, kind: RecordKind, store: RecordStore) => ({
  store,
  memory: refused[kind],
  self: current.self,
  now: state.now(),
});

type RecordsReply = z.infer<typeof RecordsReplySchema>;

export const manifest = (records: SyncRecord[]) =>
  Object.fromEntries(records.map((record) => [record.id, recordStamp(record)]));

/**
 * Another linked instance offers what it has and gives what was asked for. This one keeps what's
 * newer and answers with what the other is missing. Only kinds both have switched on are traded.
 */
const receiveRecords = async (state: LinkState, refused: Refused, input: unknown) => {
  const current = state.config;

  if (!current) return undefined;

  const request = RecordsRequestSchema.safeParse(input);

  if (!request.success)
    throw new WorkflowControlError('invalid-request', 'Send synced records this can read.');

  if (request.data.version > LINK_VERSION) throw new WorkflowControlError('unavailable', NEWER);

  const kinds: RecordsReply['kinds'] = {};

  for (const { kind, store } of syncedKinds(state, current)) {
    const given = request.data.give?.[kind];
    const offered = request.data.offer?.[kind];

    if (!given && !offered) continue;

    const kept = given?.length
      ? await keep(keeping({ state, current, refused }, kind, store), given)
      : [];

    const answer = offered
      ? answerOffer(await store.read(current.self), offered, {
          mine: refused[kind],
          theirs: request.data.refused?.[kind],
        })
      : { records: [], want: [] };

    kinds[kind] = { ...answer, refused: kept };
  }

  return { version: LINK_VERSION, kinds };
};

const ask = async (state: LinkState, leader: string, body: object) => {
  const reply = RecordsReplySchema.safeParse(
    await call(
      state,
      leader,
      LINK_RECORDS_PATH,
      { version: LINK_VERSION, ...body },
      { limit: RECORDS_BODY_BYTES },
    ),
  );

  if (!reply.success) {
    logger.warning('The link leader sent synced records this instance can’t read.');

    return undefined;
  }

  if (reply.data.version > LINK_VERSION) {
    logger.warning(NEWER);

    return undefined;
  }

  return reply.data;
};

/**
 * One round with the leader: offer every record's version, keep what it sends back as newer, then
 * give it the ones it asked for. A member that leads waits for the others to come to it.
 */
const syncRecords = async (state: LinkState, refused: Refused, current: LinkConfig) => {
  const leader = current.group.master;

  if (leader === current.self) return;

  const kinds = syncedKinds(state, current);

  if (!kinds.length) return;

  const mine = await Promise.all(
    kinds.map(async ({ kind, store }) => ({
      kind,
      store,
      records: await store.read(current.self),
    })),
  );

  const offer = Object.fromEntries(mine.map(({ kind, records }) => [kind, manifest(records)]));

  const skip = Object.fromEntries(
    mine.map(({ kind }) => [kind, Object.fromEntries(refused[kind])]),
  );

  const reply = await ask(state, leader, { offer, refused: skip });

  if (!reply) return;

  const give: Partial<Record<RecordKind, SyncRecord[]>> = {};

  for (const { kind, store, records } of mine) {
    const answer = reply.kinds[kind];

    if (!answer) continue;

    if (answer.records.length)
      await keep(keeping({ state, current, refused }, kind, store), answer.records);

    const wanted = new Set(answer.want);
    const asked = batch(records.filter((record) => wanted.has(record.id)));

    if (asked.length) give[kind] = asked;
  }

  if (!Object.keys(give).length) return;

  // The leader remembers what it refused and stops asking for it.
  const given = await ask(state, leader, { give });
  const count = Object.values(given?.kinds ?? {}).flatMap((kind) => kind.refused ?? []).length;

  if (count) logger.debug('The link leader refused {count} synced records.', { count });
};

/**
 * The group's todo and calendar sync on this instance: its switches, its rounds with the leader and
 * the reminders it leaves to the leader.
 */
export const createRecordSync = (state: LinkState, settle: () => Promise<void>) => {
  let running: Promise<void> | undefined;
  const refused: Refused = { todos: new Map(), events: new Map() };
  // Whether the last round failed to reach the leader.
  let away = false;

  // Each round follows the settings trade, which brings the group's switches. One still going
  // answers for the next, and one that fails waits for the next.
  const round = async () => {
    try {
      await settle();

      const current = state.config;

      running ??= (current ? syncRecords(state, refused, current) : Promise.resolve()).finally(
        () => {
          running = undefined;
        },
      );

      await running;
      away = false;
    } catch {
      away = true;
      logger.warning('The linked-instance sync could not complete.');
    }
  };

  // The switches change like any shared setting, newest winning; one left out stays as it is.
  const setSwitches = (choice: Partial<LinkSync>) =>
    state.serial(async () => {
      const current = state.config;

      if (!current)
        throw new WorkflowControlError('invalid-request', 'This instance isn’t linked yet.');

      const value = { ...linkSync(current) };

      if (choice.todos !== undefined) value.todos = choice.todos;

      if (choice.calendar !== undefined) value.calendar = choice.calendar;

      const at = Math.max(state.now(), (current.shared.sync?.at ?? 0) + 1);

      current.shared = { ...current.shared, sync: { value, at } };
      await save(state);
    });

  return {
    /** A settings trade and a round of synced records, which never fails. */
    round,
    /** Turns sync on or off and trades straight away. */
    setSwitches: async (choice: Partial<LinkSync>) => {
      await setSwitches(choice);
      await round();
    },
    /** Synced todos and events another linked instance offers or gives. */
    receive: (input: unknown) => receiveRecords(state, refused, input),
    /**
     * Which synced reminders this instance holds back, since only the leader fires them, and
     * whether the leader is away, so they wait here until another instance is made lead.
     */
    held: (): HeldReminders => {
      const { config } = state;
      const sync = linkSync(config);
      const following = Boolean(config && config.group.master !== config.self);

      return {
        todos: following && sync.todos,
        events: following && sync.calendar,
        away: following && away,
      };
    },
  };
};
