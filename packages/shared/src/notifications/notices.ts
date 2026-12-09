import { needsOwnerDecision, stageNameOf } from '../chats/ticket';
import type { Ticket, TicketState } from '../chats/ticket';
import type { Dashboard } from '../home/dashboard';
import { conversationPage } from '../navigation/web-shell';
import { isRexNoticePath } from '../rex/rex';
import { isTicketKey } from '../tasks/local-tasks';
import { runWaitingWords } from '../workflow/orchestration';

export type NotificationTarget = { ticket: string };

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

// The id changes whenever the ticket needs the owner again, so each new need notifies once.
const notice = (ticket: TicketState, stage: string): TaskNotice | undefined => {
  const base = { target: { ticket: ticket.key }, status: ticket.status };
  const step = `${ticket.stage}:${ticket.results.length}`;
  const [run] = ticket.runsWaiting ?? [];

  if (run && !needsOwnerDecision(ticket)) {
    return {
      ...base,
      id: `${ticket.key}:runs:${(ticket.runsWaiting ?? []).map((each) => `${each.key}:${each.kind}:${each.since ?? ''}`).join(',')}`,
      ...wording(ticket, 'Waiting for you', `${run.summary} ${runWaitingWords(run.kind)}`),
    };
  }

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

export const ticketNoticeId = (ticket: TicketState) => notice(ticket, '')?.id;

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

export const taskNotices = (
  dashboard: Pick<Dashboard, 'tickets' | 'clearedNotices'>,
  now = Date.now(),
) => {
  const cleared = new Set(dashboard.clearedNotices);

  return pending(dashboard.tickets, (ticket) => stageNameOf(ticket, ticket.stage), now).filter(
    (item) => !cleared.has(item.id),
  );
};

export const taskNoticeIds = (tickets: readonly TicketState[], now = Date.now()) =>
  pending(tickets, () => '', now).map((item) => item.id);

// oxlint-disable-next-line visor/comments
// A backslash reads as a slash in a URL, so "/\\host" would leave Visor like "//host" does. A Rex
// pane has no page; Rex itself tells the owner about it.
export const NOTICE_PATH = /^\/(?![/\\])[^\s\\]*$/;

export const isNoticePath = (path: string) => NOTICE_PATH.test(path) && !isRexNoticePath(path);

export const notificationUrl = (target: NotificationTarget) =>
  conversationPage('conversation', target.ticket);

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
