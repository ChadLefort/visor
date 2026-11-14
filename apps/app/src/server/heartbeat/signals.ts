import type { GithubPull, GithubPulls } from '@visor/shared/github';
import { taskNotices } from '@visor/shared/notices';
import type { Ticket } from '@visor/shared/types';

/**
 * Something the heartbeat noticed. The id names the state, not the thing, so a pull request
 * failing again after it passed is news again, and the same state is never news twice.
 * `urgent` news can't wait for the quiet stretch between messages, like a meeting about to start.
 */
export type Signal = { id: string; text: string; urgent?: boolean; handoff?: Handoff };

/** Work a signal hands to the conversation that owns it, like review feedback on its PR. */
export type Handoff = {
  key: string;
  /** What happened, for the news, like new review comments on the pull request. */
  about: string;
  pull: Pick<GithubPull, 'repository' | 'number' | 'title' | 'url'>;
  part: string;
};

/** A Home Assistant calendar event; all-day events have a date and no time. */
export type CalendarEvent = {
  calendar: string;
  summary: string;
  start: { dateTime?: string; date?: string };
};

const MINUTE = 60_000;

const DAY = 24 * 60 * MINUTE;

/**
 * What the bell shows for tickets: ready for approval, blocked, waiting or done. A ticket finished
 * more than a day ago is old news, so the first check doesn't list every one on the board.
 */
export const ticketSignals = (tickets: Ticket[], now: number): Signal[] =>
  taskNotices({
    tickets: tickets.filter(
      (ticket) => ticket.status !== 'completed' || now - Date.parse(ticket.updatedAt) < DAY,
    ),
  }).map((notice) => ({ id: `ticket:${notice.id}`, text: `${notice.title}: ${notice.detail}` }));

const PULL_STATES: [keyof GithubPull, GithubPull[keyof GithubPull], string][] = [
  ['checks', 'failed', 'checks failed'],
  ['review', 'changes', 'changes requested'],
  ['review', 'approved', 'approved'],
  ['mergeable', 'conflicting', 'has merge conflicts'],
];

const pullName = (pull: GithubPull) => `${pull.repository}#${pull.number} "${pull.title}"`;

/** The owner's open pull requests that changed state, and reviews asked of them. */
export const pullSignals = ({ authored, reviewing }: GithubPulls): Signal[] => [
  ...authored
    .filter((pull) => pull.state === 'open' && !pull.draft)
    .flatMap((pull) =>
      PULL_STATES.filter(([field, value]) => pull[field] === value).map(([field, value, says]) => ({
        id: `pull:${pull.repository}#${pull.number}:${field}:${value}`,
        text: `Your pull request ${pullName(pull)}: ${says}`,
      })),
    ),
  ...reviewing
    .filter((pull) => pull.state === 'open')
    .map((pull) => ({
      id: `review:${pull.repository}#${pull.number}`,
      text: `${pull.author} asked for your review on ${pullName(pull)}`,
    })),
];

/** A meeting that began this long ago still counts, as one at a window's first minute does. */
const JUST_STARTED = 5 * MINUTE;

/** Meetings starting within `lead`, which can't wait. All-day events don't start at a time. */
export const calendarSignals = (events: CalendarEvent[], now: number, lead: number): Signal[] =>
  events.flatMap((event) => {
    const start = event.start.dateTime ? new Date(event.start.dateTime).getTime() : Number.NaN;

    if (!(start > now - JUST_STARTED && start <= now + lead)) return [];

    const minutes = Math.round((start - now) / MINUTE);

    return [
      {
        id: `calendar:${event.calendar}:${event.start.dateTime}:${event.summary}`,
        text:
          minutes > 0
            ? `"${event.summary}" starts in ${minutes} min`
            : `"${event.summary}" is starting now`,
        urgent: true,
      },
    ];
  });
