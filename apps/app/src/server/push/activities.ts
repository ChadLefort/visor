import { isArchived } from '@visor/shared/archive';
import type { Dashboard } from '@visor/shared/dashboard';
import { isChat, stageNameOf, type Ticket } from '@visor/shared/types';

import type { ApnsMessage } from './apns';
import type { ApnsActivityToken, ApnsDevice } from './config';
import type { PushResult } from './web-push';

/**
 * A Live Activity's content state, named as `VisorActivityAttributes.ContentState` in the iPhone
 * app names it. `done` ends the activity.
 */
export type ActivityContent = {
  stage: string;
  stageIndex: number;
  stageCount: number;
  status: 'running' | 'approval' | 'blocked' | 'question' | 'done';
  detail: string;
  /** Seconds since 1970. */
  startedAt: number;
};

// How long an ended activity stays on the Lock Screen.
const DISMISS_AFTER_S = 15 * 60;

const statusOf = (ticket: Ticket): ActivityContent['status'] => {
  if (ticket.status === 'running' || ticket.status === 'approval' || ticket.status === 'blocked')
    return ticket.status;

  return ticket.question ? 'question' : 'done';
};

// The line the app shows under a conversation, as `Ticket.statusLine` in the iPhone app words it.
const statusLine = (ticket: Ticket) => {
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

export const activityContent = (ticket: Ticket, startedAt: number): ActivityContent => ({
  stage: isChat(ticket) ? 'Working' : stageNameOf(ticket, ticket.stage),
  stageIndex: Math.max(
    ticket.stages.findIndex((stage) => stage.id === ticket.stage),
    0,
  ),
  stageCount: Math.max(ticket.stages.length, 1),
  status: statusOf(ticket),
  detail: ticket.blocker ?? ticket.question ?? statusLine(ticket),
  startedAt: Math.floor(startedAt / 1000),
});

const seconds = (now: number) => Math.floor(now / 1000);

const liveActivity = (key: string, aps: Record<string, unknown>): ApnsMessage => ({
  type: 'liveactivity',
  collapseId: `activity ${key}`,
  payload: { aps },
});

const updateMessage = (key: string, content: ActivityContent, now: number) =>
  liveActivity(key, { timestamp: seconds(now), event: 'update', 'content-state': content });

const endMessage = (key: string, content: ActivityContent, now: number) =>
  liveActivity(key, {
    timestamp: seconds(now),
    event: 'end',
    'content-state': content,
    'dismissal-date': seconds(now) + DISMISS_AFTER_S,
  });

// The key a person reads, as `Ticket.shownKey` in the iPhone app: a chat's generated key isn't one.
const shownKey = (ticket: Ticket) => (isChat(ticket) ? ticket.linkedTicket?.key : ticket.key);

const startMessage = (ticket: Ticket, content: ActivityContent, now: number) => {
  const shown = shownKey(ticket);

  return liveActivity(ticket.key, {
    timestamp: seconds(now),
    event: 'start',
    'content-state': content,
    'attributes-type': 'VisorActivityAttributes',
    attributes: { key: ticket.key, title: ticket.summary, ...(shown ? { shownKey: shown } : {}) },
    alert: { title: ticket.summary, body: content.detail },
  });
};

type Send = (device: ApnsDevice, message: ApnsMessage) => Promise<PushResult>;

type SyncInput = {
  dashboard: Dashboard;
  now: number;
  activities: ApnsActivityToken[];
  starts: ApnsDevice[];
  send: Send;
};

/**
 * Keeps the iPhone's Live Activities in step with their conversations: an update when the stage or
 * status changes, an end once it hands back or needs the owner, and a start through push-to-start
 * when a conversation begins running with no activity of its own. The first look only takes stock.
 * Returns the tokens still worth keeping.
 */
// Sends a conversation's new content to its activity, or ends it once it stops running. Whether
// the token is still worth keeping.
const updateActivity = async (
  activity: ApnsActivityToken,
  ticket: Ticket,
  input: SyncInput,
  sent: Map<string, string>,
) => {
  const content = activityContent(ticket, activity.startedAt);
  const signature = JSON.stringify(content);

  if (sent.get(activity.token) === signature) return true;

  const ending = content.status !== 'running';
  const message = (ending ? endMessage : updateMessage)(ticket.key, content, input.now);
  const result = await input.send(activity, message);

  if (result === 'sent') sent.set(activity.token, signature);

  // An ended activity takes no more pushes; a failed end is tried again next time.
  return result === 'failed' || (result === 'sent' && !ending);
};

type Started = { started: Set<string>; since: Map<string, number> };

// Starts an activity through push-to-start for each conversation that began running without one.
// The push-to-start tokens still worth keeping.
const startActivities = async (began: Ticket[], input: SyncInput, { started, since }: Started) => {
  const fresh = began.filter(
    (ticket) =>
      !ticket.runOf &&
      !isArchived(ticket) &&
      !started.has(ticket.key) &&
      !input.activities.some((activity) => activity.key === ticket.key),
  );

  const gone = new Set<string>();

  for (const ticket of fresh) {
    started.add(ticket.key);

    const message = startMessage(
      ticket,
      activityContent(ticket, since.get(ticket.key) ?? input.now),
      input.now,
    );

    const results = await Promise.all(input.starts.map((device) => input.send(device, message)));

    input.starts.forEach((device, index) => {
      if (results[index] === 'gone') gone.add(device.token);
    });
  }

  return input.starts.filter((device) => !gone.has(device.token));
};

type Stock = {
  statuses: Map<string, Ticket['status']>;
  since: Map<string, number>;
  first: boolean;
};

// Takes stock of which conversations run, noting when each began, and gives those that began
// running since the last look. The first look only takes stock.
const takeStock = (
  stock: Stock,
  conversations: Map<string, Ticket>,
  now: number,
  started: Set<string>,
) => {
  const began: Ticket[] = [];

  for (const ticket of conversations.values()) {
    if (ticket.status !== 'running') {
      stock.since.delete(ticket.key);
      started.delete(ticket.key);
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

export const createActivitySync = () => {
  const stock: Stock = { statuses: new Map(), since: new Map(), first: true };
  const { since } = stock;
  // The content each activity token was last sent, so an unchanged conversation sends nothing.
  const sent = new Map<string, string>();
  const started = new Set<string>();

  return {
    /** When the conversation's current run began, for an activity registered for it now. */
    startedAt: (key: string, now: number) => since.get(key) ?? now,
    sync: async (input: SyncInput) => {
      const conversations = new Map(
        [...input.dashboard.tickets, ...(input.dashboard.chats ?? [])].map((ticket) => [
          ticket.key,
          ticket,
        ]),
      );

      const began = takeStock(stock, conversations, input.now, started);

      const kept = await Promise.all(
        input.activities.map((activity) => {
          const ticket = conversations.get(activity.key);

          // A conversation that's gone leaves its activity for the app to end.
          return ticket ? updateActivity(activity, ticket, input, sent) : false;
        }),
      );

      const activities = input.activities.filter((_, index) => kept[index]);

      for (const token of sent.keys())
        if (!activities.some((activity) => activity.token === token)) sent.delete(token);

      return { activities, starts: await startActivities(began, input, { started, since }) };
    },
  };
};
