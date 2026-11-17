import type { Dashboard } from './dashboard';
import { runWaitingWords } from './orchestration';
import { isTicketKey } from './tasks/local-tasks';
import { needsOwnerDecision, stageNameOf, type Ticket, type TicketState } from './types';

export type NotificationTarget = { ticket: string };

/** What a notification opens: a ticket or chat, or a reminder's page in Calendar or To-dos. */
export type NoticeTarget = NotificationTarget | { path: string };

export type TaskNotice = {
  id: string;
  title: string;
  detail: string;
  target: NotificationTarget;
  status: Ticket['status'];
};

// A ticket leads with its key. A local task or chat has only a generated id, so it leads with its
// summary, and the state takes the detail line that would have repeated it.
const wording = (ticket: TicketState, state: string, detail = ticket.summary) => {
  if (isTicketKey(ticket.key)) return { title: `${ticket.key} · ${state}`, detail };

  return {
    title: ticket.summary,
    detail: detail === ticket.summary ? state : `${state}: ${detail}`,
  };
};

// The id changes whenever the ticket needs the owner again, so each new need notifies once. `stage`
// is the name of the stage it's in, which only the title shows.
const notice = (ticket: TicketState, stage: string): TaskNotice | undefined => {
  const base = { target: { ticket: ticket.key }, status: ticket.status };
  const step = `${ticket.stage}:${ticket.results.length}`;
  const [run] = ticket.runsWaiting ?? [];

  // Its runs wait on the owner through it; each new wait notifies once.
  if (run && !needsOwnerDecision(ticket))
    return {
      ...base,
      id: `${ticket.key}:runs:${(ticket.runsWaiting ?? []).map((each) => `${each.key}:${each.kind}:${each.since ?? ''}`).join(',')}`,
      ...wording(ticket, 'Waiting for you', `${run.summary} ${runWaitingWords(run.kind)}`),
    };

  switch (ticket.status) {
    case 'approval':
      return {
        ...base,
        id: `${ticket.key}:approval:${step}`,
        ...wording(ticket, `Ready for ${stage}`),
      };
    case 'blocked':
      return {
        ...base,
        id: `${ticket.key}:blocked:${step}`,
        ...wording(ticket, 'Blocked', ticket.blocker ?? ticket.summary),
      };
    case 'waiting':
      return {
        ...base,
        id: `${ticket.key}:waiting:${step}:${ticket.updatedAt}`,
        ...wording(ticket, 'Waiting for you', ticket.question),
      };
    case 'completed':
      return {
        ...base,
        id: `${ticket.key}:completed`,
        ...wording(ticket, 'Completed'),
      };
    default:
      return undefined;
  }
};

export const isSnoozed = (item: { snoozedUntil?: string }, now = Date.now()) =>
  Boolean(item.snoozedUntil && Date.parse(item.snoozedUntil) > now);

/** What a ticket needs the owner for, snoozed or not. */
export const ticketNoticeId = (ticket: TicketState) => notice(ticket, '')?.id;

// The notices that are out now, snoozed and archived tickets left quiet until they come back.
const pending = <Item extends TicketState>(
  tickets: readonly Item[],
  stageName: (ticket: Item) => string,
  now: number,
) =>
  tickets.flatMap((ticket) => {
    // A run reports to the conversation that started it, which stands in for it.
    const item =
      isSnoozed(ticket, now) || ticket.archivedAt || ticket.runOf
        ? undefined
        : notice(ticket, stageName(ticket));

    return item ? [item] : [];
  });

/** What needs the owner now, with each ticket's stage named as its workflow names it. */
export const taskNotices = (
  dashboard: Pick<Dashboard, 'tickets' | 'clearedNotices'>,
  now = Date.now(),
) => {
  const cleared = new Set(dashboard.clearedNotices);

  return pending(dashboard.tickets, (ticket) => stageNameOf(ticket, ticket.stage), now).filter(
    (item) => !cleared.has(item.id),
  );
};

/** The ids of what needs the owner now, for checks that show no notice. */
export const taskNoticeIds = (tickets: readonly TicketState[], now = Date.now()) =>
  pending(tickets, () => '', now).map((item) => item.id);

export const notificationUrl = (target: NotificationTarget) =>
  `/development/${encodeURIComponent(target.ticket)}`;

export const newNotices = (seen: Set<string>, notices: TaskNotice[]) => {
  const fresh = notices.filter((item) => !seen.has(item.id));

  for (const item of notices) seen.add(item.id);

  // Keep reconnect deduplication bounded during long-running desktop sessions.
  while (seen.size > 500) {
    const oldest = seen.values().next().value;

    if (oldest === undefined) break;

    seen.delete(oldest);
  }

  return fresh;
};
