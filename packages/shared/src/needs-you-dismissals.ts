// Needs you rows the owner put aside. Dismiss hides a row until it should come back: an event's
// occurrence for its day, a to-do until tomorrow, anything else until what it says changes. Don't
// suggest hides an item's action for good: a ticket's or PR's next action still shows, and an event
// series or to-do never does. Either lasts until the owner restores it or what it hid is gone.
import * as z from 'zod/mini';

import { type GithubPull, type GithubPulls, pullId, pullTicket } from './github';
import type { JiraBoard, JiraIssue } from './jira-panel';
import { type NeedsYouInput, type NeedsYouItem, needsYouItems } from './needs-you';
import { dayOf, dayStart } from './needs-you-calendar';
import type { Todo } from './todo-list';
import { isIsoInstant } from './wire';

export const NEED_DISMISSAL_MODES = ['dismiss', 'mute'] as const;

export type NeedDismissalMode = (typeof NEED_DISMISSAL_MODES)[number];

const InstantSchema = z.string().check(z.refine(isIsoInstant));
const KeySchema = z.string().check(z.minLength(1), z.maxLength(1500));
const TextSchema = z.string().check(z.maxLength(500));

export const NeedDismissalInputSchema = z.strictObject({
  /** What hides a row, from `dismissKey` or `muteKey`. */
  key: KeySchema,
  mode: z.enum(NEED_DISMISSAL_MODES),
  /** The item across its states, like `jira:PROJ-5334`, so a mute goes once the item is gone. */
  subject: KeySchema,
  /** When an event's or to-do's dismissal lapses on its own. */
  until: z.optional(InstantSchema),
  // What the row said, so Show dismissed can list it while it's hidden.
  kind: z.string().check(z.maxLength(40)),
  label: TextSchema,
  title: TextSchema,
  action: TextSchema,
});

export type NeedDismissalInput = z.infer<typeof NeedDismissalInputSchema>;

export const NeedDismissalSchema = z.extend(NeedDismissalInputSchema, {
  /** When the backend stored it. */
  at: InstantSchema,
});

export type NeedDismissal = z.infer<typeof NeedDismissalSchema>;

/** Dismissals to add, and keys to restore or prune, in one write. */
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

/** What a row is about whatever it says: an event's series, a to-do, a ticket or a PR group. */
export const needSubject = ({ kind, id, key, target }: Row) => {
  if (target.kind === 'event')
    return `event:${target.source}:${eventSeries(target.source, target.id)}`;

  if (target.kind === 'todo') return `todo:${target.id}`;

  if (target.kind === 'jira') return `jira:${target.key}`;

  if (target.kind === 'pull') return `${kind}:${key ?? `${target.repository}#${target.number}`}`;

  return `${kind}:${id}`;
};

const timely = ({ target }: Row) => target.kind === 'event' || target.kind === 'todo';

// FNV-1a, so what a row says keys its dismissal without the store keeping it.
const signature = (text: string) =>
  (
    [...text].reduce(
      (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 0x01000193),
      0x811c9dc5,
    ) >>> 0
  ).toString(36);

/** An event's occurrence, a to-do at its due time, or any other row as it stands now. */
export const dismissKey = (row: Row) => {
  const { target } = row;

  if (target.kind === 'event') return `dismiss:event:${target.source}:${target.id}:${target.day}`;

  if (target.kind === 'todo') return `dismiss:${row.id}`;

  return `dismiss:${row.id}:${signature(row.version ?? `${row.action}\n${row.reason}`)}`;
};

/** A whole event series or to-do, or an item's one action, whatever its reason says. */
export const muteKey = (row: Row) =>
  timely(row) ? `mute:${needSubject(row)}` : `mute:${needSubject(row)}:${row.action}`;

// An event comes back after its day and a to-do the next day; the rest wait for a change.
const dismissUntil = ({ target }: Row, now: number, timeZone: string) => {
  if (target.kind === 'event') return dayStart(target.day, timeZone, 1);

  if (target.kind === 'todo') return dayStart(dayOf(now, timeZone), timeZone, 1);
};

type Clock = { now: number; timeZone: string };

/** What to store to dismiss or mute a row. */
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
    kind: item.kind,
    label: item.label.slice(0, 500),
    title: item.title.slice(0, 500),
    action: item.action.slice(0, 500),
  };
};

/** The dismissals still in force at `now`. */
export const activeDismissals = (dismissals: readonly NeedDismissal[] = [], now: number) =>
  dismissals.filter((dismissal) => !dismissal.until || Date.parse(dismissal.until) > now);

/** The rows no dismissal hides. */
export const undismissedNeeds = (
  items: NeedsYouItem[],
  dismissals: readonly NeedDismissal[] | undefined,
  now: number,
) => {
  const keys = new Set(activeDismissals(dismissals, now).map((dismissal) => dismissal.key));

  return items.filter((item) => !keys.has(dismissKey(item)) && !keys.has(muteKey(item)));
};

/** What the rows come from, each missing while it isn't read. */
export type NeedSources = {
  /**
   * What Needs you's rows are read from, without the agents' rows, so a row one of them covers for
   * now still counts as there.
   */
  needs: Omit<NeedsYouInput, 'shown'>;
  pulls?: GithubPulls;
  issues?: JiraIssue[];
  todos?: Pick<Todo, 'id'>[];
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

/**
 * Dismissals that no longer hide anything: lapsed ones, a dismissed row that changed or left, and a
 * mute whose item is gone. A mute of an event series or a new kind of row stays until restored.
 */
export const staleDismissals = (
  dismissals: readonly NeedDismissal[] = [],
  sources: NeedSources,
  now: number,
) => {
  const shown = new Set(needsYouItems({ ...sources.needs, shown: new Set() }).map(dismissKey));

  return dismissals
    .filter((dismissal) => {
      if (dismissal.until) return Date.parse(dismissal.until) <= now;

      if (now - Date.parse(dismissal.at) < SETTLE_MS) return false;

      const exists = subjectExists(dismissal.subject, sources);

      if (exists === undefined) return false;

      return dismissal.mode === 'mute' ? !exists : !shown.has(dismissal.key);
    })
    .map((dismissal) => dismissal.key);
};
