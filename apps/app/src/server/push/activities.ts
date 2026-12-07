import { getLogger } from '@logtape/logtape';
import { isArchived } from '@visor/shared/chats/archive';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { LinkedNow } from '@visor/shared/link/link';
import { statusLine } from '@visor/shared/needs-you/needs-you-words';
import {
  LIVE_ACTIVITY_DISMISS_S,
  LIVE_ACTIVITY_HIDDEN_ORIGINS,
  LIVE_ACTIVITY_LIMITS,
} from '@visor/shared/notifications/push';
import type {
  AgentPaneActivity,
  ApnsRelayRequest,
  LinkedActivity,
  LiveActivityContent,
} from '@visor/shared/notifications/push';
import { maskSecrets } from '@visor/shared/secret-text';
import { isChat, stageNameOf } from '@visor/shared/types';
import type { ChatOrigin, Ticket } from '@visor/shared/types';

import { clip } from '~/server/chats/text';

import type { ApnsResult } from './apns';
import type { ApnsStartToken } from './config';

type ActivityRun = LiveActivityContent['runs'][number];

type RunStatus = ActivityRun['status'];

type Shown = Omit<ActivityRun, 'startedAt'>;

export type ActivityEntry = { run: Shown; detail: string; quiet: boolean };

type ActivityMessage = Pick<
  Extract<ApnsRelayRequest, { type: 'liveactivity' }>,
  'collapseId' | 'payload'
>;

// The relay and Apple read what an activity shows, so what looks like a secret is masked first.
const shown = (text: string, limit: number) => clip(maskSecrets(text), limit);

const activityStatus = (item: Pick<Ticket, 'status' | 'question'>): RunStatus => {
  if (
    item.status === 'running' ||
    item.status === 'approval' ||
    item.status === 'blocked' ||
    item.status === 'completed'
  ) {
    return item.status;
  }

  return item.question ? 'question' : 'done';
};

const finished = (status: RunStatus) => status === 'completed' || status === 'done';

const needsOwner = (status: RunStatus) =>
  status === 'approval' || status === 'blocked' || status === 'question';

const unreadReply = (ticket: Ticket) =>
  isChat(ticket) && finished(activityStatus(ticket)) && ticket.unseenCompletion === true;

const activityLine = (ticket: Ticket) => (unreadReply(ticket) ? 'New reply' : statusLine(ticket));

// What it needs from the owner, or what it's doing, as `Ticket.activityDetail` in the iPhone app:
// an approval says what its last stage found.
const detailOf = (ticket: Ticket) =>
  shown(
    ticket.blocker ??
      ticket.question ??
      (ticket.status === 'approval' ? ticket.results.at(-1)?.summary : undefined) ??
      activityLine(ticket),
    LIVE_ACTIVITY_LIMITS.detail,
  );

const HIDDEN: ReadonlySet<ChatOrigin> = new Set(LIVE_ACTIVITY_HIDDEN_ORIGINS);

const shows = (ticket: Ticket, now: number) =>
  !(isChat(ticket) && ticket.origin && HIDDEN.has(ticket.origin)) &&
  !ticket.runOf &&
  !isArchived(ticket) &&
  !(ticket.snoozedUntil && Date.parse(ticket.snoozedUntil) > now);

const runOf = (ticket: Ticket): Shown => {
  const run = {
    key: ticket.key,
    title: shown(ticket.summary, LIVE_ACTIVITY_LIMITS.title),
    status: unreadReply(ticket) ? ('reply' as const) : activityStatus(ticket),
  };

  if (isChat(ticket)) {
    return {
      ...run,
      stage: shown(activityLine(ticket), LIVE_ACTIVITY_LIMITS.stage),
      stageIndex: 0,
      stageCount: 1,
      chat: true,
    };
  }

  return {
    ...run,
    stage: shown(stageNameOf(ticket, ticket.stage), LIVE_ACTIVITY_LIMITS.stage),
    stageId: ticket.stage,
    stageIndex: Math.max(
      ticket.stages.findIndex((stage) => stage.id === ticket.stage),
      0,
    ),
    stageCount: Math.max(ticket.stages.length, 1),
  };
};

const linkedId = (url: string, key: string) => `${url} ${key}`;

const idOf = ({ key, instance }: Shown) => (instance ? linkedId(instance.url, key) : key);

export const linkedActivity = (
  ticket: Ticket,
  now: number,
  quiet: boolean,
): LinkedActivity | undefined => {
  if (!shows(ticket, now)) return undefined;

  const { key: _key, ...run } = runOf(ticket);

  return { ...run, detail: detailOf(ticket), ...(quiet ? { quiet: true as const } : {}) };
};

type EntriesInput = {
  conversations: Ticket[];
  linked: LinkedNow;
  agents: AgentPaneActivity[];
  quiet: ReadonlySet<string>;
  now: number;
};

export const activityEntries = ({
  conversations,
  linked,
  agents,
  quiet,
  now,
}: EntriesInput): ActivityEntry[] => [
  ...conversations
    .filter((ticket) => shows(ticket, now))
    .map((ticket) => ({
      run: runOf(ticket),
      detail: detailOf(ticket),
      quiet: quiet.has(ticket.key),
    })),
  ...linked.flatMap(({ instance, items }) =>
    items.flatMap(({ key, activity }) => {
      if (!activity) return [];

      const { detail, quiet: away, ...run } = activity;

      return [
        {
          run: {
            ...run,
            key,
            instance: {
              url: instance.url,
              name: shown(instance.name, LIVE_ACTIVITY_LIMITS.instance),
            },
          },
          detail,
          quiet: away === true,
        },
      ];
    }),
  ),
  ...agents.map(({ key, title, stage, status, detail }) => ({
    run: { key, title, stage, stageIndex: 0, stageCount: 1, status, chat: true as const },
    detail,
    quiet: false,
  })),
];

type ContentInput = {
  entries: ActivityEntry[];
  previous: LiveActivityContent | undefined;
  startedAt: (id: string) => number;
};

type Row = { id: string; entry: ActivityEntry; run: ActivityRun };

// By code unit, as Swift's String comparison orders the iPhone app's.
const byId = (a: Row, b: Row) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const byStart = (a: Row, b: Row) => a.run.startedAt - b.run.startedAt || byId(a, b);

export const activityContent = ({
  entries,
  previous,
  startedAt,
}: ContentInput): LiveActivityContent | undefined => {
  const before = new Map(previous?.runs.map((run) => [idOf(run), run]));

  const rows = entries.map((entry) => {
    const id = idOf(entry.run);

    return {
      id,
      entry,
      run: { ...entry.run, startedAt: before.get(id)?.startedAt ?? startedAt(id) },
    };
  });

  const running = rows.filter(({ run }) => run.status === 'running').toSorted(byStart);

  // An unread reply waits for the owner to open it, though quietly, so it never leads.
  const waiting = rows
    .filter(({ id, run }) => before.has(id) && (needsOwner(run.status) || run.status === 'reply'))
    .toSorted(byStart);

  const lead = waiting.find(({ run }) => needsOwner(run.status)) ?? running[0] ?? waiting[0];

  if (!lead) return undefined;

  const room = LIVE_ACTIVITY_LIMITS.runs - Math.min(waiting.length, LIVE_ACTIVITY_LIMITS.runs);

  return {
    runs: [...running.slice(0, room), ...waiting.slice(0, LIVE_ACTIVITY_LIMITS.runs)].map(
      ({ run }) => run,
    ),
    running: running.length,
    needs: waiting.length,
    detail: lead.entry.detail,
  };
};

type Standing = { status: RunStatus; line?: string; detail?: string };

const standings = (conversations: Ticket[], linked: LinkedNow, agents: AgentPaneActivity[]) =>
  new Map<string, Standing>([
    ...conversations.map((ticket): [string, Standing] => [
      ticket.key,
      {
        status: activityStatus(ticket),
        line: shown(statusLine(ticket), LIVE_ACTIVITY_LIMITS.stage),
        detail: detailOf(ticket),
      },
    ]),
    ...linked.flatMap(({ instance, items }) =>
      items.map((item): [string, Standing] => [
        linkedId(instance.url, item.key),
        { status: activityStatus(item), line: item.activity?.stage, detail: item.activity?.detail },
      ]),
    ),
    ...agents.map(({ key, status, stage, detail }): [string, Standing] => [
      key,
      { status, line: stage, detail },
    ]),
  ]);

export const endedContent = (
  previous: LiveActivityContent | undefined,
  conversations: Ticket[],
  linked: LinkedNow,
  agents: AgentPaneActivity[],
): LiveActivityContent => {
  const byId = standings(conversations, linked, agents);

  const runs = (previous?.runs ?? []).flatMap((run) => {
    const standing = byId.get(idOf(run));
    const status = standing?.status ?? 'done';

    if (!run.chat) return [{ ...run, status }];

    // Its stage is what it was doing, which would still say "Working".
    return standing && !finished(status)
      ? [{ ...run, status, stage: standing.line ?? run.stage }]
      : [];
  });

  return {
    runs,
    running: 0,
    needs: 0,
    detail: (runs[0] && byId.get(idOf(runs[0]))?.detail) ?? 'Done',
  };
};

const seconds = (now: number) => Math.floor(now / 1000);

const liveActivity = (aps: ActivityMessage['payload']['aps']): ActivityMessage => ({
  collapseId: 'activity runs',
  payload: { aps },
});

const updateMessage = (content: LiveActivityContent, now: number) =>
  liveActivity({ timestamp: seconds(now), event: 'update', 'content-state': content });

const endMessage = (content: LiveActivityContent, now: number) =>
  liveActivity({
    timestamp: seconds(now),
    event: 'end',
    'content-state': content,
    'dismissal-date': seconds(now) + (content.runs.length ? LIVE_ACTIVITY_DISMISS_S : 0),
  });

export const startMessage = (content: LiveActivityContent, now: number) => {
  const lead = content.runs.find((run) => needsOwner(run.status)) ?? content.runs[0];

  return liveActivity({
    timestamp: seconds(now),
    event: 'start',
    'content-state': content,
    'attributes-type': 'VisorActivityAttributes',
    attributes: {},
    alert: { title: lead?.title ?? 'Visor', body: content.detail },
  });
};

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
  const content = contentOf(sync, previous);

  // An ended activity takes no more pushes; a failed end is tried again next time.
  if (!content) {
    return (
      (await input.send(
        activity,
        endMessage(
          endedContent(previous, sync.conversations, input.linked, input.agents ?? []),
          input.now,
        ),
      )) === 'failed'
    );
  }

  if (JSON.stringify(content) === JSON.stringify(previous)) return true;

  const result = await input.send(activity, updateMessage(content, input.now));

  if (result === 'sent') sync.sent.set(activity.token, content);

  return result !== 'gone';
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

  // A phone's activity token arrived, or what its start showed is over, so a phone whose start
  // never came back can have the next one.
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
      // Already running at the first look: the last update is the best guess at when it began.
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
        ...new Map(
          [...input.dashboard.tickets, ...(input.dashboard.chats ?? [])].map((ticket) => [
            ticket.key,
            ticket,
          ]),
        ).values(),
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
        startedAt: (id) => seconds(stock.since.get(id) ?? input.now),
      };

      const kept = await Promise.all(
        input.activities.map((activity) => updateActivity(activity, input, sync)),
      );

      const activities = input.activities.filter((_, index) => kept[index]);

      for (const token of sent.keys()) {
        if (!activities.some((activity) => activity.token === token)) sent.delete(token);
      }

      const starts = await startActivities(began, input, sync, held);

      return { activities, starts, holding: held.size > 0 };
    },
  };
};
