import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import {
  type NeedDismissal,
  type NeedDismissalInput,
  NeedDismissalInputSchema,
  type NeedDismissalsRequest,
} from '@visor/shared/needs-you-dismissals';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';

import type { SyncRecord } from '@/server/link/record-store';
import { answerOffer, isNewerRecord, RECORD_BATCH, recordStamp } from '@/server/link/records';

const logger = getLogger(['visor', 'notices', 'dismissals']);

/** A dismissal restored or found to hide nothing, so an older copy elsewhere can't bring it back. */
export type GoneDismissal = { at: string; until?: string };

/** Needs you dismissals as an instance keeps them: those in force, and those taken back, by id. */
export type DismissalState = { needs?: NeedDismissal[]; gone?: Record<string, GoneDismissal> };

/** Where this instance keeps its dismissals. `update` changes them in one write. */
export type DismissalStore = {
  read: () => Promise<DismissalState>;
  update: <T>(change: (state: DismissalState) => T) => Promise<T>;
};

/** The other linked instances, as dismissals reach them. */
export type DismissalPeers = {
  /** This instance's address while it's linked. */
  self: () => string | undefined;
  /** The other linked instances' addresses, none while this one isn't linked. */
  members: () => string[];
  /** Sends another linked instance a trade and gives its answer. */
  send: (url: string, trade: DismissalTrade) => Promise<unknown>;
  /** Whether a call comes from a linked instance, by its link key. */
  linked: (headers: Headers) => boolean;
};

// Clients prune what's gone as they write; this bounds what they can't tell is gone, like a muted
// event series. Past it the oldest are taken back, as Restore would, so every instance agrees.
const MAX_DISMISSALS = 500;

// How long a dismissal taken back is remembered. An instance away for longer could bring an older
// copy back.
const GONE_KEEP_MS = 90 * 24 * 60 * 60_000;

// The same on every instance, and short whatever the key.
const dismissalId = (key: string) => createHash('sha256').update(key).digest('hex').slice(0, 32);

const lapsed = (until: string | undefined, now: number) =>
  until !== undefined && Date.parse(until) <= now;

const forgotten = (gone: GoneDismissal, now: number) =>
  lapsed(gone.until, now) || now - Date.parse(gone.at) >= GONE_KEEP_MS;

const liveRecord = ({ at, ...value }: NeedDismissal): SyncRecord => ({
  id: dismissalId(value.key),
  at: Date.parse(at),
  value,
});

const goneRecord = (id: string, { at, until }: GoneDismissal): SyncRecord => ({
  id,
  at: Date.parse(at),
  deleted: true,
  ...(until ? { value: { until } } : {}),
});

/**
 * What an instance trades: each dismissal in force and each taken back, without those that lapsed
 * or were taken back too long ago, which every instance drops alike.
 */
const dismissalRecords = (state: DismissalState, now: number): SyncRecord[] => [
  ...(state.needs ?? []).filter(({ until }) => !lapsed(until, now)).map(liveRecord),
  ...Object.entries(state.gone ?? {})
    .filter(([, gone]) => !forgotten(gone, now))
    .map(([id, gone]) => goneRecord(id, gone)),
];

/** What an instance holds, in one short string, so two can tell whether they differ. */
const dismissalDigest = (records: SyncRecord[]) =>
  createHash('sha256')
    .update(
      records
        .map((record) => `${record.id} ${recordStamp(record)}`)
        .toSorted()
        .join('\n'),
    )
    .digest('hex')
    .slice(0, 32);

const current = (state: DismissalState, id: string) => {
  const live = state.needs?.find(({ key }) => dismissalId(key) === id);

  if (live) return liveRecord(live);

  const gone = state.gone?.[id];

  return gone ? goneRecord(id, gone) : undefined;
};

const GoneValueSchema = z.object({ until: z.string().optional() });

const readable = (
  record: SyncRecord,
): { live?: NeedDismissalInput; until?: string } | undefined => {
  if (record.deleted) return GoneValueSchema.safeParse(record.value ?? {}).data;

  const live = NeedDismissalInputSchema.safeParse(record.value).data;

  return live && dismissalId(live.key) === record.id ? { live, until: live.until } : undefined;
};

/**
 * Keeps each record that's newer than this instance's copy, and gives those it can't read. A lapsed one, or one taken back too long ago, is never kept, as no instance trades it.
 */
const mergeDismissals = (state: DismissalState, records: SyncRecord[], now: number) => {
  const refused: SyncRecord[] = [];

  for (const record of records) {
    const value = readable(record);

    if (!value) {
      refused.push(record);
      continue;
    }

    const at = new Date(record.at).toISOString();

    if (lapsed(value.until, now) || (!value.live && forgotten({ at }, now))) continue;

    if (!isNewerRecord(record, current(state, record.id))) continue;

    state.needs = (state.needs ?? []).filter(({ key }) => dismissalId(key) !== record.id);
    state.gone ??= {};

    if (value.live) {
      delete state.gone[record.id];
      state.needs.push({ ...value.live, at });
    } else state.gone[record.id] = { at, ...(value.until ? { until: value.until } : {}) };
  }

  return refused;
};

// After the version it replaces, even when that one's clock ran ahead, so the change wins.
const changedAt = (state: DismissalState, id: string, now: number) =>
  Math.max(now, (current(state, id)?.at ?? -Infinity) + 1);

const takeBack = (state: DismissalState, key: string, now: number): SyncRecord[] => {
  const live = state.needs?.find((dismissal) => dismissal.key === key);

  if (!live) return [];

  const id = dismissalId(key);

  return [
    {
      id,
      at: changedAt(state, id, now),
      deleted: true,
      ...(live.until ? { value: { until: live.until } } : {}),
    },
  ];
};

const tidy = (state: DismissalState, now: number) => {
  state.needs = (state.needs ?? []).filter(({ until }) => !lapsed(until, now));

  state.gone = Object.fromEntries(
    Object.entries(state.gone ?? {}).filter(([, gone]) => !forgotten(gone, now)),
  );

  const over = state.needs.toSorted((a, b) => b.at.localeCompare(a.at)).slice(MAX_DISMISSALS);
  const evicted = over.flatMap(({ key }) => takeBack(state, key, now));

  mergeDismissals(state, evicted, now);

  return evicted;
};

/**
 * The records a change makes: each added dismissal, made after any copy of it, and each restored or
 * pruned one taken back. `self` names the instance whose row an added dismissal hid when the
 * client didn't, so only it judges whether that row's item is gone.
 */
const changeRecords = (
  state: DismissalState,
  { add = [], remove = [] }: NeedDismissalsRequest,
  now: number,
  self: string | undefined,
): SyncRecord[] => [
  ...add.map((dismissal) => {
    const id = dismissalId(dismissal.key);
    const instance = dismissal.instance ?? self;

    return {
      id,
      at: changedAt(state, id, now),
      value: { ...dismissal, ...(instance ? { instance } : {}) },
    };
  }),
  ...remove.flatMap((key) => takeBack(state, key, now)),
];

const RecordSchema = z.object({
  id: z.string().max(100),
  at: z.number().int().min(-8.64e15).max(8.64e15),
  value: z.unknown().optional(),
  deleted: z.literal(true).optional(),
});

const ManifestSchema = z.record(z.string().max(100), z.string().max(100));

/**
 * What one instance sends another: what it has, by each record's version, the versions it couldn't
 * read before, and the records it gives, whether asked for or just made.
 */
const DismissalTradeSchema = z.object({
  offer: ManifestSchema.optional(),
  refused: ManifestSchema.optional(),
  give: z.array(RecordSchema).max(RECORD_BATCH).optional(),
});

export type DismissalTrade = z.infer<typeof DismissalTradeSchema>;

/** The answer: what the asking one lacks or holds older, and what it should give. */
const DismissalAnswerSchema = z.object({
  records: z.array(RecordSchema).max(RECORD_BATCH),
  want: z.array(z.string().max(100)).max(RECORD_BATCH),
});

const NowFieldsSchema = z.object({ dismissals: z.string().max(64) });

const manifest = (records: SyncRecord[]) =>
  Object.fromEntries(records.map((record) => [record.id, recordStamp(record)]));

/** What trading reads and writes here. */
type Local = {
  records: () => Promise<SyncRecord[]>;
  /** Keeps what another instance sent, and gives the records keeping it made. */
  keep: (records: SyncRecord[]) => Promise<SyncRecord[]>;
  /** Versions this instance couldn't read, so it doesn't ask for them again. */
  refused: Map<string, string>;
};

/** Sends changes to the other linked instances, and trades with one when they differ. */
const createTrading = (peers: DismissalPeers, local: Local) => {
  const trading = new Set<string>();

  const spread = (made: SyncRecord[]) => {
    if (!made.length) return;

    for (const url of peers.members())
      void peers.send(url, { give: made }).catch((error: unknown) => {
        logger.info(
          'A linked instance missed a Needs you dismissal until they next trade: {error}',
          {
            error,
          },
        );
      });
  };

  const trade = async (url: string) => {
    const mine = await local.records();

    const answer = DismissalAnswerSchema.parse(
      await peers.send(url, { offer: manifest(mine), refused: Object.fromEntries(local.refused) }),
    );

    spread(await local.keep(answer.records));

    const wanted = new Set(answer.want);
    const give = (await local.records()).filter((record) => wanted.has(record.id));

    if (give.length) await peers.send(url, { give: give.slice(0, RECORD_BATCH) });
  };

  return {
    spread,
    /** Trades with another linked instance when its answer to what it has on now shows they differ. */
    heard: async (url: string, answer: unknown) => {
      const digest = NowFieldsSchema.safeParse(answer).data?.dismissals;

      if (!digest || trading.has(url) || digest === dismissalDigest(await local.records())) return;

      trading.add(url);

      await trade(url)
        .catch((error: unknown) => {
          logger.info('Needs you dismissals could not be traded with a linked instance: {error}', {
            error,
          });
        })
        .finally(() => trading.delete(url));
    },
  };
};

/**
 * This instance's dismissals and how they reach the other linked instances. A change goes to each
 * at once; one that's away catches up the next time either asks what the other has on now and
 * their digests differ.
 */
export const createDismissalSync = (
  store: DismissalStore,
  peers: DismissalPeers,
  clock: () => number = Date.now,
) => {
  const refused = new Map<string, string>();

  // Dismissals made before this instance was linked name no instance, so they take its address
  // before another instance sees them.
  const claim = async () => {
    const self = peers.self();

    if (!self || !(await store.read()).needs?.some(({ instance }) => !instance)) return;

    await store.update((state) => {
      for (const dismissal of state.needs ?? []) dismissal.instance ??= self;
    });
  };

  const records = async () => {
    await claim();

    return dismissalRecords(await store.read(), clock());
  };

  const keep = (given: SyncRecord[]) =>
    store.update((state) => {
      const now = clock();

      for (const record of mergeDismissals(state, given, now))
        refused.set(record.id, recordStamp(record));

      return tidy(state, now);
    });

  const { spread, heard } = createTrading(peers, { records, keep, refused });

  const read = async () =>
    ((await store.read()).needs ?? [])
      .filter(({ until }) => !lapsed(until, clock()))
      .toSorted((a, b) => b.at.localeCompare(a.at));

  return {
    /** The dismissals in force here, newest first. */
    read,
    /** Adds and removes dismissals here and on every linked instance, and gives those in force here. */
    change: async (request: NeedDismissalsRequest) => {
      spread(
        await store.update((state) => {
          const now = clock();
          const changed = changeRecords(state, request, now, peers.self());

          mergeDismissals(state, changed, now);

          return [...changed, ...tidy(state, now)];
        }),
      );

      return read();
    },
    /** What this instance's answer to what it has on now carries, for `heard` on another. */
    nowFields: async () => ({ dismissals: dismissalDigest(await records()) }),
    heard,
    /** Another linked instance's trade, answered; undefined for an unknown caller. */
    receive: async (headers: Headers, input: unknown) => {
      if (!peers.linked(headers)) return undefined;

      const request = DismissalTradeSchema.safeParse(input);

      if (!request.success)
        throw new WorkflowControlError(
          'invalid-request',
          'Send Needs you dismissals this can read.',
        );

      if (request.data.give?.length) spread(await keep(request.data.give));

      return request.data.offer
        ? answerOffer(await records(), request.data.offer, {
            mine: refused,
            theirs: request.data.refused,
          })
        : { records: [], want: [] };
    },
  };
};

export type DismissalSync = ReturnType<typeof createDismissalSync>;
