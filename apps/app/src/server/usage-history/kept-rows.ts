import { eq, gte, lt, sql } from 'drizzle-orm';

import type { OwnedStore } from '~/server/database/owned-store';
import { keptUsage } from '~/server/database/schema';

import type { ChatSpend } from './history';
import type { DayUsage, UsageCounts } from './ledger';

export type KeptUsageRow = typeof keptUsage.$inferSelect;

export type KeptUsageRows = {
  keep: (rows: readonly KeptUsageRow[], oldest: string) => Promise<void>;
  since: (day: string) => Promise<KeptUsageRow[]>;
};

export const createKeptUsageRows = ({
  db,
  access,
}: Pick<OwnedStore, 'db' | 'access'>): KeptUsageRows => ({
  keep: (rows, oldest) =>
    access.run(() =>
      db.transaction((tx) => {
        for (const row of rows) {
          tx.insert(keptUsage)
            .values(row)
            .onConflictDoUpdate({
              target: [keptUsage.chatKey, keptUsage.day, keptUsage.provider, keptUsage.model],
              set: {
                cost: sql`${keptUsage.cost} + ${row.cost}`,
                input: sql`${keptUsage.input} + ${row.input}`,
                output: sql`${keptUsage.output} + ${row.output}`,
                cacheRead: sql`${keptUsage.cacheRead} + ${row.cacheRead}`,
                cacheWrite: sql`${keptUsage.cacheWrite} + ${row.cacheWrite}`,
              },
            })
            .run();

          tx.update(keptUsage)
            .set({ title: row.title })
            .where(eq(keptUsage.chatKey, row.chatKey))
            .run();
        }

        tx.delete(keptUsage).where(lt(keptUsage.day, oldest)).run();
      }),
    ),
  since: (day) =>
    access.run(() => db.select().from(keptUsage).where(gte(keptUsage.day, day)).all()),
});

export const createMemoryKeptUsageRows = (): KeptUsageRows => {
  let kept: KeptUsageRow[] = [];

  return {
    keep: async (rows, oldest) => {
      kept = [...kept, ...rows].filter((row) => row.day >= oldest);
    },
    since: async (day) => kept.filter((row) => row.day >= day),
  };
};

const sumOf = (counts: UsageCounts, known?: UsageCounts): UsageCounts => ({
  cost: counts.cost + (known?.cost ?? 0),
  input: counts.input + (known?.input ?? 0),
  output: counts.output + (known?.output ?? 0),
  cacheRead: counts.cacheRead + (known?.cacheRead ?? 0),
  cacheWrite: counts.cacheWrite + (known?.cacheWrite ?? 0),
});

export const keptRowsOf = (chat: ChatSpend): KeptUsageRow[] => {
  const rows = new Map<string, KeptUsageRow>();

  for (const [day, models] of chat.days.flatMap((usage) => [...usage])) {
    for (const [key, counts] of models) {
      const [provider = '', ...rest] = key.split('/');
      const known = rows.get(`${day}/${key}`);

      rows.set(`${day}/${key}`, {
        chatKey: chat.key,
        day,
        provider,
        model: rest.join('/'),
        title: chat.title,
        project: chat.project ?? null,
        ...sumOf(counts, known),
      });
    }
  }

  return [...rows.values()];
};

export const keptChatsOf = (rows: readonly KeptUsageRow[]): ChatSpend[] => {
  const chats = new Map<string, ChatSpend & { usage: DayUsage }>();

  for (const row of rows) {
    const usage: DayUsage = new Map();

    const chat = chats.get(row.chatKey) ?? {
      key: row.chatKey,
      title: row.title,
      ...(row.project ? { project: row.project } : {}),
      days: [usage],
      usage,
    };

    const models = chat.usage.get(row.day) ?? new Map<string, UsageCounts>();
    const key = `${row.provider}/${row.model}`;

    models.set(key, sumOf(row, models.get(key)));
    chat.usage.set(row.day, models);
    chats.set(row.chatKey, chat);
  }

  return [...chats.values()].map(({ usage: _usage, ...chat }) => chat);
};
