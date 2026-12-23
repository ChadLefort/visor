import { describe, expect, test } from 'bun:test';

import { DELIVERY_BOARD } from '@visor/shared/jira/jira-panel.fixture';
import { instanceColor } from '@visor/shared/link/instances';
import type { LinkedItem, LinkedNow } from '@visor/shared/link/link';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import { needDismissal } from '@visor/shared/needs-you/needs-you-dismissals';
import type { NeedDismissal } from '@visor/shared/needs-you/needs-you-dismissals';
import { NeedsSchema } from '@visor/shared/needs-you/needs-you-rows';
import * as z from 'zod/mini';

import { CLOCK, NOW, ticket, todo } from '~/server/frame/today.fixture';

import { issue, jiraDashboard, pull, pulls } from './needs.fixture';
import pageCases from './row-pages.fixtures.json';
import { needDismissals, needRow, needRows } from './rows';
import type { Clock, NeedsInput } from './rows';

const STUDIO = { url: 'https://studio.example.test', name: 'Studio' };

const linked: LinkedNow = [
  {
    instance: STUDIO,
    items: [
      {
        key: 'chat-studio',
        kind: 'chat',
        summary: 'Water the plants',
        status: 'waiting',
        question: 'Which ones?',
        updatedAt: '2026-11-11T08:00:00.000Z',
      },
    ],
  },
];

const input = (overrides: Partial<NeedsInput> = {}): NeedsInput => ({
  dashboard: jiraDashboard({
    tickets: [
      ticket({ key: 'PROJ-2', status: 'approval', updatedAt: '2026-11-11T10:00:00.000Z' }),
      ticket({ key: 'TEST-1', status: 'blocked', blocker: 'Needs a token' }),
    ],
    todos: [todo({ dueAt: '2026-11-11T11:00:00.000Z' })],
    servers: [{ system: 'c0re', name: 'Core-Zero', kind: 'down', since: '2026-11-11T11:00:00Z' }],
  }),
  clock: CLOCK,
  linked,
  pulls: pulls([pull()]),
  jira: true,
  issues: [issue(), issue({ key: 'PROJ-3', summary: 'Ship the filters' })],
  board: DELIVERY_BOARD,
  ...overrides,
});

const rows = (needs: NeedsInput, clock: Clock = CLOCK, answers: string[] = []) =>
  needRows(needs).map((source) => needRow(source, answers, clock, []));

const ids = (needs: NeedsInput) => rows(needs).map(({ id }) => id);

describe('Needs you on the server', () => {
  test("lists what's due, this instance's agents, linked agents, then servers, PRs and Jira", () => {
    expect(ids(input())).toEqual([
      'todo:todo-11111111-1111-4111-8111-111111111111:2026-11-11T11:00:00.000Z',
      'TEST-1',
      'PROJ-2',
      'https://studio.example.test:chat-studio',
      'server:c0re:down',
      'pull:PROJ-1:failing',
      'jira:PROJ-3:qa-passed',
    ]);
  });

  test("names the answer that clears a linked chat's row, and none while it also asks something", () => {
    const unread: LinkedItem = {
      key: 'chat-studio',
      kind: 'chat',
      summary: 'Water the plants',
      status: 'waiting',
      unseenCompletion: true,
      completion: 'answer-1',
      updatedAt: '2026-11-11T08:00:00.000Z',
    };

    const row = (needs: LinkedNow) =>
      rows(input({ linked: needs })).find(({ linkedKey }) => linkedKey === 'chat-studio');

    expect(row([{ instance: STUDIO, items: [unread] }])?.completion).toBe('answer-1');
    expect(
      row([{ instance: STUDIO, items: [{ ...unread, question: 'Which ones?' }] }])?.completion,
    ).toBeUndefined();
  });

  test('leaves GitHub and Jira out where the rail offers neither', () => {
    const plain = ids(input({ pulls: undefined, jira: false }));

    expect(plain.filter((id) => id.startsWith('pull:') || id.startsWith('jira:'))).toEqual([]);
    expect(plain).toContain('PROJ-2');
  });

  test('words each row for a client that shows it as it comes', () => {
    const asking = ticket({
      key: 'chat-q',
      kind: 'chat',
      status: 'waiting',
      summary: 'Push the fix',
      question: 'Force push now?',
    });

    const long = `Yes, ${'and then some '.repeat(20)}`;

    const [question] = rows(
      input({ dashboard: jiraDashboard({ chats: [asking] }), linked: [], pulls: undefined }),
      CLOCK,
      [long, 'No'],
    );

    expect(question).toMatchObject({
      id: 'chat-q',
      kind: 'question',
      title: 'Push the fix',
      detail: 'Force push now?',
      conversation: 'chat-q',
      source: { kind: 'item', item: asking },
    });
    expect(question?.ref).toBeUndefined();
    expect(question?.actions.map(({ id, answer }) => [id, answer])).toEqual([
      ['reply:0', long],
      ['reply:1', 'No'],
      ['snooze', undefined],
    ]);
    expect(question?.actions[0]?.label.length).toBeLessThan(long.length);

    const byId = new Map(rows(input()).map((row) => [row.id, row]));

    expect(byId.get('PROJ-2')?.actions[0]).toEqual({
      id: 'approve',
      label: 'Start Implement',
      primary: true,
      stage: 'implement',
    });
    expect(byId.get('TEST-1')?.detail).toBe('Needs a token');
    expect(byId.get('https://studio.example.test:chat-studio')).toMatchObject({
      detail: 'Studio · Which ones?',
      instance: STUDIO,
      linkedKey: 'chat-studio',
      actions: [],
    });
    expect(byId.get('https://studio.example.test:chat-studio')?.conversation).toBeUndefined();
    expect(byId.get('pull:PROJ-1:failing')).toMatchObject({
      kind: 'other',
      ref: 'PROJ-1',
      detail: 'Fix checks · Checks failing on storefront#1',
    });
  });

  test('marks a finished conversation completed, so every client draws it as done', () => {
    const [row] = rows(
      input({
        dashboard: jiraDashboard({
          tickets: [ticket({ key: 'PROJ-9', status: 'completed', unseenCompletion: true })],
        }),
        linked: [],
        pulls: pulls([]),
        issues: [],
      }),
    );

    expect(row).toMatchObject({ kind: 'completed', ref: 'PROJ-9' });

    const [chat] = rows(
      input({
        dashboard: jiraDashboard({
          chats: [
            ticket({ key: 'chat-d', kind: 'chat', status: 'waiting', unseenCompletion: true }),
          ],
        }),
        linked: [],
        pulls: undefined,
      }),
    );

    expect(chat).toMatchObject({ kind: 'completed', conversation: 'chat-d' });
  });

  test('names a run by its ticket, never by the id Visor gave it', () => {
    const key = 'task-0b9e3c1a-5d4f-4a2b-8c6d-0123456789ab';
    const waiting = { key, source: 'local' as const, summary: 'Sort the chambers' };

    const found = rows(
      input({
        dashboard: jiraDashboard({ tickets: [ticket({ ...waiting, status: 'waiting' })] }),
        linked: [],
        pulls: undefined,
        issues: [],
      }),
    ).find((row) => row.conversation === key);

    expect(found?.title).toBe('Sort the chambers');
    expect(found?.ref).toBeUndefined();
  });

  test('marks a todo due on an earlier day as overdue', () => {
    const due = rows(
      input({
        dashboard: jiraDashboard({
          todos: [
            todo({ id: 'todo-late', dueAt: '2026-11-09T11:00:00.000Z' }),
            todo({ id: 'todo-today', dueAt: '2026-11-11T11:00:00.000Z' }),
          ],
        }),
        linked: [],
        pulls: undefined,
      }),
    ).filter(({ kind }) => kind === 'todo');

    expect(due.map(({ overdue }) => overdue)).toEqual([true, undefined]);
  });

  test('says who a chat that asked another instance waits on, and marks review requests', () => {
    const asked = ticket({
      key: 'chat-ask',
      kind: 'chat',
      status: 'waiting',
      summary: 'Ask the den',
      remoteWaiting: {
        instance: { url: 'https://den.example.test', name: 'Den' },
        chat: { key: 'chat-there', summary: 'Pick a palette' },
        kind: 'question',
      },
    });

    const needs = input({
      dashboard: jiraDashboard({ chats: [asked] }),
      linked: [],
      pulls: pulls([], [pull({ author: 'glados', review: 'required', checks: 'passed' })]),
      jira: false,
    });

    const [chat, review] = rows(needs);

    expect(chat?.detail).toBe('Den asks a question');
    expect(review).toMatchObject({
      kind: 'review',
      detail: 'Review PR · Requested by glados on storefront#1',
    });
  });

  test("a dismiss carries what to store, lasting until the client's tomorrow", () => {
    const dismissal = (clock: Clock) =>
      rows(input(), clock)[0]?.actions.find(({ id }) => id === 'dismiss')?.dismissal;

    expect(dismissal(CLOCK)?.until).toBe('2026-11-12T00:00:00.000Z');
    expect(dismissal({ now: NOW, timeZone: 'America/New_York' })?.until).toBe(
      '2026-11-12T05:00:00.000Z',
    );
  });
});

const fromStudio = (fields: Partial<NeedsYouItem> = {}): NeedsYouItem => ({
  id: 'jira:PROJ-9:ready-for-qa',
  kind: 'jira',
  state: 'ready-for-qa',
  key: 'PROJ-9',
  label: 'PROJ-9',
  title: 'Ship the export',
  action: 'Move to Ready to Test',
  reason: 'In Review · api#3 approved',
  target: { kind: 'jira', key: 'PROJ-9' },
  pulls: ['example/api#3'],
  instance: STUDIO,
  ...fields,
});

const reviewOnStudio = fromStudio({
  id: 'review:example/api#4:review',
  kind: 'review',
  state: 'review',
  key: undefined,
  label: 'api#4',
  title: 'Tidy the cart',
  action: 'Review PR',
  reason: 'Requested by glados on api#4',
  target: { kind: 'pull', repository: 'example/api', number: 4 },
  pulls: ['example/api#4'],
});

const PageCasesSchema = z.array(
  z.object({
    name: z.string(),
    row: NeedsSchema.shape.rows.def.element,
    link: z.nullable(z.string()),
  }),
);

test.each(PageCasesSchema.parse(pageCases))(
  '$name: the row is what the server sends',
  ({ row }) => {
    expect(needRow(row.source, [], CLOCK, [])).toEqual(row);
  },
);

test("an event's mark takes the icon and color the owner gave its calendar", () => {
  const { row } =
    PageCasesSchema.parse(pageCases).find((item) => item.row.calendar !== undefined) ?? {};

  if (!row?.source || row.source.kind !== 'need' || row.source.need.target.kind !== 'event') {
    throw new Error('The fixture has no calendar event.');
  }

  const { key, name } = row.source.need.target.calendar ?? { key: '', name: '' };

  const styled = needRow(row.source, [], CLOCK, [
    {
      key,
      name,
      source: 'google',
      writable: false,
      hidden: false,
      style: { color: 'teal', icon: 'plane' },
    },
  ]);

  expect(styled.calendar).toEqual({ icon: 'plane', color: { named: 'teal' } });
});

describe("linked instances' own rows", () => {
  test("show among this instance's by what can wait least, each marked with its instance", () => {
    const found = rows(input({ shared: [reviewOnStudio, fromStudio()] }));

    expect(found.map(({ id }) => id).slice(-5)).toEqual([
      'server:c0re:down',
      'pull:PROJ-1:failing',
      'jira:PROJ-3:qa-passed',
      'jira:PROJ-9:ready-for-qa',
      'review:example/api#4:review',
    ]);

    expect(found.find(({ id }) => id === 'jira:PROJ-9:ready-for-qa')).toMatchObject({
      kind: 'other',
      ref: 'PROJ-9',
      detail: 'Studio · Move to Ready to Test · In Review · api#3 approved',
      instance: STUDIO,
      source: { kind: 'need', need: { instance: STUDIO } },
    });
    expect(found.find(({ id }) => id === 'review:example/api#4:review')?.instance).toEqual({
      ...STUDIO,
      color: instanceColor(STUDIO),
    });
  });

  test('show once: what this instance lists, or an agent here stands for, keeps its own row', () => {
    const found = ids(
      input({
        shared: [
          fromStudio({
            id: 'pull:PROJ-1:feedback',
            kind: 'pull',
            state: 'feedback',
            key: 'PROJ-1',
            target: { kind: 'pull', repository: 'example/storefront', number: 1 },
            pulls: ['example/storefront#1'],
          }),
          reviewOnStudio,
          { ...reviewOnStudio, instance: { url: 'https://den.example.test', name: 'Den' } },
          fromStudio({ id: 'jira:PROJ-2:ready-for-qa', key: 'PROJ-2', label: 'PROJ-2' }),
        ],
      }),
    );

    expect(found.filter((id) => id.startsWith('pull:'))).toEqual(['pull:PROJ-1:failing']);
    expect(found.filter((id) => id.startsWith('review:'))).toEqual(['review:example/api#4:review']);
    expect(found).not.toContain('jira:PROJ-2:ready-for-qa');
  });

  test("a todo on another instance is only dismissed here, since it's done there", () => {
    const due = fromStudio({
      id: 'todo:todo-studio:2026-11-11T11:00:00.000Z',
      kind: 'todo',
      state: 'due',
      key: undefined,
      target: { kind: 'todo', id: 'todo-studio' },
      pulls: [],
    });

    const row = rows(input({ shared: [due] })).find(({ id }) => id === due.id);

    expect(row?.actions.map(({ id }) => id)).toEqual(['dismiss', 'mute']);
  });
});

describe('dismissals', () => {
  const LONG_AGO = '2026-11-01T00:00:00.000Z';

  const dismissedPull = (): NeedDismissal => {
    const [row] = rows(input()).filter(({ id }) => id.startsWith('pull:'));

    if (row?.source.kind !== 'need') throw new Error('Expected the pull request row.');

    return { ...needDismissal(row.source.need, 'dismiss', CLOCK), at: LONG_AGO };
  };

  const mutedTodo: NeedDismissal = {
    key: 'mute:todo:todo-gone',
    mode: 'mute',
    subject: 'todo:todo-gone',
    kind: 'todo',
    label: 'Due',
    title: 'Renew the passport',
    action: 'Due',
    at: LONG_AGO,
  };

  const withDismissals = (needDismissals: NeedDismissal[]) =>
    input({ dashboard: { ...input().dashboard, needDismissals } });

  test('hide their rows and list them, until they no longer hide anything', () => {
    const needs = withDismissals([dismissedPull(), mutedTodo]);

    expect(ids(needs).some((id) => id.startsWith('pull:'))).toBe(false);

    const { dismissed, stale } = needDismissals({ ...needs, loaded: true, todos: [] });

    expect(stale).toEqual(['mute:todo:todo-gone']);
    expect(dismissed.map(({ key }) => key)).toEqual([dismissedPull().key]);
  });

  test("one here hides a linked instance's row, and only that instance calls it stale", () => {
    const needs = input({ shared: [fromStudio()] });
    const dismissal = { ...needDismissal(fromStudio(), 'dismiss', CLOCK), at: LONG_AGO };
    const dismissing = { ...needs, dashboard: { ...needs.dashboard, needDismissals: [dismissal] } };
    const gone = { ...dismissing, shared: [], loaded: true, todos: [] };

    expect(ids(dismissing)).not.toContain('jira:PROJ-9:ready-for-qa');
    expect(needDismissals({ ...dismissing, loaded: true, todos: [] }).stale).toEqual([]);
    expect(needDismissals(gone).stale).toEqual([]);
    expect(needDismissals({ ...gone, self: dismissal.instance }).stale).toEqual([dismissal.key]);
  });

  test('count none stale until every source answered and the dismissed todos were looked up', () => {
    const needs = withDismissals([mutedTodo]);

    for (const settled of [
      { loaded: false, todos: [] },
      { loaded: true },
      { loaded: true, todos: [{ id: 'todo-gone' }] },
    ]) {
      const { dismissed, stale } = needDismissals({ ...needs, ...settled });

      expect(stale).toEqual([]);
      expect(dismissed.map(({ key }) => key)).toEqual(['mute:todo:todo-gone']);
    }
  });
});
