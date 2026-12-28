import { getLogger } from '@logtape/logtape';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { LinkedNow } from '@visor/shared/link/link';
import type { AgentPaneActivity, LiveActivityContent } from '@visor/shared/notifications/push';

import {
  activityContent,
  activityEntries,
  endedContent,
  endMessage,
  idOf,
  linkedId,
  startMessage,
  updateMessage,
} from './activities';
import type { ActivityEntry, ActivityMessage } from './activities';
import type { ApnsResult } from './apns';
import type { ApnsStartToken } from './config';

export type ActivitySend = (
  activity: ApnsStartToken,
  message: ActivityMessage,
) => Promise<ApnsResult>;

type SyncInput = {
  dashboard: Dashboard;
  linked: LinkedNow;
  // oxlint-disable-next-line visor/comments
  /** Undefined until Rex was first read, so the agents already working then count as running before, not as begun. */
  agents: AgentPaneActivity[] | undefined;
  now: number;
  activities: ApnsStartToken[];
  starts: ApnsStartToken[];
  quiet: ReadonlySet<string>;
  desk?: string;
  send: ActivitySend;
};

type Sync = {
  conversations: Ticket[];
  entries: ActivityEntry[];
  sent: Map<string, LiveActivityContent>;
  pending: Map<string, LiveActivityContent>;
  startedAt: (id: string) => number;
};

const contentOf = (sync: Sync, previous: LiveActivityContent | undefined) =>
  activityContent({ entries: sync.entries, previous, startedAt: sync.startedAt });

const updateActivity = async (activity: ApnsStartToken, input: SyncInput, sync: Sync) => {
  const previous = sync.sent.get(activity.token) ?? sync.pending.get(activity.device);

  if (previous) sync.sent.set(activity.token, previous);

  const content = contentOf(sync, previous);

  if (!content) {
    const ended = await input.send(
      activity,
      endMessage(
        endedContent(previous, sync.conversations, input.linked, input.agents ?? []),
        input.now,
      ),
    );

    const unreachable = ended === 'unreachable';

    return { kept: unreachable || ended === 'refused', unreachable };
  }

  if (JSON.stringify(content) === JSON.stringify(previous)) {
    return { kept: true, unreachable: false };
  }

  const result = await input.send(activity, updateMessage(content, input.now));

  if (result === 'sent') sync.sent.set(activity.token, content);

  return { kept: result !== 'gone', unreachable: result === 'unreachable' };
};

const logger = getLogger(['visor', 'push', 'activities']);

const startReason = (id: string, input: SyncInput, sync: Sync) => {
  const entry = sync.entries.find((shown) => idOf(shown.run) === id);

  if (!entry) return 'it never shows one, like a voice, heartbeat or memory chat';

  if (entry.quiet) return 'the owner hears it on Discord or Home Assistant';

  return input.desk ? `it waits while the owner is at ${input.desk}` : 'it starts one';
};

const logBegan = (began: ReadonlySet<string>, input: SyncInput, sync: Sync) => {
  for (const id of began) {
    logger.info('{id} started working, and its Live Activity: {reason}.', {
      id,
      reason: startReason(id, input, sync),
    });
  }
};

const working = (sync: Sync, id: string) =>
  sync.entries.some(
    (entry) => !entry.quiet && entry.run.status === 'running' && idOf(entry.run) === id,
  );

const startsNow = (began: ReadonlySet<string>, input: SyncInput, sync: Sync, held: Set<string>) => {
  const fresh = [...began].filter((id) => working(sync, id));

  for (const id of held) if (!working(sync, id)) held.delete(id);

  if (input.desk) {
    for (const id of fresh) held.add(id);

    return false;
  }

  for (const id of held) {
    logger.info('{id} is still working, and its Live Activity starts: the owner left the desk.', {
      id,
    });
  }

  const starts = fresh.length > 0 || held.size > 0;

  held.clear();

  return starts;
};

const startActivities = async (
  began: ReadonlySet<string>,
  input: SyncInput,
  sync: Sync,
  held: Set<string>,
) => {
  logBegan(began, input, sync);

  const { pending } = sync;

  for (const [device, sent] of pending) {
    if (input.activities.some((activity) => activity.device === device) || !contentOf(sync, sent)) {
      pending.delete(device);
    }
  }

  const content = contentOf(sync, undefined);
  const starts = startsNow(began, input, sync, held);

  if (!content || !starts) return input.starts;

  const phones = input.starts.filter(
    (start) =>
      !pending.has(start.device) &&
      !input.activities.some((activity) => activity.device === start.device),
  );

  const message = startMessage(content, input.now);
  const results = await Promise.all(phones.map((start) => input.send(start, message)));
  const gone = new Set<string>();

  phones.forEach((start, index) => {
    if (results[index] === 'sent') pending.set(start.device, content);

    if (results[index] === 'gone') gone.add(start.token);
  });

  return input.starts.filter((start) => !gone.has(start.token));
};

type Look = { id: string; source: string; status: Ticket['status']; updatedAt: string };

const HERE = '';
const REX = 'rex';

const looksOf = (
  conversations: Ticket[],
  linked: LinkedNow,
  agents: AgentPaneActivity[],
): Look[] => [
  ...conversations.map(({ key, status, updatedAt }) => ({
    id: key,
    source: HERE,
    status,
    updatedAt,
  })),
  ...linked.flatMap(({ instance, items }) =>
    items.map(({ key, status, updatedAt }) => ({
      id: linkedId(instance.url, key),
      source: instance.url,
      status,
      updatedAt,
    })),
  ),
  ...agents.map(({ key, status, since }) => ({
    id: key,
    source: REX,
    status,
    updatedAt: since,
  })),
];

type Stock = {
  statuses: Map<string, Ticket['status']>;
  since: Map<string, number>;
  sources: ReadonlySet<string>;
};

const takeStock = (
  stock: Stock,
  input: Pick<SyncInput, 'linked' | 'agents' | 'now'>,
  looks: Look[],
) => {
  const began = new Set<string>();

  for (const { id, source, status, updatedAt } of looks) {
    const first = !stock.sources.has(source);

    if (status !== 'running') {
      stock.since.delete(id);
    } else if (stock.statuses.get(id) !== 'running') {
      stock.since.set(id, first ? Date.parse(updatedAt) || input.now : input.now);

      if (!first) began.add(id);
    }
  }

  stock.statuses = new Map(looks.map(({ id, status }) => [id, status]));

  for (const id of stock.since.keys()) if (!stock.statuses.has(id)) stock.since.delete(id);

  stock.sources = new Set([
    HERE,
    ...(input.agents ? [REX] : []),
    ...input.linked.flatMap(({ instance, error }) => (error ? [] : [instance.url])),
  ]);

  return began;
};

export const createActivitySync = () => {
  const stock: Stock = { statuses: new Map(), since: new Map(), sources: new Set() };
  const sent = new Map<string, LiveActivityContent>();
  const pending = new Map<string, LiveActivityContent>();
  const held = new Set<string>();

  return {
    sync: async (input: SyncInput) => {
      const conversations = [
        ...new Map(conversationsOf(input.dashboard).map((ticket) => [ticket.key, ticket])).values(),
      ];

      const agents = input.agents ?? [];
      const began = takeStock(stock, input, looksOf(conversations, input.linked, agents));

      const sync: Sync = {
        conversations,
        entries: activityEntries({
          conversations,
          linked: input.linked,
          agents,
          quiet: input.quiet,
          now: input.now,
        }),
        sent,
        pending,
        startedAt: (id) => Math.floor((stock.since.get(id) ?? input.now) / 1000),
      };

      const updates = await Promise.all(
        input.activities.map((activity) => updateActivity(activity, input, sync)),
      );

      const activities = input.activities.filter((_, index) => updates[index]?.kept);

      for (const token of sent.keys()) {
        if (!activities.some((activity) => activity.token === token)) sent.delete(token);
      }

      const starts = await startActivities(began, input, sync, held);

      return {
        activities,
        starts,
        lookAgain: held.size > 0 || updates.some(({ unreachable }) => unreachable),
      };
    },
  };
};
