import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import {
  activeDismissals,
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

export type GoneDismissal = { at: string; until?: string };

export type DismissalState = { needs?: NeedDismissal[]; gone?: Record<string, GoneDismissal> };

export type DismissalStore = {
  read: () => Promise<DismissalState>;
  update: <T>(change: (state: DismissalState) => T) => Promise<T>;
};

export type DismissalPeers = {
  self: () => string | undefined;
  members: () => string[];
  send: (url: string, trade: DismissalTrade) => Promise<unknown>;
  linked: (headers: Headers) => boolean;
};

const MAX_DISMISSALS = 500;
const GONE_KEEP_MS = 90 * 24 * 60 * 60_000;
const REFUSED_LIMIT = 1000;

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

const dismissalRecords = (state: DismissalState, now: number): SyncRecord[] => [
  ...activeDismissals(state.needs, now).map(liveRecord),
  ...Object.entries(state.gone ?? {})
    .filter(([, gone]) => !forgotten(gone, now))
    .map(([id, gone]) => goneRecord(id, gone)),
];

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

// Advance past the replaced version even when a peer's clock ran ahead so local edits win.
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
  state.needs = activeDismissals(state.needs, now);

  state.gone = Object.fromEntries(
    Object.entries(state.gone ?? {}).filter(([, gone]) => !forgotten(gone, now)),
  );

  const over = state.needs.toSorted((a, b) => b.at.localeCompare(a.at)).slice(MAX_DISMISSALS);
  const evicted = over.flatMap(({ key }) => takeBack(state, key, now));

  mergeDismissals(state, evicted, now);

  return evicted;
};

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

const DismissalTradeSchema = z.object({
  offer: ManifestSchema.optional(),
  refused: ManifestSchema.optional(),
  give: z.array(RecordSchema).max(RECORD_BATCH).optional(),
});

export type DismissalTrade = z.infer<typeof DismissalTradeSchema>;

const DismissalAnswerSchema = z.object({
  records: z.array(RecordSchema).max(RECORD_BATCH),
  want: z.array(z.string().max(100)).max(RECORD_BATCH),
});

const NowFieldsSchema = z.object({ dismissals: z.string().max(64) });

const manifest = (records: SyncRecord[]) =>
  Object.fromEntries(records.map((record) => [record.id, recordStamp(record)]));

type Local = {
  records: () => Promise<SyncRecord[]>;
  keep: (records: SyncRecord[]) => Promise<SyncRecord[]>;
  refused: Map<string, string>;
};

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

export const createDismissalSync = (
  store: DismissalStore,
  peers: DismissalPeers,
  clock: () => number = Date.now,
) => {
  const refused = new Map<string, string>();

  // Stamp pre-link dismissals with this instance's address before sharing them with peers.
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

      for (const record of mergeDismissals(state, given, now)) {
        refused.delete(record.id);
        refused.set(record.id, recordStamp(record));
      }

      for (const id of refused.keys()) {
        if (refused.size <= REFUSED_LIMIT) break;

        refused.delete(id);
      }

      return tidy(state, now);
    });

  const { spread, heard } = createTrading(peers, { records, keep, refused });

  const read = async () =>
    activeDismissals((await store.read()).needs, clock()).toSorted((a, b) =>
      b.at.localeCompare(a.at),
    );

  return {
    read,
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
    nowFields: async () => ({ dismissals: dismissalDigest(await records()) }),
    heard,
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
