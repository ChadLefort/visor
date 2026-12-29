import { afterEach, expect, test } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import type { Todo } from '@visor/shared/todos/todo-list';
import { todoPlace } from '@visor/shared/todos/todo-start';
import { todo as notes } from '@visor/shared/todos/todo.fixture';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { event, eventPath, EVENTS } from '../planning/event.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const issue = (key: string, summary: string, status: string): JiraIssue => ({
  key,
  summary,
  status,
  type: 'Task',
  priority: 'Medium',
  updated: '2026-01-01T00:00:00.000Z',
  mine: true,
  assignee: { accountId: 'chell', name: 'Chell' },
});

const portal = issue('PROJ-1', 'Portal gun misfires', 'In Progress');

const JIRA = {
  '/api/jira/connection': { connected: true },
  '/api/jira/issues/board': [
    portal,
    issue('PROJ-2', 'Companion cube weight', 'In Progress'),
    issue('PROJ-3', 'Cake is a lie', 'Done'),
  ],
  '/api/jira/issues/PROJ-1': {
    ...portal,
    viewer: 'chell',
    description: 'It fires sideways.',
    descriptionEditable: true,
    labels: [],
    subtasks: [],
    comments: [],
  },
  '/api/jira/PROJ-1/start': { key: 'PROJ-1' },
};

const progress = (work: object) => ({ '/api/todos/progress': { items: { [notes.id]: work } } });

const NOT_STARTED = progress({ state: 'not-started' });

const openWork = async (
  answers: Record<string, unknown> = {},
  changes: Partial<Dashboard> = {},
) => {
  chat = await openChat(
    conversationFixture(),
    { '/api/jira/connection': { connected: false }, ...NOT_STARTED, ...answers },
    dashboardFixture({
      todos: [notes],
      projects: [{ path: '/work/site', name: 'site' }],
      ...changes,
    }),
  );

  await chat.sees('Vim keys');
  await chat.press('ESCAPE');
  await chat.sees('i Write');
  await chat.press(' ');
  await chat.press('w');
  await chat.sees('Your tickets and todos');
  await chat.sees('/api/jira/issues/board' in answers ? portal.key : 'Jira is not connected');

  return chat;
};

const answered = (route: string, changes: Partial<Todo>) => ({
  [route]: { ...notes, revision: 1, ...changes },
});

const at = (action: string) => `/api/todos/${notes.id}/${action}`;

const PORTAL_RUNS_IN = withQuery(API_PATHS.chatsRunIn, { ticket: 'PROJ-1', mode: 'worktree' });

const siteVm = { vm: '/work/site', label: 'site VM', description: 'Has the code already' };

const runsIn = (vm: string | null) => ({
  [PORTAL_RUNS_IN]: { vm, choices: [{ vm: null, label: 'This computer' }, siteVm] },
});

test('shows a ticket before starting it, in the VM picked', async () => {
  const { click, press, sees, gone, posted } = await openWork({ ...JIRA, ...runsIn(null) });

  await click('PROJ-1 Portal gun misfires');
  await sees('This computer  r');
  await press('r');
  await click('Has the code already');
  await sees('site VM  r');
  await press('s');

  expect(await posted('/api/jira/PROJ-1/start')).toEqual({ vm: '/work/site' });

  await gone('It fires sideways.');
});

test('a ticket starts where its project runs unless another place is picked', async () => {
  const { click, press, sees, posted } = await openWork({ ...JIRA, ...runsIn('/work/site') });

  await click('PROJ-1 Portal gun misfires');
  await sees('site VM  r');
  await press('s');

  expect(await posted('/api/jira/PROJ-1/start')).toEqual({});
});

const FIRST_START = {
  vm: '/work/site',
  choices: [
    { vm: null, label: 'This computer' },
    { ...siteVm, copies: true },
  ],
  asks: { project: '/work/site', where: false, files: true },
};

const FILES = { [API_PATHS.projectFiles]: { files: [{ path: '.env', picked: true }] } };

test('the first start of a ticket asks which files to copy, and leaving starts nothing', async () => {
  const { click, press, sees, posted, wasPosted } = await openWork({
    ...JIRA,
    ...FILES,
    [PORTAL_RUNS_IN]: FIRST_START,
  });

  await click('PROJ-1 Portal gun misfires');
  await sees('site VM  r');
  await press('s');
  await sees('1 of 1 ticked');
  await press('ESCAPE');
  await sees('Start in Work');
  expect(wasPosted(API_PATHS.setUpProject)).toBe(false);
  expect(wasPosted('/api/jira/PROJ-1/start')).toBe(false);
  await press('s');
  await sees('1 of 1 ticked');
  await press('s');

  expect(await posted(API_PATHS.setUpProject)).toEqual({ path: '/work/site', files: ['.env'] });
  expect(await posted('/api/jira/PROJ-1/start')).toEqual({ vm: '/work/site' });
});

test('leaving a ticket while its start is still being checked starts nothing', async () => {
  const held = Promise.withResolvers<void>();
  const isAsked = Promise.withResolvers<void>();

  const { click, press, sees, wasPosted } = await openWork({
    ...JIRA,
    [PORTAL_RUNS_IN]: FIRST_START,
    [API_PATHS.projectFiles]: async () => {
      isAsked.resolve();
      await held.promise;

      return { files: [] };
    },
  });

  await click('PROJ-1 Portal gun misfires');
  await sees('site VM  r');
  await press('s');
  await isAsked.promise;
  await press('ESCAPE');
  await sees('Your tickets and todos');
  held.resolve();
  await click('PROJ-1 Portal gun misfires');
  await sees('Start in Work');
  expect(wasPosted(API_PATHS.setUpProject)).toBe(false);
  expect(wasPosted('/api/jira/PROJ-1/start')).toBe(false);
});

test('a todo sent to this very Visor asks too', async () => {
  const self = 'https://here.example.test';
  const inSite = { ...notes, project: '/work/site', start: { instance: self } };

  const { click, press, sees, wasPosted } = await openWork(
    {
      ...FILES,
      '/api/link': {
        linked: true,
        self,
        master: self,
        members: [{ url: self, name: 'Here' }],
        sync: { todos: true, calendar: false },
      },
      [API_PATHS.chatsRunIn]: FIRST_START,
    },
    { todos: [inSite] },
  );

  await click(notes.title);
  await sees('Start in site');
  await press('s');
  await sees('1 of 1 ticked');
  expect(wasPosted(at('start'))).toBe(false);
});

test('the first start of a todo asks too, and starts in the VM answered', async () => {
  const inSite = { ...notes, project: '/work/site' };
  const place = withQuery(API_PATHS.chatsRunIn, todoPlace(inSite, undefined));

  const { click, enter, press, sees, posted } = await openWork(
    {
      ...FILES,
      [place]: {
        ...FIRST_START,
        vm: null,
        asks: { project: '/work/site', where: true, files: true },
      },
      [at('start')]: {
        todo: { ...inSite, revision: 1 },
        key: 'chat-9',
        progress: { state: 'in-progress', key: 'chat-9' },
      },
    },
    { todos: [inSite] },
  );

  await click(notes.title);
  await sees('Start in site');
  await press('s');
  await sees('Where should work in site run?');
  await enter();
  await sees('1 of 1 ticked');
  await press('s');

  expect(await posted(API_PATHS.setUpProject)).toEqual({
    path: '/work/site',
    vm: '/work/site',
    files: ['.env'],
  });
  expect(await posted(at('start'))).toEqual({ revision: 0, action: 'run', vm: '/work/site' });
});

test("a ticket doesn't ask where to run without devvm", async () => {
  const { click, sees, frame } = await openWork({
    ...JIRA,
    [PORTAL_RUNS_IN]: { vm: null, choices: [] },
  });

  await click('PROJ-1 Portal gun misfires');
  await sees('Start in Work');
  expect(await frame()).not.toContain('Runs in');
});

test('a ticket with work going opens it, and tab shows the ticket', async () => {
  const { searchFor, type, press, enter, sees, frame, gone } = await openWork(JIRA, {
    tickets: [{ ...chatTicket, key: 'PROJ-1', kind: 'coding', summary: 'Portal gun misfires' }],
  });

  await sees('PROJ-2');
  expect(await frame()).not.toContain('Cake is a lie');
  await searchFor('cake');
  await sees('PROJ-3 Cake is a lie');

  for (const _ of 'cake') await press('BACKSPACE');

  await type('portal');
  await gone('PROJ-2');
  await press('TAB');
  await sees('It fires sideways.');
  expect(await frame()).not.toContain('Start in Work');
  await press('ESCAPE');
  await sees('Your tickets and todos');
  await searchFor('portal');
  await gone('PROJ-2');
  await enter();
  await sees('Opening the chat...');
});

test('says when Jira is not connected, and still lists the todos', async () => {
  const { sees } = await openWork();

  await sees('Jira is not connected. Add your Jira address');
  await sees(notes.title);
});

test('adds a todo from the message box, and keeps the text when it fails', async () => {
  const { click, type, enter, sees, posted, refusePath } = await openWork();

  refusePath('/api/todos', 'The todos are full.');
  await click('Add a todo...');
  await sees('What needs doing?');
  await type('Water the potato');
  await enter();

  expect(await posted('/api/todos')).toMatchObject({ title: 'Water the potato', notes: '' });

  await sees('The todos are full.');
  await sees('New todo');
  await sees('Water the potato');
});

test('marks a todo done, and only deletes one once asked', async () => {
  const { click, press, enter, sees, posted, wasPosted } = await openWork(
    answered(at('complete'), { completedAt: new Date().toISOString() }),
  );

  await click(notes.title);
  await press('x');
  await sees('Delete this todo?');
  await enter();
  await press('c');

  expect(await posted(at('complete'))).toEqual({ revision: 0 });
  expect(wasPosted(at('delete'))).toBe(false);

  await sees('Reopen');
  await press('x');
  await click('Delete todo');

  expect(await posted(at('delete'))).toEqual({ revision: 1 });
});

test('sets a due date, and says when the date is not one', async () => {
  const { click, press, type, enter, sees, posted } = await openWork(
    answered(at('edit'), { dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }),
  );

  await click(notes.title);
  await press('d');
  await sees('Due date for');
  await type('2099-13-40');
  await enter();
  await sees('Choose a valid date, time and time zone.');

  for (const _ of '13-40') await press('BACKSPACE');

  await type('07-14 09:00');
  await enter();

  expect(await posted(at('edit'))).toMatchObject({ revision: 0, title: notes.title });

  await sees('Jul 14, 2099');
  await sees('Repeat');
});

test('starts a todo in the project and workflow picked', async () => {
  const { click, press, sees, gone, posted } = await openWork({
    ...answered(at('edit'), { project: '/work/site' }),
    [at('start')]: {
      todo: { ...notes, revision: 2, project: '/work/site' },
      key: 'chat-9',
      progress: { state: 'in-progress', key: 'chat-9' },
    },
  });

  await click(notes.title);
  await sees('Start chat');
  await press('p');
  await click('/work/site');

  expect(await posted(at('edit'))).toMatchObject({ project: '/work/site' });

  await sees('Start in site');
  await press('s');

  expect(await posted(at('start'))).toEqual({ revision: 1, action: 'run' });

  await gone('Start in site');
});

test("a todo's work on another Visor opens in the browser", async () => {
  const studio = 'https://studio.test';
  const away = { ...notes, start: { instance: studio } };

  const { click, sees, opened } = await openWork(
    {
      '/api/todos/progress/linked': {
        items: { [notes.id]: { state: 'in-progress', key: 'chat-7', on: studio } },
      },
      '/api/instances/status': { online: true },
    },
    { todos: [away] },
  );

  await sees('Working on studio.test');
  await click(notes.title);
  await sees('Opened on studio.test, in your browser.');

  await opened(`${studio}/chat/chat-7`);
});

test('repeats a todo on the days picked, and never on none', async () => {
  const weekly = {
    ...notes,
    dueAt: '2099-07-14T09:00:00.000Z',
    timeZone: 'UTC',
  };

  const { click, press, sees, postedAll } = await openWork(
    { [at('edit')]: weekly },
    { todos: [weekly] },
  );

  await click(notes.title);
  await press('r');
  await click('Weekly');
  await sees('Repeats on');
  await click('Tuesday');
  await sees('Choose at least one day.');
  await click('Friday');

  const edits = await postedAll(at('edit'), 2);

  expect(edits).toMatchObject([
    { repeat: { kind: 'weekly', days: [2] } },
    { repeat: { kind: 'weekly', days: [2, 5] } },
  ]);
});

test('links a calendar event to a todo', async () => {
  const { click, press, sees, posted } = await openWork(EVENTS);

  await click(notes.title);
  await press('l');
  await sees('Link an event');
  await click(event.title);

  expect(await posted(`${eventPath}/edit`)).toMatchObject({
    revision: event.revision,
    links: { todoIds: [notes.id] },
  });
});

test('a refused todo keeps its text while another one is being written', async () => {
  const { promise, resolve } = Promise.withResolvers<Response>();

  const { click, press, type, enter, sees, gone, posted } = await openWork({
    '/api/todos': () => promise,
  });

  await click('Add a todo...');
  await sees('What needs doing?');
  await type('Water the potato');
  await enter();
  await posted('/api/todos');
  await sees('Your tickets and todos');
  await click(notes.title);
  await press('e');
  await sees('Edit todo');
  resolve(Response.json({ error: 'The todos are full.' }, { status: 409 }));
  await sees('The todos are full.');
  await sees('Edit todo');
  await press('c', { ctrl: true });
  await gone('Edit todo');
  await press('ESCAPE');
  await click('Add a todo...');
  await sees('New todo');
  await sees('Water the potato');
});

test('a todo being written on a new chat leaves the chat list its own keys', async () => {
  const waiting = { ...chatTicket, key: 'chat-2', summary: 'Second chat' };

  const { click, press, resize, sees, gone, frame } = await openWork(
    {},
    { chats: [chatTicket, { ...waiting, status: 'approval' }] },
  );

  await press('ESCAPE');
  await gone('Your tickets and todos');
  await press('k', { ctrl: true });
  await press(' ');
  await sees('New chat');
  await press('n');
  await sees('enter Start');
  await resize(120);
  await press('ESCAPE');
  await sees('NORMAL');
  await press(' ');
  await press('w');
  await click('Add a todo...');
  await sees('What needs doing?');
  await press('e', { ctrl: true });
  await sees('enter Open');
  expect(await frame()).not.toContain('ctrl+c Cancel');
  await press('i');
  await sees('ctrl+c Cancel');
});
