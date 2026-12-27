import type {
  ConversationId,
  Cursor,
  EntryId,
  EntryRecord,
  Page,
} from '@earendil-works/pi-durable';
import { LRUCache } from 'lru-cache';

import { localDay } from '~/server/time/local-day';

export type UsageCounts = {
  cost: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export type DayUsage = Map<string, Map<string, UsageCounts>>;

export type EntryScan = (
  minEntryId: EntryId | undefined,
  cursor: Cursor | undefined,
) => Promise<Page<EntryRecord, Cursor>>;

type Kept = { timeZone: string; through?: EntryId; days: DayUsage };

const KEPT_CONVERSATIONS = 4096;

const emptyCounts = (): UsageCounts => ({
  cost: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
});

type Usage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: { total: number };
};

export const addResponse = (days: DayUsage, day: string, key: string, usage: Usage) => {
  const models = days.get(day) ?? new Map<string, UsageCounts>();
  const counts = models.get(key) ?? emptyCounts();

  counts.cost += usage.cost.total;
  counts.input += usage.input;
  counts.output += usage.output;
  counts.cacheRead += usage.cacheRead;
  counts.cacheWrite += usage.cacheWrite;
  models.set(key, counts);
  days.set(day, models);
};

const addEntry = (kept: Kept, entry: EntryRecord) => {
  for (const message of entry.model ?? []) {
    if (message.role !== 'assistant') continue;

    const { usage } = message;
    const tokens = usage.input + usage.output + usage.cacheRead + usage.cacheWrite;

    if (tokens === 0 && usage.cost.total === 0) continue;

    addResponse(
      kept.days,
      localDay(message.timestamp, kept.timeZone),
      `${message.provider}/${message.model}`,
      usage,
    );
  }
};

const copyDays = (days: DayUsage): DayUsage =>
  new Map(
    [...days].map(([day, models]) => [
      day,
      new Map([...models].map(([key, counts]) => [key, { ...counts }])),
    ]),
  );

const fresh = (timeZone: string): Kept => ({ timeZone, days: new Map() });

const countOn = async (scan: EntryScan, id: ConversationId, start: Kept): Promise<Kept> => {
  const kept: Kept = { ...start, days: copyDays(start.days) };
  let cursor: Cursor | undefined;
  let expecting = start.through;

  do {
    const page = await scan(start.through, cursor);

    for (const entry of page.items) {
      if (expecting !== undefined) {
        if (entry.id !== expecting) return countOn(scan, id, fresh(start.timeZone));

        expecting = undefined;
        continue;
      }

      // oxlint-disable-next-line visor/comments -- Pi Durable scans a fork through its parent's history
      // A fork's history holds its parent's entries too, which count only toward the parent.
      if (entry.conversationId === id) addEntry(kept, entry);

      kept.through = entry.id;
    }

    cursor = page.next;
  } while (cursor);

  return expecting === undefined ? kept : countOn(scan, id, fresh(start.timeZone));
};

export const createUsageLedger = () => {
  const kept = new LRUCache<ConversationId, Kept>({ max: KEPT_CONVERSATIONS });

  return async (scan: EntryScan, id: ConversationId, timeZone: string) => {
    const known = kept.get(id);
    const counted = await countOn(scan, id, known?.timeZone === timeZone ? known : fresh(timeZone));

    kept.set(id, counted);

    return counted.days;
  };
};
