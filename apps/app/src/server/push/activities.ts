import { isArchived } from '@visor/shared/chats/archive';
import { isChat, stageNameOf } from '@visor/shared/chats/ticket';
import type { ChatOrigin, Ticket } from '@visor/shared/chats/ticket';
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

import { clip } from '~/server/chats/text';

type ActivityRun = LiveActivityContent['runs'][number];

type RunStatus = ActivityRun['status'];

type Shown = Omit<ActivityRun, 'startedAt'>;

export type ActivityEntry = { run: Shown; detail: string; quiet: boolean };

export type ActivityMessage = Pick<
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

export const linkedId = (url: string, key: string) => `${url} ${key}`;

export const idOf = ({ key, instance }: Shown) => (instance ? linkedId(instance.url, key) : key);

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

export const updateMessage = (content: LiveActivityContent, now: number) =>
  liveActivity({ timestamp: seconds(now), event: 'update', 'content-state': content });

export const endMessage = (content: LiveActivityContent, now: number) =>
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
