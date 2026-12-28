import { basename } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';

import type { AssistantMessage } from '@earendil-works/pi-ai';
import type { ConversationId } from '@earendil-works/pi-durable';
import type { Ticket } from '@visor/shared/chats/ticket';
import { usageAccountLabel } from '@visor/shared/models/provider-usage';
import { USAGE_RANGE_DAYS } from '@visor/shared/models/usage-history';
import type { LinkedUsageRequest, UsageRange } from '@visor/shared/models/usage-history';
import { contains } from '@visor/shared/profile/paths.node';
import type { Project } from '@visor/shared/projects/projects';
import { localTimeZone } from '@visor/shared/time/time-zone';

import { createPromiseCache } from '~/server/cache/promises';
import type { LinkService } from '~/server/link/service';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { localDay } from '~/server/time/local-day';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { agentConversations, AgentsDoc } from '~/server/workflow/subagents/documents';

import { providerHistory, usageOverview, vmWorkKey } from './history';
import type { ChatSpend, UsageNames } from './history';
import { keptChatsOf, keptRowsOf } from './kept-rows';
import type { KeptUsageRows } from './kept-rows';
import { addResponse, createUsageLedger } from './ledger';
import type { DayUsage } from './ledger';
import { countedOnce, linkedUsageOf, readLinkedUsage } from './linked';
import { createOutsideUsage, outsideModel } from './outside/outside';
import type { FindModel } from './outside/outside';
import { withoutDetails } from './private-failure';

type KnownProject = Pick<Project, 'path' | 'name'>;

type NamedModel = { provider: string; id: string; name: string };

export type UsageHistoryDependencies = FeatureContext & {
  kept: KeptUsageRows;
  link: () => Pick<LinkService, 'view' | 'isAway' | 'askUsage'>;
  projects: () => Promise<readonly KnownProject[]>;
  models: () => Promise<readonly NamedModel[]>;
  knownModel: () => Promise<FindModel>;
  now?: () => number;
};

const DAY_MS = 86_400_000;

const LONGEST_RANGE = Math.max(...Object.values(USAGE_RANGE_DAYS));

const SCAN_PAGE = 500;

const comparedSince = (range: UsageRange, now: number) =>
  now - (2 * USAGE_RANGE_DAYS[range] + 1) * DAY_MS;

const comparedFrom = ({ range, timeZone }: LinkedUsageRequest, now: number) =>
  localDay(comparedSince(range, now), timeZone);

const projectAt = (projects: readonly KnownProject[], ...at: (string | undefined)[]) => {
  const places = at.filter((place): place is string => Boolean(place));

  const project = projects.find(({ path }) =>
    places.some((place) => place === path || contains(path, place)),
  );

  return project?.name ?? (places[0] ? basename(places[0]) : undefined);
};

const namesOf = (models: readonly NamedModel[], known: FindModel): UsageNames => {
  const named = new Map(models.map((model) => [`${model.provider}/${model.id}`, model.name]));

  return {
    provider: usageAccountLabel,
    model: (provider, modelId) =>
      named.get(`${provider}/${modelId}`) ||
      outsideModel(known, provider, modelId)?.name ||
      modelId,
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
    known: readonly KnownProject[],
    timeZone: string,
  ): Promise<ChatSpend> => {
    const agents = await feature.harness().snapshot(AgentsDoc, id, feature.context);
    const ids = [id, ...(agents ? agentConversations(agents) : [])];
    const project = projectAt(known, item.sourceRepo, item.repository, item.workspace);

    return {
      key: item.key,
      title: item.summary,
      ...(project ? { project } : {}),
      days: await Promise.all(ids.map((conversation) => spentBy(conversation, timeZone))),
    };
  };

  return readChat;
};

const createUsageKeeper = (
  {
    kept,
    projects,
    now,
    ...feature
  }: FeatureContext & Pick<UsageHistoryDependencies, 'kept' | 'projects'> & { now: () => number },
  readChat: ReturnType<typeof createChatReader>,
) => {
  const saved = createPromiseCache<ConversationId, void>({ maxEntries: Infinity });

  return (key: string) =>
    withoutDetails(async () => {
      const harness = feature.harness();
      const board = await harness.snapshot(BoardDoc, feature.root().id, feature.context);
      const id = board?.tickets[key];
      const item = id && (await harness.snapshot(ItemDoc, id, feature.context))?.item;

      if (!id || !item) return undefined;

      const save = async () => {
        const timeZone = localTimeZone();
        const chat = await readChat(id, item, await projects(), timeZone);

        await kept.keep(keptRowsOf(chat), localDay(now() - 2 * LONGEST_RANGE * DAY_MS, timeZone));
      };

      return () => withoutDetails(() => saved.read(id, save));
    });
};

export type VmWork = { vm: string; project: string | undefined };

export type ResponseUsed = {
  provider: string;
  model: string;
  message: Pick<AssistantMessage, 'usage' | 'timestamp'>;
};

// oxlint-disable-next-line visor/comments -- a VM's own numbers can be made up
/**
 * Counts one response that this computer gave a VM. The VM's chat isn't on the board here, and its
 * own numbers can't be trusted, so what the provider reported is kept the moment the reply ends.
 */
const createVmUsageCounter =
  ({
    kept,
    projects,
    now,
  }: Pick<UsageHistoryDependencies, 'kept' | 'projects'> & { now: () => number }) =>
  (chat: Ticket | VmWork, { provider, model, message }: ResponseUsed) =>
    withoutDetails(async () => {
      const { usage, timestamp } = message;

      if (!usage.totalTokens && !usage.cost.total) return;

      const timeZone = localTimeZone();
      const days: DayUsage = new Map();
      const known = await projects();

      addResponse(days, localDay(timestamp, timeZone), `${provider}/${model}`, usage);

      const place =
        'key' in chat
          ? {
              key: chat.key,
              title: chat.summary,
              project: projectAt(known, chat.repository, chat.workspace),
            }
          : {
              key: vmWorkKey(chat.vm),
              title: 'Other work in a VM',
              project: projectAt(known, chat.project, chat.vm),
            };

      const { project, ...named } = place;

      await kept.keep(
        keptRowsOf({ ...named, ...(project ? { project } : {}), days: [days] }),
        localDay(now() - 2 * LONGEST_RANGE * DAY_MS, timeZone),
      );
    });

export const createUsageHistory = ({
  kept,
  link,
  projects,
  models,
  knownModel,
  now = Date.now,
  ...feature
}: UsageHistoryDependencies) => {
  const readChat = createChatReader(feature);
  const readOutside = createOutsideUsage();

  const outsideChats = async (timeZone: string, find: FindModel): Promise<ChatSpend[]> => {
    const since = now() - (LONGEST_RANGE + 1) * DAY_MS;
    const known = await projects();

    return (await readOutside(since, timeZone, find)).map(({ key, cwd, days }) => {
      const project = projectAt(known, cwd);

      return { key, title: key, ...(project ? { project } : {}), days: [days], outside: true };
    });
  };

  const readChats = async (range: UsageRange, timeZone: string) => {
    const harness = feature.harness();
    const since = comparedSince(range, now());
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

  const chatsHere = async ({ range, timeZone }: LinkedUsageRequest, find: FindModel) => [
    ...(await readChats(range, timeZone)),
    ...(await outsideChats(timeZone, find)),
  ];

  const windowFor = async (range: UsageRange) => {
    const find = await knownModel();
    const ask = { range, timeZone: localTimeZone() };

    const [here, linked] = await Promise.all([chatsHere(ask, find), readLinkedUsage(link(), ask)]);

    return {
      chats: countedOnce([...here, ...linked.chats]),
      note: linked.note ? { note: linked.note } : {},
      window: {
        range,
        today: localDay(now(), ask.timeZone),
        names: namesOf(await models(), find),
      },
    };
  };

  return {
    keep: createUsageKeeper({ kept, projects, now, ...feature }, readChat),
    countInVm: createVmUsageCounter({ kept, projects, now }),
    own: (ask: LinkedUsageRequest) =>
      withoutDetails(async () =>
        linkedUsageOf(await chatsHere(ask, await knownModel()), comparedFrom(ask, now())),
      ),
    overview: (range: UsageRange) =>
      withoutDetails(async () => {
        const { chats, note, window } = await windowFor(range);

        return { ...usageOverview(chats, window), ...note };
      }),
    provider: (provider: string, range: UsageRange) =>
      withoutDetails(async () => {
        const { chats, note, window } = await windowFor(range);

        return { ...providerHistory(chats, provider, window), ...note };
      }),
  };
};
