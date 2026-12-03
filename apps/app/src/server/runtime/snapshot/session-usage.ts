import { UsageDoc } from '@earendil-works/pi-durable';
import type { ConversationId, EntryId, Tx, UsageState } from '@earendil-works/pi-durable';
import type { CacheMisses, SessionModelUsage, SessionUsage } from '@visor/shared/types';
import { LRUCache } from 'lru-cache';

import { readSubagentUsage, subagentConversations } from '~/server/workflow/subagents/documents';

type Counters = UsageState['models'][string];

const costLabel = (cost: number) => {
  if (cost > 0 && cost < 0.01) return '<$0.01';

  return `$${cost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const cacheHitPercent = (input: number, cacheRead: number, cacheWrite: number) => {
  const prompt = input + cacheRead + cacheWrite;

  return prompt > 0 ? Math.round((cacheRead / prompt) * 100) : undefined;
};

const sum = (items: Counters[], read: (item: Counters) => number) =>
  items.reduce((total, item) => total + read(item), 0);

const modelUsage = (states: UsageState[]) => {
  const models = new Map<string, Omit<SessionModelUsage, 'costLabel'>>();

  for (const [key, usage] of states.flatMap((state) => Object.entries(state.models))) {
    const [provider = '', ...rest] = key.split('/');

    const known = models.get(key) ?? {
      provider,
      modelId: rest.join('/'),
      tokens: 0,
      cost: 0,
    };

    known.tokens += usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
    known.cost += usage.cost.total;
    models.set(key, known);
  }

  return [...models.values()]
    .sort((a, b) => b.cost - a.cost)
    .map((model): SessionModelUsage => ({ ...model, costLabel: costLabel(model.cost) }));
};

export const sessionUsage = (states: UsageState[]): SessionUsage => {
  const totals = states.flatMap((state) => [
    ...Object.values(state.models),
    ...Object.values(state.tools),
  ]);

  const input = sum(totals, (item) => item.input);
  const cacheRead = sum(totals, (item) => item.cacheRead);
  const cacheWrite = sum(totals, (item) => item.cacheWrite);
  const reasoning = sum(totals, (item) => item.reasoning ?? 0);
  const cost = sum(totals, (item) => item.cost.total);
  const hits = cacheHitPercent(input, cacheRead, cacheWrite);

  return {
    input,
    output: sum(totals, (item) => item.output),
    cacheRead,
    cacheWrite,
    ...(reasoning > 0 ? { reasoning } : {}),
    cost,
    costLabel: costLabel(cost),
    ...(hits === undefined ? {} : { cacheHitPercent: hits }),
    models: modelUsage(states),
  };
};

export const readSessionUsage = async (tx: Tx, id: ConversationId) =>
  sessionUsage([await tx.doc(UsageDoc, id), ...(await readSubagentUsage(tx, id))]);

// Providers don't cache shorter prompts, so a response after one misses nothing.
const CACHEABLE_TOKENS = 1024;

type ResponseUsage = Pick<Counters, 'input' | 'cacheRead' | 'cacheWrite' | 'cost'>;

type Tally = { count: number; cost: number; previous: number };

const missed = ({ count, cost }: Pick<Tally, 'count' | 'cost'>): CacheMisses => ({
  count,
  cost,
  costLabel: costLabel(cost),
});

const countResponse = (tally: Tally, usage: ResponseUsage) => {
  const prompt = usage.input + usage.cacheRead + usage.cacheWrite;

  if (prompt === 0) return;

  if (tally.previous >= CACHEABLE_TOKENS && usage.cacheRead < tally.previous / 2) {
    tally.count += 1;
    tally.cost += usage.cost.total;
  }

  tally.previous = prompt;
};

export const countCacheMisses = (responses: ResponseUsage[]): CacheMisses => {
  const tally: Tally = { count: 0, cost: 0, previous: 0 };

  for (const usage of responses) countResponse(tally, usage);

  return missed(tally);
};

type Kept = Tally & { through?: EntryId };

const UNCOUNTED: Kept = { count: 0, cost: 0, previous: 0 };

const KEPT_TALLIES = 256;

const SCAN_PAGE = 500;

/**
 * Counts `start` on through the entries after its own, the whole history when it has none. Entries
 * never change and a conversation's new ones come after its newest, so that matches counting from
 * the start. A history that no longer begins the scan with `start`'s entry is counted afresh.
 */
const countOn = async (tx: Tx, conversationId: ConversationId, start: Kept): Promise<Kept> => {
  const tally = { ...start };
  let cursor: Parameters<Tx['scanEntries']>[2];
  let expecting = start.through;

  do {
    const page = await tx.scanEntries(
      { conversationId, order: 'ascending', minEntryId: start.through },
      SCAN_PAGE,
      cursor,
    );

    for (const entry of page.items) {
      if (expecting !== undefined) {
        if (entry.id !== expecting) return countOn(tx, conversationId, UNCOUNTED);

        expecting = undefined;
        continue;
      }

      for (const message of entry.model ?? []) {
        if (message.role === 'assistant') countResponse(tally, message.usage);
      }

      tally.through = entry.id;
    }

    cursor = page.next;
  } while (cursor);

  return expecting === undefined ? tally : countOn(tx, conversationId, UNCOUNTED);
};

export const createCacheMissCounter = () => {
  const kept = new LRUCache<ConversationId, Kept>({ max: KEPT_TALLIES });

  return async (tx: Tx, id: ConversationId): Promise<CacheMisses> => {
    const total = { count: 0, cost: 0 };

    for (const conversationId of [id, ...(await subagentConversations(tx, id))]) {
      const tally = await countOn(tx, conversationId, kept.get(conversationId) ?? UNCOUNTED);

      kept.set(conversationId, tally);
      total.count += tally.count;
      total.cost += tally.cost;
    }

    return missed(total);
  };
};
