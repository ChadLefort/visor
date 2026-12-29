import { expect, test } from 'bun:test';

import { RequestError } from '@visor/shared/responses';

import { DEMO_JIRA_BOARD } from '~/demo/jira-boards';
import { createDemoJira } from '~/demo/jira/jira';
import { mountRoutes } from '~/lib/http/routes.fixture';
import { createPanelRoutes } from '~/server/integrations/panel-http.fixture';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';

import { memoryJira } from './boards.fixture';
import { JIRA_NOT_CONNECTED, JIRA_READ_FAILED } from './jira';
import { JiraError } from './panel';

const routes = () => {
  const { view, boards } = memoryJira(createDemoJira().rest, {
    ...settingsFixture.settings,
    jiraBoard: DEMO_JIRA_BOARD,
  });

  const panels = { jira: () => view, jiraBoards: boards } as unknown as Parameters<
    typeof createPanelRoutes
  >[0]['panels'];

  return mountRoutes('/api', createPanelRoutes({ panels }));
};

const get = async (app: ReturnType<typeof routes>, path: string, init?: RequestInit) =>
  app.fetch(new Request(`http://127.0.0.1:3141/api${path}`, init));

test("lists Aperture's boards, opens one and reads its issues by board", async () => {
  const app = routes();
  const listed = (await (await get(app, '/jira/boards')).json()) as { boards: { name: string }[] };

  expect(listed.boards.map(({ name }) => name)).toEqual([
    'TEST Sprint board',
    'TEST Bug triage',
    'Gel Kanban',
    'Gel release train',
    'Core Ops',
  ]);

  const opened = await get(app, '/jira/boards/3/open', { method: 'POST' });

  expect(((await opened.json()) as { board: { name: string } }).board.name).toBe('Gel Kanban');

  const issues = (await (await get(app, '/jira/issues/board?board=3')).json()) as { key: string }[];

  expect(issues.map(({ key }) => key)).toEqual(['GEL-77', 'GEL-81', 'GEL-84']);
});

test("reads the Sprint board's sub-tasks apart from its issues, each naming its parent", async () => {
  const app = routes();

  const read = async (path: string) =>
    (await (await get(app, path)).json()) as { key: string; parent?: { key: string } }[];

  const issues = await read('/jira/issues/board');
  const subtasks = await read('/jira/issues/board/subtasks');

  expect(issues.map(({ key }) => key)).toContain('TEST-450');
  expect(issues.some(({ parent }) => parent)).toBe(false);
  expect(subtasks.map(({ key, parent }) => [key, parent?.key])).toEqual([
    ['TEST-452', 'TEST-450'],
    ['TEST-453', 'TEST-450'],
    ['TEST-454', 'TEST-450'],
    ['TEST-455', 'TEST-450'],
  ]);
});

test('suggests your tickets in the lanes being worked before the backlog', async () => {
  const app = routes();

  const issues = (await (await get(app, '/jira/issues/suggestions')).json()) as {
    key: string;
    status: string;
    mine: boolean;
  }[];

  expect(issues.map(({ key, status, mine }) => [key, status, mine])).toEqual([
    ['TEST-412', 'Code Review', true],
    ['TEST-415', 'In Progress', true],
    ['TEST-426', 'To Do', true],
    ['TEST-436', 'In Progress', true],
    ['TEST-440', 'Solutioning', false],
    ['TEST-442', 'Solutioning', false],
    ['TEST-445', 'Solutioning', false],
  ]);
});

test('a board id that is no number is refused', async () => {
  const app = routes();

  expect((await get(app, '/jira/boards/mobile/open', { method: 'POST' })).status).toBe(404);
  expect((await get(app, '/jira/issues/board?board=-1')).status).toBe(400);
});

const CLI_LOGIN = { url: 'https://example.atlassian.net', email: 'chell@example.com' };

test('the connection says to connect Jira, and offers the login the CLI has', async () => {
  const panels = {
    jira: () => {
      throw new RequestError('unavailable', JIRA_NOT_CONNECTED);
    },
    jiraBoards: {},
    jiraLogins: { view: async () => ({ ...CLI_LOGIN, tokenSet: false }) },
  } as unknown as Parameters<typeof createPanelRoutes>[0]['panels'];

  const response = await mountRoutes('/api', createPanelRoutes({ panels })).fetch(
    new Request('http://127.0.0.1:3141/api/jira/connection'),
  );

  expect(await response.json()).toEqual({
    connected: false,
    error: JIRA_NOT_CONNECTED,
    login: { ...CLI_LOGIN, tokenSet: false },
  });
});

test('a login saved here answers with the connection, and never with its token', async () => {
  const saved: unknown[] = [];
  const { view } = memoryJira(createDemoJira().rest, settingsFixture.settings);

  const panels = {
    jira: () => view,
    jiraBoards: {},
    jiraLogins: {
      view: async () => ({ ...CLI_LOGIN, tokenSet: true }),
      save: async (input: unknown) => void saved.push(input),
    },
  } as unknown as Parameters<typeof createPanelRoutes>[0]['panels'];

  const app = mountRoutes('/api', createPanelRoutes({ panels }));

  const post = (body: object) =>
    get(app, '/jira/connection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const answer = await (await post({ ...CLI_LOGIN, token: 'fixture-secret' })).text();

  expect(JSON.parse(answer)).toMatchObject({ connected: true, login: { tokenSet: true } });
  expect(answer).not.toContain('fixture-secret');
  expect((await post({ ...CLI_LOGIN, url: 'http://example.com' })).status).toBe(400);
  expect(saved).toEqual([{ ...CLI_LOGIN, token: 'fixture-secret' }]);
});

test('a description saved from its page reads back, and one Jira changed meanwhile is refused', async () => {
  const app = routes();

  const read = async () =>
    (await (await get(app, '/jira/issues/GEL-77')).json()) as {
      description: string;
      descriptionEditable: boolean;
    };

  const save = (body: unknown) =>
    get(app, '/jira/issues/GEL-77/description', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  const before = await read();

  expect(before.descriptionEditable).toBe(true);
  expect((await save({ body: 'Ship it **today**', base: before.description })).status).toBe(200);
  expect((await read()).description).toBe('Ship it **today**');
  expect((await save({ body: 'Mine', base: before.description })).status).toBe(409);
  expect((await save({ body: 'x'.repeat(32_001), base: 'Ship it **today**' })).status).toBe(400);
  expect((await save({ body: before.description, base: 'Ship it **today**' })).status).toBe(200);
});

test('an attachment image is served by id, and anything else is not found', async () => {
  const asked: string[] = [];

  const panels = {
    jira: () => ({
      attachment: async (id: string) => {
        asked.push(id);

        if (id !== '10010') throw new JiraError(JIRA_READ_FAILED);

        return { body: new Uint8Array([1, 2]).buffer, type: 'image/png' };
      },
    }),
    jiraBoards: {},
    jiraLogins: { view: async () => ({ ...CLI_LOGIN, tokenSet: false }) },
  } as unknown as Parameters<typeof createPanelRoutes>[0]['panels'];

  const app = mountRoutes('/api', createPanelRoutes({ panels }));
  const image = await get(app, '/jira/attachments/10010');

  expect(image.status).toBe(200);
  expect(image.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await image.arrayBuffer())).toEqual(new Uint8Array([1, 2]));
  expect((await get(app, '/jira/attachments/10011')).status).toBe(404);
  expect((await get(app, '/jira/attachments/shot.png')).status).toBe(404);
  expect((await get(app, `/jira/attachments/${'1'.repeat(21)}`)).status).toBe(404);
  expect(asked).toEqual(['10010', '10011']);
});
