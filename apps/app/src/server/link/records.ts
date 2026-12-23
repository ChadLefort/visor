import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import { LINK_RECORDS_PATH, LINK_VERSION, LinkSyncSchema } from '@visor/shared/link/link';
import type { LinkSync } from '@visor/shared/link/link';
import type { HeldReminders } from '@visor/shared/needs-you/needs-you-calendar';
import { parseRequest, RequestError } from '@visor/shared/responses';
import * as z from 'zod';

import { nextStamp, STAMP_SKEW_MS } from './config';
import type { LinkConfig } from './config';
import { canonical } from './group-document';
import { NEWER_PEER } from './peer-call';
import { RECORD_KINDS } from './record-store';
import type { RecordKind, RecordStore, SyncRecord } from './record-store';
import { call, save } from './trade';
import type { LinkState } from './trade';

const logger = getLogger(['visor', 'link', 'records']);

export const RECORD_BATCH = 100;

export const RECORDS_BODY_BYTES = 8 * 1024 * 1024;

const RECORD_BATCH_BYTES = 3 * 1024 * 1024;

// The furthest from 1970 a Date reaches, so every record's time reads as one.
const MAX_AT = 8.64e15;

const REFUSED_LIMIT = 1000;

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

export const isNewerRecord = (record: SyncRecord, current: SyncRecord | undefined) =>
  !current || compareStamps(recordStamp(record), recordStamp(current)) > 0;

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

  for (const [id, stamp] of Object.entries(offered)) {
    if (!seen.has(id) && wanted(id, stamp)) want.push(id);
  }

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

export const linkSync = (config: LinkConfig | undefined): LinkSync => {
  const parsed = LinkSyncSchema.safeParse(config?.shared.sync?.value);

  return parsed.success ? parsed.data : { todos: false, calendar: false };
};

const syncedKinds = (state: LinkState, config: LinkConfig) => {
  const sync = linkSync(config);
  const on: Record<RecordKind, boolean> = { todos: sync.todos, events: sync.calendar };

  return RECORD_KINDS.flatMap((kind) => {
    const store = state.options.records[kind];

    return on[kind] && store ? [{ kind, store }] : [];
  });
};

const RecordSchema = z.object({
  id: z.string().max(100),
  at: z.number().int().min(-MAX_AT).max(MAX_AT),
  value: z.unknown().optional(),
  deleted: z.literal(true).optional(),
});

const ManifestSchema = z.record(z.string().max(100), z.string().max(100));

const IdsSchema = z.array(z.string().max(100)).max(RECORD_BATCH);

const BatchSchema = z.array(RecordSchema).max(RECORD_BATCH);

// `refused` is what the sender refused before, by the version it refused.
export const RecordTradeSchema = z.object({
  offer: ManifestSchema.optional(),
  refused: ManifestSchema.optional(),
  give: BatchSchema.optional(),
});

export type RecordTrade = z.infer<typeof RecordTradeSchema>;

// `refused` is what the receiver refused of what it was given.
export const RecordAnswerSchema = z.object({
  records: BatchSchema,
  want: IdsSchema,
  refused: IdsSchema.optional(),
});

const RecordsRequestSchema = z.object({
  version: z.number(),
  offer: z.partialRecord(z.enum(RECORD_KINDS), ManifestSchema).optional(),
  refused: z.partialRecord(z.enum(RECORD_KINDS), ManifestSchema).optional(),
  give: z.partialRecord(z.enum(RECORD_KINDS), BatchSchema).optional(),
});

type RecordsRequest = z.infer<typeof RecordsRequestSchema>;

export const parseRecordsRequest = (input: unknown) =>
  parseRequest(RecordsRequestSchema, input, 'Send synced records this can read.');

const RecordsReplySchema = z.object({
  version: z.number(),
  kinds: z.partialRecord(z.enum(RECORD_KINDS), RecordAnswerSchema),
});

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

const receiveRecords = async (state: LinkState, refused: Refused, request: RecordsRequest) => {
  const current = state.config;

  if (!current) return undefined;

  if (request.version > LINK_VERSION) throw new RequestError('unavailable', NEWER_PEER);

  const kinds: RecordsReply['kinds'] = {};

  for (const { kind, store } of syncedKinds(state, current)) {
    const given = request.give?.[kind];
    const offered = request.offer?.[kind];

    if (!given && !offered) continue;

    const kept = given?.length
      ? await keep(keeping({ state, current, refused }, kind, store), given)
      : [];

    const answer = offered
      ? answerOffer(await store.read(current.self), offered, {
          mine: refused[kind],
          theirs: request.refused?.[kind],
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
    logger.warning(NEWER_PEER);

    return undefined;
  }

  return reply.data;
};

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

    if (answer.records.length) {
      await keep(keeping({ state, current, refused }, kind, store), answer.records);
    }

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

export const createRecordSync = (state: LinkState, settle: () => Promise<void>) => {
  let running: Promise<void> | undefined;
  const refused: Refused = { todos: new Map(), events: new Map() };
  let away: string | undefined;

  const missed = (reason: string) => {
    if (away === reason) return;

    away = reason;
    logger.warning('The linked-instance sync is waiting: {reason}', { reason });
  };

  const answered = () => {
    if (away === undefined) return;

    away = undefined;
    logger.info('The linked-instance sync is working again.');
  };

  // Run after the settings trade so the group's sync switches are current.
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
      answered();
    } catch (error) {
      missed(error instanceof Error ? error.message : String(error));
    }
  };

  const setSwitches = (choice: Partial<LinkSync>) =>
    state.serial(async () => {
      const current = state.config;

      if (!current) {
        throw new RequestError('invalid-request', 'This instance isn’t linked yet.');
      }

      const value = { ...linkSync(current) };

      if (choice.todos !== undefined) value.todos = choice.todos;

      if (choice.calendar !== undefined) value.calendar = choice.calendar;

      current.shared = {
        ...current.shared,
        sync: { value, at: nextStamp(state.now(), current.shared.sync?.at) },
      };
      await save(state);
    });

  return {
    round,
    setSwitches: async (choice: Partial<LinkSync>) => {
      await setSwitches(choice);
      await round();
    },
    receive: (request: RecordsRequest) => receiveRecords(state, refused, request),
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
        away: following && away !== undefined,
      };
    },
  };
};
