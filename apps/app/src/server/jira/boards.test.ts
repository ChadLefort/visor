import { expect, test } from 'bun:test';

import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';

import { createDemoJira } from '~/demo/integrations';
import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

import { createJiraView } from './board-reads';
import { createJiraBoards } from './boards';
import { memoryJira, memorySettings } from './boards.fixture';
import { createJiraRest, JiraError, JiraNotFound } from './panel';
import type { JiraRest } from './panel';

const SITE = 'https://jira.aperture.example';

const aperture = (jiraBoard = DEMO_JIRA_BOARD) =>
  memoryJira(createDemoJira().rest, { ...settingsFixture.settings, jiraBoard });

const pages = (respond: (path: string, api?: string, signal?: AbortSignal) => unknown) => {
  const calls: string[] = [];

  const rest: JiraRest = {
    site: async () => SITE,
    avatar: async () => ({ body: new ArrayBuffer(0), type: 'image/png' }),
    attachment: async () => ({ body: new ArrayBuffer(0), type: 'image/png' }),
    request: async (path, options = {}) => {
      calls.push(`${options.api ?? 'api'} ${path}`);

      return respond(path, options.api, options.signal);
    },
  };

  return { calls, view: createJiraView(rest, async () => DEFAULT_JIRA_BOARD) };
};

test('lists every board across Jira’s pages, with the project each belongs to', async () => {
  const board = (id: number) => ({
    id,
    name: `Board ${id}`,
    type: 'kanban',
    location: { projectKey: 'CORE', projectName: 'Core Systems' },
  });

  const { calls, view } = pages((path) =>
    path.includes('startAt=0')
      ? { isLast: false, values: [board(1), board(2), { id: 'x', name: 'Broken' }] }
      : { isLast: true, values: [board(3), { ...board(4), location: { projectKey: 'bad key' } }] },
  );

  const { boards, complete } = await view.boards();

  expect(complete).toBe(true);

  expect(calls).toEqual([
    'agile /board?startAt=0&maxResults=50',
    'agile /board?startAt=3&maxResults=50',
  ]);
  expect(boards.map(({ id }) => id)).toEqual([1, 2, 3, 4]);
  expect(boards[0]).toEqual({
    id: 1,
    name: 'Board 1',
    type: 'kanban',
    project: { key: 'CORE', name: 'Core Systems' },
  });
  expect(boards[3]?.project).toBeUndefined();
});

test('stops at 500 boards and says so, and searches Jira by name and project key', async () => {
  const page = (startAt: number) =>
    Array.from({ length: 50 }, (_, index) => ({
      id: startAt + index + 1,
      name: `Board ${startAt + index + 1}`,
      type: 'kanban',
    }));

  const { calls, view } = pages((path) => {
    if (path.includes('name=')) return { values: [{ id: 7, name: 'Core Ops', type: 'kanban' }] };

    if (path.includes('projectKeyOrId=')) {
      return {
        values: [
          { id: 7, name: 'Core Ops', type: 'kanban' },
          { id: 8, name: 'Core release', type: 'scrum' },
        ],
      };
    }

    return { isLast: false, values: page(Number(/startAt=(\d+)/.exec(path)?.[1])) };
  });

  const listed = await view.boards();

  expect(listed.boards).toHaveLength(500);
  expect(listed.complete).toBe(false);
  expect(calls).toHaveLength(10);

  calls.length = 0;
  expect((await view.searchBoards('core')).map(({ id }) => id)).toEqual([7, 8]);
  expect(calls).toEqual([
    'agile /board?name=core&maxResults=50',
    'agile /board?projectKeyOrId=CORE&maxResults=50',
  ]);
  calls.length = 0;
  await view.searchBoards('Core Ops');
  expect(calls).toEqual(['agile /board?name=Core%20Ops&maxResults=50']);
});

test("reads a board's columns with each status's name and category, and its projects", async () => {
  const { view } = aperture();
  const read = await view.readBoard(1);

  expect(read.projectKeys).toEqual(['TEST', 'GEL', 'CORE']);
  expect(read.columns.map(({ name }) => name)).toEqual([
    'Backlog',
    'To Do',
    'In Progress',
    'Code Review',
    'QA',
    'Ready to Release',
    'Done',
  ]);
  expect(read.columns[4]?.statuses).toEqual([
    { id: '10003', name: 'In QA', category: 'indeterminate' },
    { id: '10004', name: 'QA Passed', category: 'indeterminate' },
  ]);
});

// A board with two To do columns, as Jira's agile API answers for it with `features`.
const backlogPages = (type: string, features: (signal?: AbortSignal) => unknown) =>
  pages((path, api, signal) => {
    if (api !== 'agile') {
      return [
        { id: '1', name: 'Ideas', statusCategory: { key: 'new' } },
        { id: '2', name: 'To Do', statusCategory: { key: 'new' } },
        { id: '3', name: 'Done', statusCategory: { key: 'done' } },
      ];
    }

    if (path.endsWith('/project?maxResults=50')) return { values: [{ key: 'CORE' }] };

    if (path.endsWith('/features')) return features(signal);

    return {
      name: 'Core Ops',
      type,
      columnConfig: {
        columns: [
          { name: 'Ideas', statuses: [{ id: '1' }] },
          { name: 'To Do', statuses: [{ id: '2' }] },
          { name: 'Done', statuses: [{ id: '3' }] },
        ],
      },
    };
  });

const backlogFeature = (state: string) => () => ({
  features: [
    { boardFeature: 'SPRINTS', state: 'ENABLED' },
    { boardFeature: 'BACKLOG', state },
  ],
});

test("a Kanban board with Jira's backlog on keeps its first column as the backlog", async () => {
  const { calls, view } = backlogPages('kanban', backlogFeature('ENABLED'));

  expect((await view.readBoard(7)).backlog).toBe('Ideas');
  expect(calls).toContain('agile /board/7/features');
});

test('a board whose backlog is off, a Scrum board, or a Jira without the features names none', async () => {
  const off = backlogPages('kanban', backlogFeature('DISABLED'));
  const scrum = backlogPages('scrum', backlogFeature('ENABLED'));

  const missing = backlogPages('kanban', () => {
    throw new JiraNotFound('Not found');
  });

  for (const { view } of [off, scrum, missing]) {
    const read = await view.readBoard(7);

    expect(read).not.toHaveProperty('backlog');
    expect(read).not.toHaveProperty('backlogUnread');
  }
});

test('a Jira that fails to say whether the backlog is on leaves it unread, not off', async () => {
  const busy = backlogPages('kanban', () => {
    throw new JiraError('Too many requests');
  });

  const read = await busy.view.readBoard(7);

  expect(read).not.toHaveProperty('backlog');
  expect(read.backlogUnread).toBe(true);
});

test('a features read that hangs gives up in a few seconds rather than holding the board', async () => {
  const hung = backlogPages(
    'kanban',
    (signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(new JiraError('Timed out')));
      }),
  );

  const started = performance.now();
  const read = await hung.view.readBoard(7);

  expect(performance.now() - started).toBeLessThan(6000);
  expect(read.backlogUnread).toBe(true);
});

test('reopening a Kanban board while Jira is busy keeps the backlog it saved', async () => {
  const demo = createDemoJira().rest;

  const rest: JiraRest = {
    ...demo,
    request: async (path, options) => {
      if (path === '/board/3/features') throw new JiraError('Too many requests');

      return demo.request(path, options);
    },
  };

  const { boards } = memoryJira(rest, {
    ...settingsFixture.settings,
    jiraBoard: { ...DEMO_JIRA_BOARD, id: 3, name: 'Gel Kanban', backlog: 'Backlog' },
  });

  expect((await boards.open(3)).board.backlog).toBe('Backlog');
});

test("opening the demo's Gel Kanban saves the backlog Jira names on the board", async () => {
  const { boards, settings } = aperture();

  expect((await boards.open(3)).board.backlog).toBe('Backlog');
  expect((await boards.open(4)).board.backlog).toBeUndefined();
  expect((await settings.snapshot()).settings.jiraBoards?.[0]?.backlog).toBe('Backlog');
});

test('a board Jira answers with an unusable status name fails plainly', async () => {
  const { view } = pages((path, api) => {
    if (api === 'agile' && path.endsWith('/project?maxResults=50')) {
      return { values: [{ key: 'CORE' }] };
    }

    if (api === 'agile') {
      return {
        name: 'Ops',
        columnConfig: { columns: [{ name: 'Talk', statuses: [{ id: '1' }] }] },
      };
    }

    return [{ id: '1', name: 'Say "hi"', statusCategory: { key: 'new' } }];
  });

  await expect(view.readBoard(9)).rejects.toThrow(JiraError);
  await expect(view.readBoard(9)).rejects.toThrow("Visor can't map that board's columns");
});

test('opening a new board guesses its mapping and saves it with the opened boards', async () => {
  const { boards, settings } = aperture();
  const opened = await boards.open(3);

  expect(opened.board).toMatchObject({ id: 3, name: 'Gel Kanban', projectKeys: ['GEL'] });
  expect(opened.board.stages).toEqual({
    10_020: 'new',
    10_021: 'new',
    3: 'building',
    10_022: 'review',
    10_006: 'done',
  });
  expect(opened.unsure).toEqual([]);

  const saved = (await settings.snapshot()).settings;

  expect(saved.jiraBoard).toEqual(DEMO_JIRA_BOARD);
  expect(saved.jiraBoards).toEqual([opened.board]);
  await boards.open(3);
  expect((await settings.snapshot()).revision).toBe(2);
});

test('opening the default board again keeps its mapping by status id', async () => {
  const renamed = {
    ...DEMO_JIRA_BOARD,
    stages: { ...DEMO_JIRA_BOARD.stages, 10_005: 'done' as const },
  };

  const { boards } = aperture(renamed);
  const opened = await boards.open(1);

  expect(opened.board.stages).toEqual(renamed.stages);
  expect(opened.unsure).toEqual([]);
});

test('setting a default swaps it with the old one, and the built-in board just goes', async () => {
  const { boards, settings } = aperture();

  await boards.setDefault(5);

  let saved = (await settings.snapshot()).settings;

  expect(saved.jiraBoard.name).toBe('Core Ops');
  expect(saved.jiraBoards?.map(({ name }) => name)).toEqual(['TEST Sprint board']);

  const builtIn = aperture(DEFAULT_JIRA_BOARD);

  await builtIn.boards.setDefault(2);
  saved = (await builtIn.settings.snapshot()).settings;
  expect(saved.jiraBoard.name).toBe('TEST Bug triage');
  expect(saved.jiraBoards).toEqual([]);
});

test('the list is read once until a refresh, which reads every saved board again', async () => {
  const counted = { lists: 0 };

  const demo = createDemoJira().rest;

  const rest: JiraRest = {
    ...demo,
    request: async (path, options) => {
      if (path.startsWith('/board?')) counted.lists += 1;

      return demo.request(path, options);
    },
  };

  const settings = memorySettings({
    ...settingsFixture.settings,
    jiraBoard: { ...DEMO_JIRA_BOARD, name: 'Old name', stages: { 3: 'building' } },
  });

  const view = createJiraView(rest, async () => DEMO_JIRA_BOARD);
  const boards = createJiraBoards({ view: () => view, settings, now: () => new Date(0) });

  expect((await boards.list()).readAt).toBe('1970-01-01T00:00:00.000Z');
  await boards.list();
  expect(counted.lists).toBe(1);

  await boards.refresh();
  expect(counted.lists).toBe(2);

  const saved = (await settings.snapshot()).settings.jiraBoard;

  // Jira's name and columns come back; the mapping stays, so new statuses stay unmapped.
  expect(saved.name).toBe('TEST Sprint board');
  expect(saved.stages).toEqual({ 3: 'building' });
});

test('the REST client calls the agile API for boards and tells a missing issue apart', async () => {
  const urls: string[] = [];

  const rest = createJiraRest({
    readAccount: async () => ({ server: SITE, login: 'chell@aperture.example' }),
    token: () => 'token',
    fetch: (async (url: string) => {
      urls.push(url);

      return url.includes('TEST-2026')
        ? new Response('{}', { status: 404 })
        : Response.json({ values: [], isLast: true });
    }) as typeof fetch,
  });

  const view = createJiraView(rest, async () => DEMO_JIRA_BOARD);

  await view.boards();
  expect(await view.exists('TEST-2026')).toBe(false);
  expect(await view.exists('TEST-412')).toBe(true);
  expect(urls).toEqual([
    `${SITE}/rest/agile/1.0/board?startAt=0&maxResults=50`,
    `${SITE}/rest/api/3/issue/TEST-2026?fields=summary`,
    `${SITE}/rest/api/3/issue/TEST-412?fields=summary`,
  ]);
});

test('the connection names the site and account, or says Jira can’t be read', async () => {
  const me = {
    accountId: 'chell',
    displayName: 'Chell Johnson',
    emailAddress: 'chell@aperture.example',
    avatarUrls: { '48x48': `${SITE}/avatars/chell.png` },
  };

  expect(await pages(() => me).view.connection()).toEqual({
    connected: true,
    site: SITE,
    account: {
      name: 'Chell Johnson',
      email: 'chell@aperture.example',
      avatar: `${SITE}/avatars/chell.png`,
    },
  });

  const { view } = pages(() => {
    throw new JiraError('nope');
  });

  expect(await view.connection()).toMatchObject({ connected: false, site: SITE });
});

test('making the default board the default again keeps no stale copy of it', async () => {
  const { boards, settings } = aperture();

  await boards.setDefault(1);

  const saved = (await settings.snapshot()).settings;

  expect(saved.jiraBoard.id).toBe(1);
  expect(saved.jiraBoards ?? []).toEqual([]);
});

test('a refresh reads statuses once, a few boards at a time, and names the boards it failed', async () => {
  const seen = { statuses: 0, open: 0, most: 0 };

  const demo = createDemoJira().rest;

  const rest: JiraRest = {
    ...demo,
    request: async (path, options) => {
      if (path === '/status') seen.statuses += 1;

      if (!path.endsWith('/configuration')) return demo.request(path, options);

      seen.open += 1;
      seen.most = Math.max(seen.most, seen.open);
      await new Promise(queueMicrotask);
      seen.open -= 1;

      if (path.startsWith('/board/5/')) throw new JiraError('Too many requests');

      return demo.request(path, options);
    },
  };

  const opened = (id: number, name: string) => ({ ...DEMO_JIRA_BOARD, id, name });

  const { boards } = memoryJira(rest, {
    ...settingsFixture.settings,
    jiraBoard: DEMO_JIRA_BOARD,
    jiraBoards: [
      opened(2, 'TEST Bug triage'),
      opened(3, 'Gel Kanban'),
      opened(4, 'Gel release train'),
      opened(5, 'Core Ops'),
    ],
  });

  const refreshed = await boards.refresh();

  expect(refreshed.failed).toEqual(['Core Ops']);
  expect(seen.statuses).toBe(1);
  expect(seen.most).toBeLessThanOrEqual(3);
});
