import { expect, test } from 'bun:test';

import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import * as z from 'zod/mini';

import { JiraReadFailure } from './jira';
import { createJiraPanel, createJiraRest, JiraNotFound } from './panel';
import type { JiraRest } from './panel';

const SITE = 'https://example.atlassian.net';

const user = (id: string, name: string) => ({
  accountId: id,
  displayName: name,
  avatarUrls: { '48x48': `https://avatar-management.atl-paas.net/${id}.png` },
});

const issue = (key: string, assignee?: ReturnType<typeof user>) => ({
  key,
  fields: {
    summary: `Summary ${key}`,
    status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
    priority: { name: 'High' },
    issuetype: { name: 'Story' },
    assignee: assignee ?? null,
    updated: '2026-10-20T10:00:00.000-0400',
  },
});

const fake = (
  respond: (path: string, body: unknown) => unknown,
  board: JiraBoard = DEFAULT_JIRA_BOARD,
) => {
  const calls: { path: string; method?: string; body?: unknown }[] = [];

  const rest: JiraRest = {
    site: SITE,
    avatar: async () => ({ body: new ArrayBuffer(0), type: 'image/png' }),
    attachment: async () => ({ body: new ArrayBuffer(0), type: 'image/png' }),
    request: async (path, options = {}) => {
      calls.push({ path, method: options.method, body: options.body });

      return respond(path, options.body);
    },
  };

  return { calls, panel: createJiraPanel(rest, async () => board) };
};

test('the board marks the owner’s issues and links each to the site', async () => {
  const { calls, panel } = fake((path) =>
    path === '/myself'
      ? user('me', 'Chell')
      : {
          issues: [
            issue('PROJ-1', user('me', 'Chell')),
            {
              ...issue('PROJ-2', user('caroline', 'Caroline')),
              fields: {
                ...issue('PROJ-2', user('caroline', 'Caroline')).fields,
                status: { name: 'Odd', statusCategory: { key: 'later' } },
              },
            },
            issue('bad'),
          ],
        },
  );

  const board = await panel.board();

  expect(board.map((item) => [item.key, item.mine, item.assignee?.name])).toEqual([
    ['PROJ-1', true, 'Chell'],
    ['PROJ-2', false, 'Caroline'],
  ]);
  expect(board.map((item) => [item.status, item.statusCategory])).toEqual([
    ['In Progress', 'indeterminate'],
    ['Odd', undefined],
  ]);
  expect(board[0]?.url).toBe(`${SITE}/browse/PROJ-1`);
  expect(board[0]?.assignee?.avatar).toBe('https://avatar-management.atl-paas.net/me.png');
  expect(calls.find((call) => call.path === '/search/jql')?.body).toMatchObject({
    maxResults: 100,
  });
});

test('the board follows Jira’s pages past the first hundred issues', async () => {
  const { calls, panel } = fake((path, body) => {
    if (path === '/myself') return user('me', 'Chell');

    return z.object({ nextPageToken: z.literal('page-2') }).safeParse(body).success
      ? { issues: [issue('PROJ-101', user('me', 'Chell'))], isLast: true }
      : { issues: [issue('PROJ-1')], nextPageToken: 'page-2' };
  });

  const board = await panel.board();

  expect(board.map((item) => [item.key, item.mine])).toEqual([
    ['PROJ-1', false],
    ['PROJ-101', true],
  ]);
  expect(calls.filter((call) => call.path === '/search/jql')).toHaveLength(2);
});

test('search escapes text for JQL and jumps to keys', async () => {
  const { calls, panel } = fake(() => ({ issues: [] }));

  await panel.search(String.raw`say "hi" \ there`);
  await panel.search('proj-12');
  expect(calls.map((call) => (call.body as { jql: string }).jql)).toEqual([
    String.raw`project = PROJ AND text ~ "say \"hi\" \\ there" ORDER BY updated DESC`,
    'key = PROJ-12',
  ]);
  expect(() => panel.search('')).toThrow('Search for a key');
});

test("the board and search read the configured board's projects and lanes", async () => {
  const board: JiraBoard = {
    name: 'Platform Ops',
    projectKeys: ['TEST', 'CORE'],
    columns: [
      { name: 'To Do', statuses: [{ id: '1', name: 'To Do' }] },
      { name: 'In Progress', statuses: [{ id: '3', name: 'In Progress' }] },
      { name: 'Done', statuses: [{ id: '5', name: 'Done' }] },
    ],
    stages: { 1: 'new', 3: 'building', 5: 'done' },
  };

  const { calls, panel } = fake(
    (path) => (path === '/myself' ? user('me', 'Chell') : { issues: [] }),
    board,
  );

  await panel.board();
  await panel.search('webhooks');
  expect(
    calls.flatMap((call) =>
      call.path === '/search/jql' ? [(call.body as { jql: string }).jql] : [],
    ),
  ).toEqual([
    'project IN (TEST, CORE) AND status IN ("To Do", "In Progress", "Done") AND issuetype != Epic AND issuetype NOT IN subTaskIssueTypes() ORDER BY rank',
    'project IN (TEST, CORE) AND text ~ "webhooks" ORDER BY updated DESC',
  ]);
});

test('the board asks for each sub-task’s parent and each issue’s sub-tasks to count', async () => {
  const { calls, panel } = fake((path) =>
    path === '/myself' ? user('me', 'Chell') : { issues: [] },
  );

  await panel.board();
  expect(calls.find((call) => call.path === '/search/jql')?.body).toMatchObject({
    fields: expect.arrayContaining(['parent', 'subtasks']),
  });
});

const subtask = (key: string, assignee?: ReturnType<typeof user>) => ({
  ...issue(key, assignee),
  fields: {
    ...issue(key, assignee).fields,
    issuetype: { name: 'Sub-task', subtask: true },
    parent: { key: 'PROJ-1', fields: { summary: 'Parent', status: { name: 'To Do' } } },
  },
});

test('the board’s sub-tasks come from a query of their own, each with its parent', async () => {
  const { calls, panel } = fake((path) =>
    path === '/myself'
      ? user('me', 'Chell')
      : { issues: [subtask('PROJ-2', user('me', 'Chell')), issue('PROJ-3')] },
  );

  const subtasks = await panel.subtasks();

  expect(subtasks.map((item) => [item.key, item.mine, item.parent?.key])).toEqual([
    ['PROJ-2', true, 'PROJ-1'],
  ]);
  expect(calls.find((call) => call.path === '/search/jql')?.body).toMatchObject({
    jql: 'project = PROJ AND status IN ("To Do", "In Progress", "In Review", "Done") AND issuetype IN subTaskIssueTypes() ORDER BY rank',
  });
});

test('a Jira that refuses the sub-task query has none, while other failures still fail', async () => {
  const answering = (status: number) =>
    createJiraPanel(
      createJiraRest({
        login: { url: SITE, email: 'chell@example.com', token: 'secret' },
        fetch: Object.assign(
          async (input: string | URL | Request) =>
            (typeof input === 'string'
              ? input
              : input instanceof URL
                ? input.href
                : input.url
            ).endsWith('/myself')
              ? Response.json(user('me', 'Chell'))
              : Response.json(
                  { errorMessages: ['The issue type function is not available.'] },
                  { status },
                ),
          { preconnect: () => {} },
        ),
      }),
      async () => DEFAULT_JIRA_BOARD,
    );

  expect(await answering(400).subtasks()).toEqual([]);
  await expect(answering(500).subtasks()).rejects.toThrow('Jira read failed');
});

test('an issue reads its description, people and comments as Markdown', async () => {
  const doc = (text: string) => ({
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });

  const { panel } = fake((path) =>
    path === '/myself'
      ? user('me', 'Chell')
      : {
          ...issue('PROJ-3', user('caroline', 'Caroline')),
          fields: {
            ...issue('PROJ-3', user('caroline', 'Caroline')).fields,
            reporter: user('cave', 'Cave'),
            description: doc('Ship it'),
            labels: ['web', 3],
            subtasks: [issue('PROJ-4')],
            comment: {
              comments: [
                {
                  id: '7',
                  author: user('doug', 'Doug'),
                  body: doc('Looks good'),
                  created: 'now',
                },
              ],
            },
          },
        },
  );

  expect(await panel.issue('PROJ-3')).toMatchObject({
    description: 'Ship it',
    reporter: { accountId: 'cave', name: 'Cave' },
    labels: ['web'],
    subtasks: [
      {
        key: 'PROJ-4',
        summary: 'Summary PROJ-4',
        status: 'In Progress',
        statusCategory: 'indeterminate',
      },
    ],
    viewer: 'me',
    comments: [{ id: '7', author: { name: 'Doug' }, body: 'Looks good', created: 'now' }],
  });
});

const described = (description: unknown, editable = true) => ({
  ...issue('PROJ-8'),
  fields: { ...issue('PROJ-8').fields, description },
  ...(editable ? { editmeta: { fields: { description: { required: false } } } } : {}),
});

const words = (value: string) => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
});

test('an issue says whether the owner can edit its description, and why not', async () => {
  const image = {
    type: 'doc',
    version: 1,
    content: [{ type: 'mediaSingle', content: [{ type: 'media', attrs: { id: 'a' } }] }],
  };

  const open = async (answer: unknown) => {
    const { calls, panel } = fake((path) => (path === '/myself' ? user('me', 'Chell') : answer));

    return { issue: await panel.issue('PROJ-8'), calls };
  };

  const editable = await open(described(words('Ship it')));

  expect(editable.issue).toMatchObject({ descriptionEditable: true });
  expect((await open(described(image))).issue.descriptionLocked).toBe(
    "Visor can't edit this description without losing its images and attachments.",
  );
  expect((await open(described(words('Ship it'), false))).issue).toMatchObject({
    descriptionEditable: false,
  });
  expect(editable.calls[0]?.path).toEndWith('&expand=editmeta');
});

test('an issue opened again soon asks Jira once, and afresh after a change to it', async () => {
  const { calls, panel } = fake((path) =>
    path === '/myself' ? user('me', 'Chell') : described(words('Ship it')),
  );

  const issueReads = () => calls.filter((call) => call.path.includes('expand=editmeta')).length;

  await panel.issue('PROJ-8');
  await panel.issue('PROJ-8');
  expect(issueReads()).toBe(1);

  await panel.comment('PROJ-8', 'Shipped.');
  await panel.issue('PROJ-8');
  expect(issueReads()).toBe(2);
});

test('a description saves as an Atlassian document only over the one the owner started from', async () => {
  let current: unknown = described(words('Ship it'));
  const { calls, panel } = fake((path) => (path.startsWith('/issue/PROJ-8?') ? current : {}));

  await panel.describe('PROJ-8', { body: 'Ship it **today**', base: 'Ship it' });
  expect(calls.map((call) => call.path)).toEqual([
    '/issue/PROJ-8?fields=description,attachment&expand=editmeta',
    '/issue/PROJ-8',
  ]);
  expect(calls[1]).toMatchObject({
    method: 'PUT',
    body: {
      fields: {
        description: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{}, { marks: [{ type: 'strong' }] }] }],
        },
      },
    },
  });

  await panel.describe('PROJ-8', { body: '', base: 'Ship it' });
  expect(calls.at(-1)?.body).toEqual({ fields: { description: null } });

  const refusals: [unknown, string][] = [
    [described(words('Changed in Jira')), 'The description changed in Jira since you started'],
    [described({ ...words(''), content: [{ type: 'panel', content: [] }] }), 'losing its panels'],
    [described(words('Ship it'), false), "Jira doesn't let you edit this description."],
  ];

  for (const [answer, reason] of refusals) {
    current = answer;
    calls.length = 0;
    await expect(panel.describe('PROJ-8', { body: 'Mine', base: 'Ship it' })).rejects.toThrow(
      reason,
    );
    expect(calls.map((call) => call.method)).toEqual([undefined]);
  }
});

test('an image in a description reads from its attachment and saves back as Jira has it now', async () => {
  const media = {
    type: 'mediaSingle',
    attrs: { layout: 'center' },
    content: [
      { type: 'media', attrs: { id: 'uuid-1', type: 'file', collection: '', alt: 'shot.png' } },
    ],
  };

  const issue8 = described({ ...words('Look'), content: [...words('Look').content, media] });

  const current = {
    ...issue8,
    fields: {
      ...issue8.fields,
      attachment: [{ id: '10010', filename: 'shot.png', mimeType: 'image/png' }],
    },
  };

  const { calls, panel } = fake((path) => (path === '/myself' ? user('me', 'Chell') : current));
  const issue = await panel.issue('PROJ-8');
  const base = 'Look\n\n![shot.png](/api/jira/attachments/10010)';

  expect(calls[0]?.path).toContain(',attachment,');
  expect(issue).toMatchObject({ description: base, descriptionEditable: true });
  expect(issue.descriptionLocked).toBeUndefined();

  calls.length = 0;
  await panel.describe('PROJ-8', { body: `${base}\n\nLater`, base });
  expect(calls[1]?.body).toEqual({
    fields: {
      description: {
        type: 'doc',
        version: 1,
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Look' }] },
          media,
          { type: 'paragraph', content: [{ type: 'text', text: 'Later' }] },
        ],
      },
    },
  });
});

test('comments post an Atlassian document and users come from the issue', async () => {
  const { calls, panel } = fake((path) =>
    path.startsWith('/user/') ? [user('cave', 'Cave'), {}] : {},
  );

  await panel.comment('PROJ-5', 'Hi [@Cave](mention:cave)');
  expect(calls[0]).toMatchObject({
    path: '/issue/PROJ-5/comment',
    method: 'POST',
    body: { body: { type: 'doc', content: [{ type: 'paragraph' }] } },
  });
  expect(await panel.users('PROJ-5', 'ma')).toEqual([
    { accountId: 'cave', name: 'Cave', avatar: 'https://avatar-management.atl-paas.net/cave.png' },
  ]);
  expect(calls[1]?.path).toBe('/user/assignable/search?issueKey=PROJ-5&query=ma&maxResults=8');
});

test('the owner moves and assigns an issue through its workflow', async () => {
  const { calls, panel } = fake((path, body) =>
    path.endsWith('/transitions') && body === undefined
      ? {
          transitions: [
            { id: '31', name: 'Ready for review', to: { name: 'In Review' } },
            { id: '', name: 'Broken', to: { name: 'Nowhere' } },
          ],
        }
      : {},
  );

  expect(await panel.transitions('PROJ-6')).toEqual([
    { id: '31', name: 'Ready for review', status: 'In Review' },
  ]);
  await panel.transition('PROJ-6', '31');
  await panel.assign('PROJ-6', 'caroline');
  await panel.assign('PROJ-6', null);
  expect(calls.slice(1)).toEqual([
    { path: '/issue/PROJ-6/transitions', method: 'POST', body: { transition: { id: '31' } } },
    { path: '/issue/PROJ-6/assignee', method: 'PUT', body: { accountId: 'caroline' } },
    { path: '/issue/PROJ-6/assignee', method: 'PUT', body: { accountId: null } },
  ]);
});

test('a new title and a new ticket reach Jira as fields', async () => {
  const { calls, panel } = fake((path) => (path === '/issue' ? { key: 'PROJ-9' } : {}));

  await panel.rename('PROJ-6', 'Blank page');

  const made = { type: 'Sub-task', project: 'PROJ', parent: 'PROJ-6', summary: 'Test it' };

  expect(await panel.create({ ...made, body: 'Twice.' })).toBe('PROJ-9');
  expect(calls).toMatchObject([
    { path: '/issue/PROJ-6', method: 'PUT', body: { fields: { summary: 'Blank page' } } },
    {
      path: '/issue',
      method: 'POST',
      body: {
        fields: {
          project: { key: 'PROJ' },
          issuetype: { name: 'Sub-task' },
          parent: { key: 'PROJ-6' },
          summary: 'Test it',
          description: { type: 'doc' },
        },
      },
    },
  ]);
});

test('a refused move or assignee says why in Jira’s words, and a refused read does not', async () => {
  const answers: Response[] = [
    Response.json(
      { errorMessages: ['You must fill in Resolution.'], errors: { assignee: 'Not assignable.' } },
      { status: 400 },
    ),
    Response.json({ errors: { assignee: 'User cannot be assigned issues.' } }, { status: 400 }),
    new Response('not json', { status: 400 }),
    Response.json({ errorMessages: ['Issue is secret.'] }, { status: 403 }),
  ];

  const rest = createJiraRest({
    login: { url: SITE, email: 'owner@example.com', token: 'secret' },
    fetch: Object.assign(async () => answers.shift() ?? Response.json({}), {
      preconnect: () => {},
    }),
  });

  const panel = createJiraPanel(rest, async () => DEFAULT_JIRA_BOARD);

  await expect(panel.transition('PROJ-7', '31')).rejects.toThrow(
    'Jira said no: You must fill in Resolution. Not assignable.',
  );
  await expect(panel.assign('PROJ-7', 'person-1')).rejects.toThrow(
    'Jira said no: User cannot be assigned issues.',
  );
  await expect(panel.transition('PROJ-7', '31')).rejects.toThrow(
    "Jira didn't accept that status change. Check the issue's workflow.",
  );
  await expect(panel.transitions('PROJ-7')).rejects.toThrow('Jira read failed.');
});

test('the REST client signs Jira requests and keeps credentials off other hosts', async () => {
  const requests: { url: string; authorization?: string }[] = [];

  const rest = createJiraRest({
    login: { url: SITE, email: 'chell@example.com', token: 'secret' },
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      requests.push({
        url,
        authorization: headers.get('authorization') ?? undefined,
      });

      return url.endsWith('.png')
        ? new Response(new Uint8Array([1]), { headers: { 'content-type': 'image/png' } })
        : Response.json({ accountId: 'me' });
    }) as typeof fetch,
  });

  expect(await rest.request('/myself')).toEqual({ accountId: 'me' });
  await rest.avatar('https://avatar-management.atl-paas.net/me.png');
  await rest.avatar(`${SITE}/avatar/me.png`);
  await expect(rest.avatar('https://evil.example/me.png')).rejects.toThrow('isn’t allowed');
  expect(requests).toEqual([
    {
      url: `${SITE}/rest/api/3/myself`,
      authorization: `Basic ${btoa('chell@example.com:secret')}`,
    },
    { url: 'https://avatar-management.atl-paas.net/me.png', authorization: undefined },
    { url: `${SITE}/avatar/me.png`, authorization: `Basic ${btoa('chell@example.com:secret')}` },
  ]);
});

test('an avatar past the size cap is refused before or while it streams, not after', async () => {
  const chunk = new Uint8Array(64 * 1024);
  let pulled = 0;
  let cancelled = false;

  const body = () =>
    new ReadableStream<Uint8Array>({
      pull: (controller) => {
        pulled += 1;

        if (pulled > 64) controller.close();
        else controller.enqueue(chunk);
      },
      cancel: () => {
        cancelled = true;
      },
    });

  let headers: Record<string, string> = {};

  const rest = createJiraRest({
    login: { url: SITE, email: 'chell@example.com', token: 'secret' },
    fetch: (async (_input: string | URL | Request) =>
      new Response(body(), {
        headers: { 'content-type': 'image/png', ...headers },
      })) as typeof fetch,
  });

  headers = { 'content-length': String(4 * 1024 * 1024) };
  await expect(rest.avatar(`${SITE}/avatar/me.png`)).rejects.toThrow('Jira read failed');
  expect(pulled).toBeLessThanOrEqual(1);

  pulled = 0;
  headers = {};
  await expect(rest.avatar(`${SITE}/avatar/me.png`)).rejects.toThrow('Jira read failed');
  expect(pulled).toBeLessThan(16);
  expect(cancelled).toBe(true);
});

test('an attachment loads from Jira with its credentials, and only as a raster image', async () => {
  const requests: { url: string; authorization?: string }[] = [];
  let type = 'image/png';

  const rest = createJiraRest({
    login: { url: SITE, email: 'chell@example.com', token: 'secret' },
    fetch: (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

      requests.push({
        url,
        authorization: new Headers(init?.headers).get('authorization') ?? undefined,
      });

      return new Response(new Uint8Array([1]), { headers: { 'content-type': type } });
    }) as typeof fetch,
  });

  expect(await rest.attachment('10010')).toMatchObject({ type: 'image/png' });
  await expect(rest.attachment('../myself')).rejects.toThrow('isn’t one Jira names');
  type = 'image/svg+xml';
  await expect(rest.attachment('10011')).rejects.toThrow('Jira read failed');
  expect(requests).toEqual([
    {
      url: `${SITE}/rest/api/3/attachment/content/10010?redirect=false`,
      authorization: `Basic ${btoa('chell@example.com:secret')}`,
    },
    {
      url: `${SITE}/rest/api/3/attachment/content/10011?redirect=false`,
      authorization: `Basic ${btoa('chell@example.com:secret')}`,
    },
  ]);
});

test('assign and transition reconcile written issue IDs on subsequent JQL searches', async () => {
  const { calls, panel } = fake((path) => {
    if (path === '/myself') return user('me', 'Chell');

    if (path === '/search/jql') {
      return {
        issues: [
          { id: '10042', ...issue('PROJ-1', user('me', 'Chell')) },
          { id: '10043', ...issue('PROJ-2') },
        ],
      };
    }

    return {};
  });

  await panel.board();
  expect(calls.find((call) => call.path === '/search/jql')?.body).not.toHaveProperty(
    'reconcileIssues',
  );

  await panel.assign('PROJ-2', 'me');
  await panel.transition('PROJ-1', '31');
  calls.length = 0;

  await panel.assigned(DEFAULT_JIRA_BOARD);
  expect(calls.find((call) => call.path === '/search/jql')?.body).toMatchObject({
    jql: 'project = PROJ AND assignee = currentUser() AND status = "In Progress" ORDER BY updated DESC',
    fields: ['summary', 'description', 'issuetype'],
    reconcileIssues: [10_043, 10_042],
  });
});

test('assignedIssue checks a single issue directly against the board and viewer', async () => {
  const jiraBoard: JiraBoard = {
    id: 1,
    name: 'Sprint',
    projectKeys: ['TEST'],
    columns: [
      { name: 'To Do', statuses: [{ id: '10', name: 'To Do' }] },
      { name: 'Developing', statuses: [{ id: '20', name: 'Developing' }] },
    ],
    stages: { 10: 'new', 20: 'building' },
  };

  let response: unknown = {
    id: '20001',
    key: 'TEST-5',
    fields: {
      summary: 'Direct lookup',
      description: 'Fresh body',
      issuetype: { name: 'Story', subtask: false },
      status: { id: '20', name: 'Developing' },
      assignee: user('me', 'Chell'),
    },
  };

  const { calls, panel } = fake((path) => {
    if (path === '/myself') return user('me', 'Chell');

    if (path.startsWith('/issue/TEST-404?')) throw new JiraNotFound('missing');

    return response;
  }, jiraBoard);

  expect(await panel.assignedIssue('TEST-5', jiraBoard)).toEqual({
    key: 'TEST-5',
    summary: 'Direct lookup',
    description: 'Fresh body',
  });
  expect(calls.some((call) => call.path === '/search/jql')).toBe(false);

  expect(await panel.assignedIssue('TEST-404', jiraBoard)).toBeUndefined();

  response = {
    ...(response as object),
    fields: {
      ...(response as { fields: object }).fields,
      status: { id: '10', name: 'To Do' },
    },
  };
  expect(await panel.assignedIssue('TEST-5', jiraBoard)).toBeUndefined();
});

test('REST intake wraps timeouts as slow and other failures as rest errors', async () => {
  const timeout = new DOMException('timed out', 'TimeoutError');

  const slowRest = createJiraRest({
    login: { url: SITE, email: 'chell@example.com', token: 'secret' },
    fetch: (async () => {
      throw timeout;
    }) as unknown as typeof fetch,
  });

  const slowPanel = createJiraPanel(slowRest, async () => DEFAULT_JIRA_BOARD);

  expect(
    await slowPanel.assigned(DEFAULT_JIRA_BOARD).catch((error: unknown) => error),
  ).toMatchObject({
    name: JiraReadFailure.name,
    kind: 'slow',
  });

  const broken = fake(() => {
    throw new Error('offline');
  });

  expect(
    await broken.panel.assigned(DEFAULT_JIRA_BOARD).catch((error: unknown) => error),
  ).toMatchObject({
    name: JiraReadFailure.name,
    kind: 'rest',
  });

  const idleBoard: JiraBoard = { ...DEFAULT_JIRA_BOARD, stages: { 1: 'new', 4: 'done' } };
  const idle = fake(() => ({ issues: [] }));

  expect(await idle.panel.assigned(idleBoard)).toEqual([]);
  expect(idle.calls).toHaveLength(0);
});
