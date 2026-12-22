// Needs you rows the owner put aside. Dismiss hides a row until it should come back: an event's
// occurrence for its day, a todo until tomorrow, anything else until what it says changes. Don't
// suggest hides an item's action for good: a ticket's or PR's next action still shows, and an event
// series or todo never does. Either lasts until the owner restores it or what it hid is gone.
import * as z from 'zod/mini';

import { pullId, pullTicket } from '../github/github';
import type { GithubPull, GithubPulls } from '../github/github';
import type { JiraBoard, JiraIssue } from '../jira/jira-panel';
import { localTimeZone } from '../time/time-zone';
import type { Todo } from '../todos/todo-list';
import { isIsoInstant } from '../wire';
import { kindMark, NEED_MARKS, needsYouItems } from './needs-you';
import type { NeedsYouInput, NeedsYouItem } from './needs-you';
import { dayOf, dayStart, isTimely } from './needs-you-calendar';
import { signature } from './signature';

export const NEED_DISMISSAL_MODES = ['dismiss', 'mute'] as const;

export type NeedDismissalMode = (typeof NEED_DISMISSAL_MODES)[number];

export const DISMISSAL_WORDS: Record<
  NeedDismissalMode,
  { menu: string; done: string; failed: string }
> = {
  dismiss: { menu: 'Dismiss', done: 'Dismissed', failed: 'dismiss' },
  mute: { menu: "Don't suggest this", done: 'Not suggesting', failed: 'stop suggesting' },
};

const InstantSchema = z.string().check(z.refine(isIsoInstant));
const KeySchema = z.string().check(z.minLength(1), z.maxLength(1500));
const TextSchema = z.string().check(z.maxLength(500));

export const NeedDismissalInputSchema = z.strictObject({
  key: KeySchema,
  mode: z.enum(NEED_DISMISSAL_MODES),
  subject: KeySchema,
  until: z.optional(InstantSchema),
  instance: z.optional(z.string().check(z.maxLength(500))),
  kind: z.string().check(z.maxLength(40)),
  label: TextSchema,
  title: TextSchema,
  action: TextSchema,
});

export type NeedDismissalInput = z.infer<typeof NeedDismissalInputSchema>;

export const NeedDismissalSchema = z.extend(NeedDismissalInputSchema, {
  at: InstantSchema,
});

export type NeedDismissal = z.infer<typeof NeedDismissalSchema>;

export const DismissedNeedSchema = z.extend(NeedDismissalSchema, {
  lead: z.string(),
  reference: z.optional(z.string()),
  status: z.string(),
  mark: z.enum(NEED_MARKS),
});

export type DismissedNeed = z.infer<typeof DismissedNeedSchema>;

export const dismissedNeed = (dismissal: NeedDismissal): DismissedNeed => {
  // A calendar row's action, like In 10 min, was only true when it was dismissed.
  const timely = isTimely(dismissal);

  const status =
    dismissal.mode === 'mute'
      ? 'Not suggesting'
      : dismissal.until
        ? 'Dismissed until'
        : 'Dismissed until it changes';

  return {
    ...dismissal,
    lead: timely ? dismissal.label : dismissal.action,
    ...(timely ? {} : { reference: dismissal.label }),
    status,
    mark: kindMark(
      dismissal.kind,
      dismissal.kind === 'event' ? dismissal.subject.split(':')[1] : undefined,
    ),
  };
};

const DAY = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: localTimeZone(),
});

export const shownStatus = ({ status, until }: Pick<DismissedNeed, 'status' | 'until'>) =>
  until ? `${status} ${DAY.format(Date.parse(until))}` : status;

export const NeedDismissalsRequestSchema = z.strictObject({
  add: z.optional(z.array(NeedDismissalInputSchema).check(z.maxLength(50))),
  remove: z.optional(z.array(KeySchema).check(z.maxLength(1000))),
});

export type NeedDismissalsRequest = z.infer<typeof NeedDismissalsRequestSchema>;

type Row = Pick<NeedsYouItem, 'id' | 'kind' | 'key' | 'action' | 'reason' | 'target' | 'version'>;

// Google names a repeating event's occurrences `<series>_<start>`, and Home Assistant's ids end in
// the occurrence after the calendar and its uid.
const eventSeries = (source: string, id: string) => {
  if (source === 'google') return id.replace(/_\d{8}(T\d{6}Z)?$/, '');

  if (source === 'home-assistant' && id.includes('|')) return id.slice(0, id.lastIndexOf('|'));

  return id;
};

export const needSubject = ({ kind, id, key, target }: Row) => {
  if (target.kind === 'event') {
    return `event:${target.source}:${eventSeries(target.source, target.id)}`;
  }

  if (target.kind === 'todo') return `todo:${target.id}`;

  if (target.kind === 'jira') return `jira:${target.key}`;

  if (target.kind === 'pull') return `${kind}:${key ?? `${target.repository}#${target.number}`}`;

  return `${kind}:${id}`;
};

export const dismissKey = (row: Row) => {
  const { target } = row;

  if (target.kind === 'event') return `dismiss:event:${target.source}:${target.id}:${target.day}`;

  if (target.kind === 'todo') return `dismiss:${row.id}`;

  return `dismiss:${row.id}:${signature(row.version ?? `${row.action}\n${row.reason}`)}`;
};

export const muteKey = (row: Row) =>
  isTimely(row) ? `mute:${needSubject(row)}` : `mute:${needSubject(row)}:${row.action}`;

const dismissUntil = ({ target }: Row, now: number, timeZone: string) => {
  if (target.kind === 'event') return dayStart(target.day, timeZone, 1);

  if (target.kind === 'todo') return dayStart(dayOf(now, timeZone), timeZone, 1);
};

type Clock = { now: number; timeZone: string };

export const needDismissal = (
  item: NeedsYouItem,
  mode: NeedDismissalMode,
  { now, timeZone }: Clock,
): NeedDismissalInput => {
  const until = mode === 'dismiss' ? dismissUntil(item, now, timeZone) : undefined;

  return {
    key: mode === 'dismiss' ? dismissKey(item) : muteKey(item),
    mode,
    subject: needSubject(item),
    ...(until === undefined ? {} : { until: new Date(until).toISOString() }),
    instance: item.instance?.url,
    kind: item.kind,
    label: item.label.slice(0, 500),
    title: item.title.slice(0, 500),
    action: item.action.slice(0, 500),
  };
};

export const activeDismissals = (dismissals: readonly NeedDismissal[] = [], now: number) =>
  dismissals.filter((dismissal) => !dismissal.until || Date.parse(dismissal.until) > now);

export const undismissedNeeds = (
  items: NeedsYouItem[],
  dismissals: readonly NeedDismissal[] | undefined,
  now: number,
) => {
  const keys = new Set(activeDismissals(dismissals, now).map((dismissal) => dismissal.key));

  return items.filter((item) => !keys.has(dismissKey(item)) && !keys.has(muteKey(item)));
};

export type NeedSources = {
  /**
   * What Needs you's rows are read from, without the agents' rows, so a row one of them covers for
   * now still counts as there.
   */
  needs: Omit<NeedsYouInput, 'shown'>;
  pulls?: GithubPulls;
  issues?: JiraIssue[];
  todos?: Pick<Todo, 'id'>[];
  self?: string;
};

const openGroup = (pulls: GithubPull[] | undefined, name: string, board: JiraBoard) =>
  pulls?.some(
    (pull) =>
      pull.state === 'open' &&
      (pullTicket(pull, board.projectKeys) === name || pullId(pull) === name),
  );

// Whether a subject's item is still there, or undefined when that can't be told: its source isn't
// read, or it's an event series, which a few days of calendar can't rule out.
const subjectExists = (subject: string, { needs, pulls, issues, todos }: NeedSources) => {
  const split = subject.indexOf(':');
  const kind = subject.slice(0, split);
  const name = subject.slice(split + 1);

  if (kind === 'jira') return issues?.some((issue) => issue.key === name);

  if (kind === 'todo') return todos?.some((todo) => todo.id === name);

  if (kind === 'pull') return openGroup(pulls?.authored, name, needs.board);

  if (kind === 'review') return openGroup(pulls?.reviewing, name, needs.board);
};

// Another device may dismiss a row this one hasn't read yet, so a new dismissal is never pruned.
const SETTLE_MS = 60 * 60_000;

export const staleDismissals = (
  dismissals: readonly NeedDismissal[] = [],
  sources: NeedSources,
  now: number,
) => {
  const shown = new Set(needsYouItems({ ...sources.needs, shown: new Set() }).map(dismissKey));

  return dismissals
    .filter((dismissal) => {
      if (dismissal.until) return Date.parse(dismissal.until) <= now;

      // Linked instances read their own todos, and GitHub and Jira by their own settings.
      if ((dismissal.instance ?? sources.self) !== sources.self) return false;

      if (now - Date.parse(dismissal.at) < SETTLE_MS) return false;

      const exists = subjectExists(dismissal.subject, sources);

      if (exists === undefined) return false;

      return dismissal.mode === 'mute' ? !exists : !shown.has(dismissal.key);
    })
    .map((dismissal) => dismissal.key);
};
