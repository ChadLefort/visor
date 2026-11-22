import { isArchived } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';
import { type ChatOrigin, isChat, stageNameOf, type Ticket } from '@visor/shared/types';

import { clip } from '@/server/chats/text';

import type { ApnsMessage } from './apns';
import type { ApnsDevice, ApnsStartToken } from './config';
import type { PushResult } from './web-push';

type RunStatus = 'running' | 'approval' | 'blocked' | 'question' | 'reply' | 'done';

/** One run in the Live Activity, as `RunsActivity.Run` in the iPhone app names it. */
export type ActivityRun = {
  /** The conversation's key, which a person reads for a ticket but not for a chat's generated one. */
  key: string;
  title: string;
  stage: string;
  stageIndex: number;
  stageCount: number;
  /** `reply` for a chat whose finished reply the owner hasn't read, `done` only once the activity ends. */
  status: RunStatus;
  /** Seconds since 1970. */
  startedAt: number;
  /** Set only for a chat, which has no stages: its stage is its status line, as "Working". */
  chat?: true;
};

/**
 * The one Live Activity a phone shows for every run, named as `RunsActivity` in the iPhone app: the
 * runs it shows, how many run and wait on the owner in all, and what the lead run is doing or
 * needs. The lead is the first run waiting on the owner, or else the first run.
 */
export type ActivityContent = {
  runs: ActivityRun[];
  /** Every run running and every one waiting on the owner, though `runs` holds at most `MAX_RUNS`. */
  running: number;
  needs: number;
  detail: string;
};

// The rows the island and the Lock Screen have room for, which also keeps a push under the 4 KB
// APNs takes.
export const MAX_RUNS = 3;
const TITLE_MAX = 80;
const STAGE_MAX = 40;
const DETAIL_MAX = 200;

// How long an ended activity stays on the Lock Screen.
const DISMISS_AFTER_S = 15 * 60;

const statusOf = (ticket: Ticket): RunStatus => {
  if (ticket.status === 'running' || ticket.status === 'approval' || ticket.status === 'blocked')
    return ticket.status;

  return ticket.question ? 'question' : 'done';
};

const needsOwner = (status: RunStatus) =>
  status === 'approval' || status === 'blocked' || status === 'question';

/** The line under a conversation, as `Ticket.statusLine` in the iPhone app words it too. */
export const statusLine = (ticket: Ticket) => {
  const stage = stageNameOf(ticket, ticket.stage);
  const last = ticket.results.at(-1);

  switch (ticket.status) {
    case 'approval':
      return last ? `${stageNameOf(ticket, last.stage)} done` : 'Needs approval';
    case 'blocked':
      return `Blocked in ${stage}`;
    case 'running':
      return isChat(ticket) ? 'Working' : stage;
    case 'stopped':
      return 'Stopped';
    case 'completed':
      return 'Done';
    case 'waiting':
      if (ticket.question) return 'Asked a question';

      return isChat(ticket) ? 'Waiting for you' : `${stage} · waiting`;
  }
};

// A chat whose reply the owner hasn't opened yet, which stays until they do.
const unreadReply = (ticket: Ticket) =>
  isChat(ticket) && statusOf(ticket) === 'done' && ticket.unseenCompletion === true;

// A chat's line in the activity, where an unread reply says so rather than that it waits.
const activityLine = (ticket: Ticket) => (unreadReply(ticket) ? 'New reply' : statusLine(ticket));

// What it needs from the owner, or what it's doing, as `Ticket.activityDetail` in the iPhone app:
// an approval says what its last stage found.
const detailOf = (ticket: Ticket) =>
  clip(
    ticket.blocker ??
      ticket.question ??
      (ticket.status === 'approval' ? ticket.results.at(-1)?.summary : undefined) ??
      activityLine(ticket),
    DETAIL_MAX,
  );

// The heartbeat and memory run chats of their own in the background, which the owner never waits on.
const BACKGROUND: ReadonlySet<ChatOrigin> = new Set(['heartbeat', 'memory']);

// A split's runs show under the conversation that started them.
const shows = (ticket: Ticket, now: number) =>
  !(isChat(ticket) && ticket.origin && BACKGROUND.has(ticket.origin)) &&
  !ticket.runOf &&
  !isArchived(ticket) &&
  !(ticket.snoozedUntil && Date.parse(ticket.snoozedUntil) > now);

// A chat has no stages, so its one stage is what it's doing, like "Working".
const runOf = (ticket: Ticket, startedAt: number): ActivityRun => {
  const run = {
    key: ticket.key,
    title: clip(ticket.summary, TITLE_MAX),
    status: unreadReply(ticket) ? ('reply' as const) : statusOf(ticket),
    startedAt,
  };

  if (isChat(ticket))
    return {
      ...run,
      stage: clip(activityLine(ticket), STAGE_MAX),
      stageIndex: 0,
      stageCount: 1,
      chat: true,
    };

  return {
    ...run,
    stage: clip(stageNameOf(ticket, ticket.stage), STAGE_MAX),
    stageIndex: Math.max(
      ticket.stages.findIndex((stage) => stage.id === ticket.stage),
      0,
    ),
    stageCount: Math.max(ticket.stages.length, 1),
  };
};

type ContentInput = {
  conversations: Ticket[];
  /** What the activity shows now, so a run it showed stays while it waits on the owner. */
  previous: ActivityContent | undefined;
  /** When a run began, in seconds, for one the activity doesn't show yet. */
  startedAt: (key: string) => number;
  now: number;
};

type Row = { ticket: Ticket; run: ActivityRun };

const byStart = (a: Row, b: Row) =>
  a.run.startedAt - b.run.startedAt || a.run.key.localeCompare(b.run.key);

/**
 * The activity's content: the tickets and chats running, then those it showed that now wait on the owner,
 * each group in the order it began. Those waiting keep their rows first when there are more than it
 * has room for. None when there's nothing left to show, which ends it.
 */
export const activityContent = ({
  conversations,
  previous,
  startedAt,
  now,
}: ContentInput): ActivityContent | undefined => {
  const before = new Map(previous?.runs.map((run) => [run.key, run]));

  const rows = conversations
    .filter((ticket) => shows(ticket, now))
    .map((ticket) => ({
      ticket,
      run: runOf(ticket, before.get(ticket.key)?.startedAt ?? startedAt(ticket.key)),
    }));

  const running = rows.filter(({ run }) => run.status === 'running').toSorted(byStart);

  // An unread reply waits for the owner to open it, though quietly, so it never leads.
  const waiting = rows
    .filter(({ run }) => before.has(run.key) && (needsOwner(run.status) || run.status === 'reply'))
    .toSorted(byStart);

  const lead = waiting.find(({ run }) => needsOwner(run.status)) ?? running[0] ?? waiting[0];

  if (!lead) return undefined;

  const room = MAX_RUNS - Math.min(waiting.length, MAX_RUNS);

  return {
    runs: [...running.slice(0, room), ...waiting.slice(0, MAX_RUNS)].map(({ run }) => run),
    running: running.length,
    needs: waiting.length,
    detail: detailOf(lead.ticket),
  };
};

/**
 * The last content of an activity that ends: the runs it showed, each as it ended. A chat whose
 * reply was read has nothing left to show, so it goes, and one with only those goes at once.
 */
export const endedContent = (
  previous: ActivityContent | undefined,
  conversations: Ticket[],
): ActivityContent => {
  const byKey = new Map(conversations.map((ticket) => [ticket.key, ticket]));

  const runs = (previous?.runs ?? []).flatMap((run) => {
    const ticket = byKey.get(run.key);
    const status = ticket ? statusOf(ticket) : 'done';

    if (!run.chat) return [{ ...run, status }];

    // Its stage is what it was doing, which would still say "Working".
    return ticket && status !== 'done'
      ? [{ ...run, status, stage: clip(statusLine(ticket), STAGE_MAX) }]
      : [];
  });

  const first = byKey.get(runs[0]?.key ?? '');

  return {
    runs,
    running: 0,
    needs: 0,
    detail: first ? detailOf(first) : 'Done',
  };
};

const seconds = (now: number) => Math.floor(now / 1000);

const liveActivity = (aps: Record<string, unknown>): ApnsMessage => ({
  type: 'liveactivity',
  collapseId: 'activity runs',
  payload: { aps },
});

const updateMessage = (content: ActivityContent, now: number) =>
  liveActivity({
    timestamp: seconds(now),
    event: 'update',
    'content-state': content,
  });

const endMessage = (content: ActivityContent, now: number) =>
  liveActivity({
    timestamp: seconds(now),
    event: 'end',
    'content-state': content,
    // One with nothing left to show goes at once.
    'dismissal-date': seconds(now) + (content.runs.length ? DISMISS_AFTER_S : 0),
  });

/** The push that starts a phone's activity, whose attributes `VisorActivityAttributes` decodes. */
export const startMessage = (content: ActivityContent, now: number) => {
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

type Send = (device: ApnsDevice, message: ApnsMessage) => Promise<PushResult>;

type SyncInput = {
  dashboard: Dashboard;
  now: number;
  /** Each phone's activity update token. */
  activities: ApnsStartToken[];
  starts: ApnsStartToken[];
  /** Conversations the owner has in view or hears about elsewhere, as on Discord. */
  quiet: ReadonlySet<string>;
  /** This instance's desktop app is in front, so the owner's at it. */
  focused: boolean;
  send: Send;
};

type Sync = {
  conversations: Ticket[];
  /** The content each activity token was last sent, so an unchanged one sends nothing. */
  sent: Map<string, ActivityContent>;
  /** The content a start push sent each phone, until its activity's token arrives. */
  pending: Map<string, ActivityContent>;
  startedAt: (key: string) => number;
};

// Sends an activity its new content, or ends it once nothing's left to show. Whether the token is
// still worth keeping.
const updateActivity = async (activity: ApnsStartToken, input: SyncInput, sync: Sync) => {
  // A token that's new here shows what its start push sent, so a run waiting on the owner stays.
  const previous = sync.sent.get(activity.token) ?? sync.pending.get(activity.device);

  const content = activityContent({
    conversations: sync.conversations,
    previous,
    startedAt: sync.startedAt,
    now: input.now,
  });

  // An ended activity takes no more pushes; a failed end is tried again next time.
  if (!content)
    return (
      (await input.send(
        activity,
        endMessage(endedContent(previous, sync.conversations), input.now),
      )) === 'failed'
    );

  if (JSON.stringify(content) === JSON.stringify(previous)) return true;

  const result = await input.send(activity, updateMessage(content, input.now));

  if (result === 'sent') sync.sent.set(activity.token, content);

  return result !== 'gone';
};

// A run that began starts the activity, only while the owner is away from it.
const startsActivity = (ticket: Ticket, input: SyncInput, now: number) =>
  shows(ticket, now) && !input.focused && !input.quiet.has(ticket.key);

// Starts the activity through push-to-start on each phone that has none, once a run began
// running. A phone it was sent to gets no other start until its activity's token arrives. The
// push-to-start tokens still worth keeping.
const startActivities = async (began: Ticket[], input: SyncInput, sync: Sync) => {
  const { pending } = sync;

  const contentAfter = (previous: ActivityContent | undefined) =>
    activityContent({
      conversations: sync.conversations,
      previous,
      startedAt: sync.startedAt,
      now: input.now,
    });

  // A phone's activity token arrived, or what its start showed is over, so a phone whose start
  // never came back can have the next one.
  for (const [device, sent] of pending)
    if (input.activities.some((activity) => activity.device === device) || !contentAfter(sent))
      pending.delete(device);

  const content = contentAfter(undefined);

  if (!content || !began.some((ticket) => startsActivity(ticket, input, input.now)))
    return input.starts;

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

type Stock = {
  statuses: Map<string, Ticket['status']>;
  since: Map<string, number>;
  first: boolean;
};

// Takes stock of which conversations run, noting when each began, and gives those that began
// running since the last look. The first look only takes stock.
const takeStock = (stock: Stock, conversations: Map<string, Ticket>, now: number) => {
  const began: Ticket[] = [];

  for (const ticket of conversations.values()) {
    if (ticket.status !== 'running') {
      stock.since.delete(ticket.key);
    } else if (stock.statuses.get(ticket.key) !== 'running') {
      // Already running at the first look: the last update is the best guess at when it began.
      stock.since.set(ticket.key, stock.first ? Date.parse(ticket.updatedAt) || now : now);

      if (!stock.first) began.push(ticket);
    }
  }

  for (const key of stock.since.keys()) if (!conversations.has(key)) stock.since.delete(key);

  stock.statuses = new Map([...conversations].map(([key, ticket]) => [key, ticket.status]));
  stock.first = false;

  return began;
};

/**
 * Keeps each phone's Live Activity in step with the runs: an update when a run's stage or status
 * changes, an end once nothing runs or waits on the owner, and a start through push-to-start when
 * a ticket or a chat's turn begins running on a phone with none. The first look only takes stock. Returns the
 * tokens still worth keeping.
 */
export const createActivitySync = () => {
  const stock: Stock = { statuses: new Map(), since: new Map(), first: true };
  const sent = new Map<string, ActivityContent>();
  const pending = new Map<string, ActivityContent>();

  return {
    sync: async (input: SyncInput) => {
      const byKey = new Map(
        [...input.dashboard.tickets, ...(input.dashboard.chats ?? [])].map((ticket) => [
          ticket.key,
          ticket,
        ]),
      );

      const began = takeStock(stock, byKey, input.now);

      const sync: Sync = {
        conversations: [...byKey.values()],
        sent,
        pending,
        startedAt: (key) => seconds(stock.since.get(key) ?? input.now),
      };

      const kept = await Promise.all(
        input.activities.map((activity) => updateActivity(activity, input, sync)),
      );

      const activities = input.activities.filter((_, index) => kept[index]);

      for (const token of sent.keys())
        if (!activities.some((activity) => activity.token === token)) sent.delete(token);

      return {
        activities,
        starts: await startActivities(began, input, sync),
      };
    },
  };
};
