import { basename } from 'node:path';

import type { ConversationId } from '@earendil-works/pi-durable';
import { usageAccountLabel } from '@visor/shared/models/provider-usage';
import { USAGE_RANGE_DAYS } from '@visor/shared/models/usage-history';
import type { UsageRange } from '@visor/shared/models/usage-history';
import { contains } from '@visor/shared/profile/paths.node';
import type { Project } from '@visor/shared/projects/projects';

import type { FeatureContext } from '~/server/runtime/feature-context';
import { localDay, machineTimeZone } from '~/server/time/local-day';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { agentConversations, AgentsDoc } from '~/server/workflow/subagents/documents';

import { providerHistory, usageOverview } from './history';
import type { ChatSpend, UsageNames } from './history';
import { createUsageLedger } from './ledger';
import type { DayUsage } from './ledger';

type NamedModel = { provider: string; id: string; name: string };

export type UsageHistoryDependencies = FeatureContext & {
  projects: () => Promise<readonly Pick<Project, 'path' | 'name'>[]>;
  models: () => Promise<readonly NamedModel[]>;
  now?: () => number;
};

const DAY_MS = 86_400_000;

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

export const createUsageHistory = ({
  projects,
  models,
  now = Date.now,
  ...feature
}: UsageHistoryDependencies) => {
  const ledger = createUsageLedger();

  const spentBy = async (id: ConversationId, timeZone: string): Promise<DayUsage> => {
    const conversation = await feature.harness().conversation(id, feature.context);

    if (!conversation) return new Map();

    return ledger(
      (minEntryId, cursor) =>
        conversation.entries(
          {
            order: 'ascending',
            ...(minEntryId === undefined ? {} : { minEntryId }),
          },
          SCAN_PAGE,
          cursor,
          feature.context,
        ),
      id,
      timeZone,
    );
  };

  const readChats = async (range: UsageRange, timeZone: string) => {
    const harness = feature.harness();
    const since = now() - (2 * USAGE_RANGE_DAYS[range] + 1) * DAY_MS;
    const board = await harness.snapshot(BoardDoc, feature.root().id, feature.context);
    const known = await projects();
    const chats: ChatSpend[] = [];

    for (const id of Object.values(board?.tickets ?? {})) {
      const item = (await harness.snapshot(ItemDoc, id, feature.context))?.item;

      if (!item || Date.parse(item.updatedAt) < since) continue;

      const agents = await harness.snapshot(AgentsDoc, id, feature.context);
      const ids = [id, ...(agents ? agentConversations(agents) : [])];
      const project = projectOf(known, item);

      chats.push({
        key: item.key,
        title: item.summary,
        ...(project ? { project } : {}),
        days: await Promise.all(ids.map((conversation) => spentBy(conversation, timeZone))),
      });
    }

    return chats;
  };

  const windowFor = async (range: UsageRange) => {
    const timeZone = machineTimeZone();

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
