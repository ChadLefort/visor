import { gte, lt } from 'drizzle-orm';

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
        for (const row of rows) tx.insert(keptUsage).values(row).onConflictDoNothing().run();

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
        cost: counts.cost + (known?.cost ?? 0),
        input: counts.input + (known?.input ?? 0),
        output: counts.output + (known?.output ?? 0),
        cacheRead: counts.cacheRead + (known?.cacheRead ?? 0),
        cacheWrite: counts.cacheWrite + (known?.cacheWrite ?? 0),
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
    const { cost, input, output, cacheRead, cacheWrite } = row;

    models.set(`${row.provider}/${row.model}`, { cost, input, output, cacheRead, cacheWrite });
    chat.usage.set(row.day, models);
    chats.set(row.chatKey, chat);
  }

  return [...chats.values()].map(({ usage: _usage, ...chat }) => chat);
};
