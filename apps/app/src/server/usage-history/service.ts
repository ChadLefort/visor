import { basename } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import type { ConversationId } from '@earendil-works/pi-durable';
import { usageAccountLabel } from '@visor/shared/models/provider-usage';
import { USAGE_RANGE_DAYS } from '@visor/shared/models/usage-history';
import type { UsageRange } from '@visor/shared/models/usage-history';
import { contains } from '@visor/shared/profile/paths.node';
import type { Project } from '@visor/shared/projects/projects';
import { localTimeZone } from '@visor/shared/time/time-zone';

import type { FeatureContext } from '~/server/runtime/feature-context';
import { localDay } from '~/server/time/local-day';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { agentConversations, AgentsDoc } from '~/server/workflow/subagents/documents';

import { providerHistory, usageOverview } from './history';
import type { ChatSpend, UsageNames } from './history';
import { keptChatsOf, keptRowsOf } from './kept-rows';
import type { KeptUsageRows } from './kept-rows';
import { createUsageLedger } from './ledger';
import type { DayUsage } from './ledger';

type NamedModel = { provider: string; id: string; name: string };

export type UsageHistoryDependencies = FeatureContext & {
  kept: KeptUsageRows;
  projects: () => Promise<readonly Pick<Project, 'path' | 'name'>[]>;
  models: () => Promise<readonly NamedModel[]>;
  now?: () => number;
};

const DAY_MS = 86_400_000;

const LONGEST_RANGE = Math.max(...Object.values(USAGE_RANGE_DAYS));

const SCAN_PAGE = 500;

const projectOf = (projects: readonly Pick<Project, 'path' | 'name'>[], item: StoredItem) => {
  const places = [item.sourceRepo, item.repository, item.workspace].filter(
    (place): place is string => Boolean(place),
  );

  const project = projects.find(({ path }) =>
    places.some((place) => place === path || contains(path, place)),
  );

  return project?.name ?? (places[0] ? basename(places[0]) : undefined);
};

const namesOf = (models: readonly NamedModel[]): UsageNames => {
  const named = new Map(models.map((model) => [`${model.provider}/${model.id}`, model.name]));

  return {
    provider: usageAccountLabel,
    model: (provider, modelId) => named.get(`${provider}/${modelId}`) || modelId,
  };
};

const createChatReader = (feature: FeatureContext) => {
  const ledger = createUsageLedger();

  const spentBy = async (id: ConversationId, timeZone: string): Promise<DayUsage> => {
    const conversation = await feature.harness().conversation(id, feature.context);

    if (!conversation) return new Map();

    return ledger(
      async (minEntryId, cursor) => {
        await nextTurn();

        return conversation.entries(
          {
            order: 'ascending',
            ...(minEntryId === undefined ? {} : { minEntryId }),
          },
          SCAN_PAGE,
          cursor,
          feature.context,
        );
      },
      id,
      timeZone,
    );
  };

  const readChat = async (
    id: ConversationId,
    item: StoredItem,
    known: readonly Pick<Project, 'path' | 'name'>[],
    timeZone: string,
  ): Promise<ChatSpend> => {
    const agents = await feature.harness().snapshot(AgentsDoc, id, feature.context);
    const ids = [id, ...(agents ? agentConversations(agents) : [])];
    const project = projectOf(known, item);

    return {
      key: item.key,
      title: item.summary,
      ...(project ? { project } : {}),
      days: await Promise.all(ids.map((conversation) => spentBy(conversation, timeZone))),
    };
  };

  return readChat;
};

export const createUsageHistory = ({
  kept,
  projects,
  models,
  now = Date.now,
  ...feature
}: UsageHistoryDependencies) => {
  const readChat = createChatReader(feature);

  const readChats = async (range: UsageRange, timeZone: string) => {
    const harness = feature.harness();
    const since = now() - (2 * USAGE_RANGE_DAYS[range] + 1) * DAY_MS;
    const board = await harness.snapshot(BoardDoc, feature.root().id, feature.context);
    const known = await projects();
    const chats = keptChatsOf(await kept.since(localDay(since, timeZone)));

    for (const id of Object.values(board?.tickets ?? {})) {
      const item = (await harness.snapshot(ItemDoc, id, feature.context))?.item;

      if (item && Date.parse(item.updatedAt) >= since) {
        chats.push(await readChat(id, item, known, timeZone));
      }
    }

    return chats;
  };

  const windowFor = async (range: UsageRange) => {
    const timeZone = localTimeZone();

    return {
      chats: await readChats(range, timeZone),
      window: {
        range,
        today: localDay(now(), timeZone),
        names: namesOf(await models()),
      },
    };
  };

  return {
    keep: async (key: string) => {
      const harness = feature.harness();
      const board = await harness.snapshot(BoardDoc, feature.root().id, feature.context);
      const id = board?.tickets[key];
      const item = id && (await harness.snapshot(ItemDoc, id, feature.context))?.item;

      if (!id || !item) return;

      const timeZone = localTimeZone();
      const chat = await readChat(id, item, await projects(), timeZone);
      const oldest = localDay(now() - 2 * LONGEST_RANGE * DAY_MS, timeZone);

      await kept.keep(keptRowsOf(chat), oldest);
    },
    overview: async (range: UsageRange) => {
      const { chats, window } = await windowFor(range);

      return usageOverview(chats, window);
    },
    provider: async (provider: string, range: UsageRange) => {
      const { chats, window } = await windowFor(range);

      return providerHistory(chats, provider, window);
    },
  };
};
