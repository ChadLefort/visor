import { describe, expect, test } from 'bun:test';

import type { GithubPull } from '../github/github';
import { withStanding } from '../github/github-stage';
import type { JiraIssue } from '../jira/jira-panel';
import { DELIVERY_BOARD } from '../jira/jira-panel.fixture';
import { needsYouItems } from './needs-you';
import type { NeedsYouItem } from './needs-you';
import {
  dismissedNeed,
  needDismissal,
  NeedDismissalsRequestSchema,
  needSubject,
  staleDismissals,
  undismissedNeeds,
} from './needs-you-dismissals';
import type { NeedDismissal, NeedDismissalMode } from './needs-you-dismissals';

const timeZone = 'America/New_York';
// Monday, Nov 9 2026, 10:00 AM in New York.
const now = Date.parse('2026-11-09T15:00:00.000Z');
const HOUR = 60 * 60_000;

const pull = (fields: Partial<GithubPull> = {}): GithubPull =>
  withStanding({
    repository: 'example/storefront',
    number: 42,
    title: 'PROJ-5334: A change',
    url: 'https://github.com/example/storefront/pull/42',
    author: 'chell',
    draft: false,
    state: 'open',
    branch: 'PROJ-5334-change',
    base: 'main',
    additions: 1,
    deletions: 1,
    review: 'approved',
    mergeable: 'mergeable',
    checks: 'passed',
    labels: [],
    updatedAt: '2026-11-01T12:00:00.000Z',
    stage: 'approved',
    statusLabel: 'Approved',
    ...fields,
  });

const issue = (fields: Partial<JiraIssue> = {}): JiraIssue => ({
  key: 'PROJ-5334',
  summary: 'Ship the change',
  status: 'In Review',
  statusCategory: 'indeterminate',
  type: 'Story',
  priority: 'Medium',
  updated: '2026-11-01T12:00:00.000Z',
  mine: true,
  ...fields,
});

const rows = (issues: JiraIssue[], authored: GithubPull[], reviewing: GithubPull[] = []) =>
  needsYouItems({
    issues,
    pulls: { login: 'chell', authored, reviewing },
    board: DELIVERY_BOARD,
    shown: new Set(),
  });

const row = (...args: Parameters<typeof rows>) => {
  const [first] = rows(...args);

  if (!first) throw new Error('No Needs you row.');

  return first;
};

const garbageDay = (day: string): NeedsYouItem => ({
  id: `event:home-assistant:calendar.home|garbage-uid|${day}:${day}`,
  kind: 'event',
  state: 'upcoming',
  label: 'All day',
  title: 'Garbage Day',
  action: 'Today',
  reason: 'Home',
  pulls: [],
  target: {
    kind: 'event',
    source: 'home-assistant',
    id: `calendar.home|garbage-uid|${day}`,
    day,
  },
});

const dueTodo = (dueAt: string, id = 'todo-1'): NeedsYouItem => ({
  id: `todo:${id}:${dueAt}`,
  kind: 'todo',
  state: 'due',
  label: '9:00 AM',
  title: 'Take out the bins',
  action: 'Due',
  reason: 'Todo due 9:00 AM',
  pulls: [],
  target: { kind: 'todo', id },
});

const stored = (
  item: NeedsYouItem,
  mode: NeedDismissalMode,
  at = now - 2 * HOUR,
): NeedDismissal => ({
  ...needDismissal(item, mode, { now, timeZone }),
  at: new Date(at).toISOString(),
});

const hides = (dismissals: NeedDismissal[], item: NeedsYouItem, at = now) =>
  undismissedNeeds([item], dismissals, at).length === 0;

describe('Dismiss', () => {
  test('hides one occurrence of an event until the end of its day', () => {
    const today = garbageDay('2026-11-09');
    const dismissal = stored(today, 'dismiss');

    expect(dismissal.key).toBe(
      'dismiss:event:home-assistant:calendar.home|garbage-uid|2026-11-09:2026-11-09',
    );
    expect(dismissal.until).toBe('2026-11-10T05:00:00.000Z');
    expect(hides([dismissal], today)).toBe(true);
    expect(hides([dismissal], garbageDay('2026-11-16'))).toBe(false);
    expect(hides([dismissal], today, Date.parse('2026-11-10T05:00:00.000Z'))).toBe(false);
  });

  test('hides a due todo until the end of today', () => {
    const todo = dueTodo('2026-11-09T14:00:00.000Z');
    const dismissal = stored(todo, 'dismiss');

    expect(dismissal.until).toBe('2026-11-10T05:00:00.000Z');
    expect(hides([dismissal], todo, Date.parse('2026-11-10T04:59:00.000Z'))).toBe(true);
    expect(hides([dismissal], todo, Date.parse('2026-11-10T05:00:00.000Z'))).toBe(false);
    expect(hides([dismissal], dueTodo('2026-11-09T16:00:00.000Z'))).toBe(false);
  });

  test('hides a ticket or PR row until what it says changes', () => {
    const failing = row([], [pull({ branch: 'fix', title: 'A fix', checks: 'failed' })]);
    const dismissal = stored(failing, 'dismiss');

    expect(dismissal.until).toBeUndefined();
    expect(hides([dismissal], failing)).toBe(true);

    const conflicting = row(
      [],
      [pull({ branch: 'fix', title: 'A fix', checks: 'failed', mergeable: 'conflicting' })],
    );

    expect(conflicting.id).toBe(failing.id);
    expect(hides([dismissal], conflicting)).toBe(false);
  });

  test('keeps a two-PR row hidden when activity reorders its PRs', () => {
    const third = pull({ number: 3, review: 'changes' });
    const fourth = pull({ number: 4, review: 'changes' });
    // GitHub lists the PR updated last first, so a push to #3 puts it ahead.
    const before = row([], [fourth, third]);
    const after = row([], [third, fourth]);

    expect(before.reason).not.toBe(after.reason);
    expect(hides([stored(before, 'dismiss')], after)).toBe(true);
  });

  test('shows a check failure again after a push fails again', () => {
    const failing = (head: string) =>
      row([], [pull({ branch: 'fix', title: 'A fix', checks: 'failed', head })]);

    const dismissal = stored(failing('aaa'), 'dismiss');

    expect(hides([dismissal], failing('aaa'))).toBe(true);
    expect(hides([dismissal], failing('bbb'))).toBe(false);
  });

  test('keys a new kind of row on its id and wording', () => {
    const model = {
      ...dueTodo('2026-11-09T14:00:00.000Z'),
      id: 'model:claude:unavailable',
      kind: 'model',
      action: 'Pick another model',
      reason: 'The model is unavailable',
      target: { kind: 'model', id: 'claude' },
    } as unknown as NeedsYouItem;

    const dismissal = stored(model, 'dismiss');

    expect(dismissal.until).toBeUndefined();
    expect(dismissal.subject).toBe('model:model:claude:unavailable');
    expect(hides([dismissal], model)).toBe(true);
    expect(hides([dismissal], { ...model, reason: 'Its provider is down' })).toBe(false);
  });
});

describe("Don't suggest this", () => {
  test('hides a ticket action whatever its reason says, but not its next action', () => {
    const reviewing = row([issue()], [pull()]);

    expect(reviewing.action).toBe('Move to In QA');

    const mute = stored(reviewing, 'mute');

    expect(mute.key).toBe('mute:jira:PROJ-5334:Move to In QA');
    expect(hides([mute], { ...reviewing, reason: 'In Review · 2 PRs approved' })).toBe(true);
    expect(hides([mute], row([issue({ status: 'QA Passed' })], [pull()]))).toBe(false);
  });

  test("hides a PR's action, not another PR's", () => {
    const conflicts = row([], [pull({ branch: 'fix', title: 'A fix', mergeable: 'conflicting' })]);
    const mute = stored(conflicts, 'mute');

    expect(mute.key).toBe('mute:pull:example/storefront#42:Resolve conflicts');
    expect(hides([mute], conflicts)).toBe(true);

    expect(
      hides(
        [mute],
        row([], [pull({ number: 43, branch: 'fix', title: 'A fix', mergeable: 'conflicting' })]),
      ),
    ).toBe(false);
  });

  test("hides every occurrence of an event's series, from Home Assistant or Google", () => {
    const mute = stored(garbageDay('2026-11-09'), 'mute');

    expect(mute.until).toBeUndefined();
    expect(hides([mute], garbageDay('2026-11-16'))).toBe(true);

    const google = (id: string): NeedsYouItem => ({
      ...garbageDay('2026-11-09'),
      target: { kind: 'event', source: 'google', id: `google:me@example.com|${id}`, day: '' },
    });

    expect(needSubject(google('abc123_20261109'))).toBe(needSubject(google('abc123_20261116')));
    expect(needSubject(google('abc123_20261109T140000Z'))).toBe(needSubject(google('abc123')));
    expect(hides([stored(google('abc123_20261109'), 'mute')], google('abc123_20261116'))).toBe(
      true,
    );
  });

  test('hides a todo whenever it comes due', () => {
    const mute = stored(dueTodo('2026-11-09T14:00:00.000Z'), 'mute');

    expect(hides([mute], dueTodo('2026-11-16T14:00:00.000Z'))).toBe(true);
    expect(hides([mute], dueTodo('2026-11-16T14:00:00.000Z', 'todo-2'))).toBe(false);
  });
});

describe('between instances on different boards', () => {
  const ELSEWHERE = { ...DELIVERY_BOARD, projectKeys: ['LAB'] };

  const reviewOn = (board: typeof DELIVERY_BOARD, ...reviewing: GithubPull[]) =>
    needsYouItems({
      pulls: { login: 'chell', authored: [], reviewing },
      board,
      shown: new Set(),
    });

  const asked = pull({ review: 'required' });

  const left = (dismissals: NeedDismissal[], items: NeedsYouItem[]) =>
    undismissedNeeds(items, dismissals, now).map(({ id }) => id);

  for (const mode of ['dismiss', 'mute'] as const) {
    test(`a review put aside with ${mode} on one is hidden on the other, both ways`, () => {
      const [here] = reviewOn(DELIVERY_BOARD, asked);
      const [there] = reviewOn(ELSEWHERE, asked);

      if (!here || !there) throw new Error('No review row.');

      expect([here.id, there.id]).toEqual(['review:PROJ-5334', 'review:example/storefront#42']);
      expect(hides([stored(here, mode)], there)).toBe(true);
      expect(hides([stored(there, mode)], here)).toBe(true);
    });
  }

  test('it comes back on both once the pull request changes', () => {
    const [here] = reviewOn(DELIVERY_BOARD, asked);
    const failed = { ...asked, checks: 'failed' as const, head: 'aaa' };

    if (!here) throw new Error('No review row.');

    const dismissal = stored(here, 'dismiss');

    expect(left([dismissal], reviewOn(DELIVERY_BOARD, failed))).toHaveLength(1);
    expect(left([dismissal], reviewOn(ELSEWHERE, failed))).toHaveLength(1);
  });

  test('a ticket of two pull requests is their two rows elsewhere, until it gets a third', () => {
    const second = pull({ number: 43, review: 'required' });
    const third = pull({ number: 44, review: 'required' });
    const [both] = reviewOn(DELIVERY_BOARD, asked, second);
    const apart = reviewOn(ELSEWHERE, asked, second);

    if (!both) throw new Error('No review row.');

    expect(both.action).toBe('Review 2 PRs');
    expect(apart).toHaveLength(2);
    expect(left([stored(both, 'dismiss')], apart)).toEqual([]);
    expect(
      left(
        apart.map((item) => stored(item, 'dismiss')),
        [both],
      ),
    ).toEqual([]);
    expect(
      left(
        apart.slice(0, 1).map((item) => stored(item, 'dismiss')),
        [both],
      ),
    ).toHaveLength(1);

    expect(
      left([stored(both, 'dismiss')], reviewOn(DELIVERY_BOARD, asked, second, third)),
    ).toHaveLength(1);
  });

  test('a dismissal outlives its instance taking on a board that names the row otherwise', () => {
    const [before] = reviewOn(ELSEWHERE, asked);

    if (!before) throw new Error('No review row.');

    const dismissal = stored(before, 'dismiss');
    const pulls = { login: 'chell', authored: [], reviewing: [asked] };

    expect(
      staleDismissals([dismissal], { needs: { board: DELIVERY_BOARD, pulls }, pulls }, now),
    ).toEqual([]);
  });
});

describe('pruning', () => {
  const todo = (id: string) => ({ id });
  const pulls = (authored: GithubPull[]) => ({ login: 'chell', authored, reviewing: [] });

  const sources = (authored: GithubPull[] | undefined, issues?: JiraIssue[]) => ({
    needs: { pulls: authored && pulls(authored), issues: issues ?? [], board: DELIVERY_BOARD },
    pulls: authored && pulls(authored),
    issues,
  });

  test('drops lapsed dismissals', () => {
    const event = stored(garbageDay('2026-11-08'), 'dismiss');

    expect(event.until).toBe('2026-11-09T05:00:00.000Z');
    expect(staleDismissals([event], { needs: { board: DELIVERY_BOARD } }, now)).toEqual([
      event.key,
    ]);
  });

  test('drops a dismissal once its row leaves, so the same failure later shows again', () => {
    const failing = pull({ branch: 'fix', title: 'A fix', checks: 'failed', head: 'aaa' });
    const dismissal = stored(row([], [failing]), 'dismiss');
    const fixed = { ...failing, checks: 'passed' as const };

    expect(staleDismissals([dismissal], { needs: { board: DELIVERY_BOARD } }, now)).toEqual([]);
    expect(staleDismissals([dismissal], sources([failing]), now)).toEqual([]);
    expect(staleDismissals([dismissal], sources([fixed]), now)).toEqual([dismissal.key]);
  });

  test('drops a dismissal of several PRs once one of them brings the row back', () => {
    const waiting = pull({ review: 'required' });
    const second = { ...waiting, number: 43, url: 'https://github.com/example/storefront/pull/43' };

    const reviewing = (...asked: GithubPull[]) => ({
      login: 'chell',
      authored: [],
      reviewing: asked,
    });

    const [both] = needsYouItems({
      pulls: reviewing(waiting, second),
      issues: [],
      board: DELIVERY_BOARD,
      shown: new Set(),
    });

    if (!both) throw new Error('No review row.');

    const dismissal = stored(both, 'dismiss');

    const stale = (...asked: GithubPull[]) =>
      staleDismissals(
        [dismissal],
        {
          needs: { board: DELIVERY_BOARD, pulls: reviewing(...asked) },
          pulls: reviewing(...asked),
        },
        now,
      );

    expect(stale(waiting, second)).toEqual([]);
    expect(stale(waiting, second, { ...second, number: 44 })).toEqual([dismissal.key]);
  });

  test("keeps a dismissal while an agent's row covers its ticket", () => {
    const handoff = row([issue({ status: 'QA Passed' })], [pull()]);
    const dismissal = stored(handoff, 'dismiss');

    expect(
      needsYouItems({
        issues: [issue({ status: 'QA Passed' })],
        pulls: pulls([pull()]),
        board: DELIVERY_BOARD,
        shown: new Set(['PROJ-5334']),
      }),
    ).toEqual([]);
    expect(
      staleDismissals([dismissal], sources([pull()], [issue({ status: 'QA Passed' })]), now),
    ).toEqual([]);
  });

  test('keeps a mute while its item exists, whatever it says, and drops it once gone', () => {
    const mute = stored(row([issue()], [pull()]), 'mute');

    expect(
      staleDismissals([mute], { needs: { board: DELIVERY_BOARD }, issues: [issue()] }, now),
    ).toEqual([]);
    expect(
      staleDismissals([mute], { needs: { board: DELIVERY_BOARD }, issues: undefined }, now),
    ).toEqual([]);
    expect(staleDismissals([mute], { needs: { board: DELIVERY_BOARD }, issues: [] }, now)).toEqual([
      mute.key,
    ]);

    const todoMute = stored(dueTodo('2026-11-09T14:00:00.000Z'), 'mute');

    expect(
      staleDismissals(
        [todoMute],
        { needs: { board: DELIVERY_BOARD }, todos: [todo('todo-1')] },
        now,
      ),
    ).toEqual([]);
    expect(
      staleDismissals(
        [todoMute],
        { needs: { board: DELIVERY_BOARD }, todos: [todo('todo-2')] },
        now,
      ),
    ).toEqual([todoMute.key]);
  });

  test('never drops a mute by time, nor a fresh one that another device may know more about', () => {
    const series = stored(garbageDay('2026-11-09'), 'mute', now - 400 * 24 * HOUR);

    expect(staleDismissals([series], { needs: { board: DELIVERY_BOARD } }, now)).toEqual([]);

    const fresh = stored(row([issue()], [pull()]), 'mute', now - 5 * 60_000);

    expect(staleDismissals([fresh], { needs: { board: DELIVERY_BOARD }, issues: [] }, now)).toEqual(
      [],
    );
  });
});

test('a request takes dismissals to add and keys to remove, and nothing else', () => {
  const add = [needDismissal(garbageDay('2026-11-09'), 'dismiss', { now, timeZone })];

  expect(
    NeedDismissalsRequestSchema.safeParse({ add, remove: ['mute:jira:PROJ-1:x'] }).success,
  ).toBe(true);
  expect(
    NeedDismissalsRequestSchema.safeParse({ add: [{ ...add[0], mode: 'hide' }] }).success,
  ).toBe(false);
  expect(
    NeedDismissalsRequestSchema.safeParse({ add: [{ ...add[0], until: 'soon' }] }).success,
  ).toBe(false);
  expect(NeedDismissalsRequestSchema.safeParse({ remove: [''] }).success).toBe(false);
  expect(NeedDismissalsRequestSchema.safeParse({ add, extra: true }).success).toBe(false);
});

describe('dismissedNeed', () => {
  const dismissal: NeedDismissal = {
    key: 'dismiss:approval:TEST-1',
    mode: 'dismiss',
    subject: 'approval:TEST-1',
    kind: 'approval',
    label: 'TEST-1',
    title: 'Banner',
    action: 'Approve plan',
    at: '2026-11-09T15:00:00.000Z',
  };

  test('a calendar row leads with its label, not the action that was only true then', () => {
    const event = { ...dismissal, kind: 'event', label: 'Standup', action: 'In 10 min' };

    expect(dismissedNeed(event)).toMatchObject({ lead: 'Standup' });
    expect(dismissedNeed(event).reference).toBeUndefined();
    expect(dismissedNeed(dismissal)).toMatchObject({
      lead: 'Approve plan',
      reference: 'TEST-1',
    });
  });

  test('says how long a row stays hidden, leaving the day to where it is shown', () => {
    const late = { ...dismissal, until: '2026-11-10T03:00:00.000Z' };

    expect(dismissedNeed({ ...dismissal, mode: 'mute' }).status).toBe('Not suggesting');
    expect(dismissedNeed(dismissal).status).toBe('Dismissed until it changes');
    expect(dismissedNeed(late)).toMatchObject({ status: 'Dismissed until', until: late.until });
  });

  test("marks an event with the service it came from, and a ticket's need with its own", () => {
    const event = (subject: string) => dismissedNeed({ ...dismissal, kind: 'event', subject }).mark;

    expect(event('event:google:dinner')).toBe('google');
    expect(event('event:home-assistant:calendar.bins|trash')).toBe('home');
    expect(event('event:pi:standup')).toBe('calendar');
    expect(dismissedNeed({ ...dismissal, kind: 'jira', subject: 'jira:PROJ-2' }).mark).toBe('jira');
    expect(dismissedNeed({ ...dismissal, kind: 'review', subject: 'review:api#4' }).mark).toBe(
      'github',
    );
  });
});
