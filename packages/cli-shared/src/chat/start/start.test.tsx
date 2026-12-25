import { afterEach, expect, test } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import type { GithubPull } from '@visor/shared/github/github';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import type { Project } from '@visor/shared/projects/projects';

import { openChat } from '../app/chat-driver.fixture';
import { conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { event, EVENTS } from '../planning/event.fixture';
import { readChatPlace } from '../sidebar/place';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const launch = await readChatPlace();
const site = { path: '/work/site', name: 'site' };

const pull: GithubPull = {
  repository: 'aperture/site',
  number: 12,
  title: 'Steady the portal gun',
  url: 'https://github.com/aperture/site/pull/12',
  author: 'chell',
  draft: false,
  state: 'open',
  branch: 'PROJ-1-portal',
  base: 'main',
  additions: 1,
  deletions: 1,
  review: 'none',
  mergeable: 'mergeable',
  checks: 'none',
  labels: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
  stage: 'review',
  statusLabel: 'Open',
  standing: 'waiting',
  reviewStanding: 'ready',
};

const issue: JiraIssue = {
  key: 'PROJ-2',
  summary: 'Turret greets the wrong subject',
  status: 'To Do',
  type: 'Task',
  priority: 'Medium',
  updated: '2026-01-01T00:00:00.000Z',
};

const PORTAL = { path: '/work/site.worktrees/portal', branch: 'PROJ-1-portal', ticket: 'PROJ-1' };

const toNewChat = async ({ press, sees }: Awaited<ReturnType<typeof openChat>>) => {
  await sees('Reply to Visor');
  await press('ESCAPE');
  await sees('i Write');
  await press(' ');
  await press('n');
  await sees('enter Start');
};

const toFirstChat = async ({
  press,
  sees,
  gone,
  searchFor,
  enter,
}: Awaited<ReturnType<typeof openChat>>) => {
  await press('p', { ctrl: true });
  await sees('Switch chats');
  await searchFor('Fix the login');
  await gone('Archived chats');
  await enter();
  await sees('Reply to Visor');
};

const newChat = async (projects: Project[] = [site], answers: Record<string, unknown> = {}) => {
  chat = await openChat(
    conversationFixture(),
    {
      '/api/repositories/worktrees': [PORTAL],
      '/api/github/pulls': { login: 'chell', authored: [pull], reviewing: [] },
      '/api/jira/issues/suggestions': [issue],
      '/api/folders': [{ path: '/home/chell/notes', label: '~/notes' }],
      '/api/folders/check': { path: '/home/chell/notes', label: '~/notes' },
      '/api/chats': { key: 'chat-9' },
      ...answers,
    },
    dashboardFixture({ projects }),
  );

  await toNewChat(chat);
  await chat.sees(`What should change in ${launch.name}?`);

  return chat;
};

const send = async ({ type, enter, posted }: Awaited<ReturnType<typeof newChat>>) => {
  await type('Look into it');
  await enter();

  return posted('/api/chats');
};

test('a new chat runs in this folder unless told otherwise', async () => {
  const opened = await newChat();

  expect(await send(opened)).toMatchObject({ folder: launch.folder, mode: 'folder' });
});

test('with no model signed in, it says so and signs in before the chat starts', async () => {
  let configured = false;
  let login: object | undefined;

  const opened = await newChat([site], {
    [API_PATHS.availableModels]: () => ({
      models: [],
      runnable: configured ? ['github-copilot/gpt-6-luna'] : [],
      workspace: { path: null, branch: null },
    }),
    [API_PATHS.setupModels]: () => ({
      providers: [
        {
          id: 'github-copilot',
          name: 'GitHub Copilot',
          signIn: 'GitHub',
          apiKey: false,
          configured,
        },
      ],
      models: [],
      login,
    }),
    [`POST ${API_PATHS.startModelLogin}`]: () => {
      configured = true;
      login = { provider: 'github-copilot', method: 'oauth', status: 'done' };

      return login;
    },
  });

  const { type, enter, click, sees, gone, wasPosted } = opened;

  await sees('No model account is signed in. Type /login to sign in.');
  await type('Look into it');
  await enter();
  await sees('Sign in to a model');
  expect(wasPosted('/api/chats')).toBe(false);
  await click('GitHub Copilot');
  await sees('Done');
  await enter();
  await gone('Type /login to sign in.');
  await sees('Look into it');
});

test('clicking the place runs the chat in a new worktree of another project', async () => {
  const opened = await newChat();
  const { click, sees } = opened;

  await click(`${launch.branch ?? launch.name} ▾`);
  await click('site');
  await sees('PROJ-1-portal');
  await click('New worktree');
  await sees('What should change in site?');
  await sees('site, New worktree');

  expect(await send(opened)).toMatchObject({ folder: '/work/site', mode: 'worktree' });
});

test('an existing worktree brings its ticket and pull request', async () => {
  const opened = await newChat();
  const { click, press, searchFor, enter, sees } = opened;

  await press('ESCAPE');
  await sees('NORMAL');
  await press(' ');
  await press('f');
  await searchFor('site');
  await enter();
  await sees('PROJ-1  #12');
  await click('PROJ-1-portal');
  await sees('PROJ-1 +1');
  await press('i');

  expect(await send(opened)).toMatchObject({
    folder: '/work/site',
    mode: 'worktree',
    worktree: '/work/site.worktrees/portal',
    links: { linkedTicket: { key: 'PROJ-1' }, pullRequest: pull.url },
  });
});

test('a chat can run in no directory, or in one whose path is typed', async () => {
  const opened = await newChat();
  const { click, sees, searchFor, enter } = opened;

  await click(' ▾');
  await click('No directory');
  await sees('What are you working on today?');
  await click('No directory ▾');
  await click('Choose a directory...');
  await sees('~/notes');
  await searchFor('notes');
  await enter();
  await sees('What should change in notes?');

  expect(await send(opened)).toMatchObject({ folder: '/home/chell/notes', mode: 'folder' });
});

test('/worktree only works in a project, and /folder takes it back', async () => {
  const opened = await newChat([{ path: launch.repository, name: launch.name }]);
  const { type, enter, sees, gone } = opened;

  await type('/worktree');
  await sees('Start this chat in its own worktree');
  await enter();
  await sees('New worktree ▾');
  await type('/folder');
  await sees('Start this chat in the project directory');
  await enter();
  await gone('New worktree ▾');

  expect(await send(opened)).toMatchObject({ folder: launch.folder, mode: 'folder' });
});

test('links tickets and pull requests to the chat, and takes them off again', async () => {
  const opened = await newChat();
  const { click, press, sees, gone } = opened;

  await click('Link');
  await click('PROJ-2  Turret greets the wrong subject');
  await click('site#12  Steady the portal gun');
  await sees('PROJ-2 +1');
  await click('PROJ-2  Turret greets the wrong subject');
  await gone('PROJ-2 +1');
  await press('ESCAPE');
  await gone('Turret greets');

  const sent = await send(opened);

  expect(sent).toMatchObject({ links: { pullRequest: pull.url } });
  expect(sent).not.toHaveProperty('links.linkedTicket');
});

test('starts from a calendar event', async () => {
  const opened = await newChat([site], EVENTS);
  const { click, press, sees, gone } = opened;

  await click('Link');
  await click(event.title);
  await sees('Linked');
  await press('ESCAPE');
  await gone('Linked');
  await sees(event.title);

  expect(await send(opened)).toMatchObject({ planningSource: { kind: 'event', id: event.id } });
});

const HERE = { vm: null, label: 'This computer' };

const siteVm = {
  vm: site.path,
  label: 'site VM',
  description: 'Works on its own copy of the code',
};

const runsInSite = (mode: 'folder' | 'worktree') => ({
  [withQuery(API_PATHS.chatsRunIn, { folder: site.path, mode })]: {
    vm: site.path,
    choices: [HERE, siteVm],
  },
});

const SITE_RUNS_IN = { ...runsInSite('folder'), ...runsInSite('worktree') };

test("runs in the project's VM, unless this computer is picked", async () => {
  const opened = await newChat([site], SITE_RUNS_IN);
  const { click, sees, gone } = opened;

  await click(' ▾');
  await click('site');
  await sees('PROJ-1-portal');
  await click('In the directory');
  await click('site, In the directory, site VM ▾');
  await sees('Runs in');
  await click('This computer');
  await gone('site VM');

  expect(await send(opened)).toMatchObject({ folder: site.path, vm: null });
});

test('leaves where it runs to the server until one is picked', async () => {
  const opened = await newChat([site], SITE_RUNS_IN);
  const { click, sees } = opened;

  await click(' ▾');
  await click('site');
  await sees('PROJ-1-portal');
  await click('In the directory');
  await sees('site, In the directory, site VM ▾');

  expect(await send(opened)).not.toHaveProperty('vm');
});

test('keeps this computer picked when the chat moves to a new worktree', async () => {
  const opened = await newChat([site], SITE_RUNS_IN);
  const { click, sees, gone } = opened;

  await click(' ▾');
  await click('site');
  await sees('PROJ-1-portal');
  await click('In the directory');
  await click('site, In the directory, site VM ▾');
  await click('This computer');
  await gone('site VM');
  await click('site, In the directory ▾');
  await click('/work/site');
  await sees('PROJ-1-portal');
  await click('New worktree');
  await sees('site, New worktree ▾');

  expect(await send(opened)).toMatchObject({ mode: 'worktree', vm: null });
});

const inPortal = async (answers: Record<string, unknown> = {}) => {
  const opened = await newChat([site], answers);
  const { click, sees, type } = opened;

  await click(' ▾');
  await click('site');
  await click('PROJ-1-portal');
  await sees('PROJ-1 +1');
  await type('Look into it');
  await sees('Look into it');

  return opened;
};

const PORTAL_REQUEST = {
  content: 'Look into it',
  folder: '/work/site',
  mode: 'worktree',
  worktree: PORTAL.path,
  links: { linkedTicket: { key: 'PROJ-1' }, pullRequest: pull.url },
};

test('a message not sent yet keeps its worktree and links while you look at another chat', async () => {
  const opened = await inPortal();
  const { enter, posted, sees } = opened;

  await toFirstChat(opened);
  await toNewChat(opened);
  await sees('Look into it');
  await sees('site, PROJ-1-portal');
  await enter();

  expect(await posted('/api/chats')).toMatchObject(PORTAL_REQUEST);
});

test('a kept message comes back to the terminal with its worktree, and says when that is gone', async () => {
  const first = await inPortal();

  await first.leave();
  chat = await openChat(
    conversationFixture(),
    { '/api/repositories/worktrees': [] },
    dashboardFixture({ projects: [site] }),
  );

  const { click, enter, press, posted, sees, wasPosted } = chat;

  await toNewChat(chat);
  await sees('Look into it');
  await sees('PROJ-1-portal is gone. Choose where this chat runs.');
  await enter();
  await sees('Where Visor edits');
  expect(wasPosted('/api/chats')).toBe(false);
  await click('This folder');
  await sees('Look into it');
  await press('i');
  await enter();

  expect(await posted('/api/chats')).toMatchObject({ folder: launch.folder, mode: 'folder' });
});

test('a refused message gets its worktree back, and asks when another waits for elsewhere', async () => {
  const { promise, resolve } = Promise.withResolvers<Response>();
  const opened = await inPortal({ '/api/chats': () => promise });
  const { enter, posted, sees, type } = opened;

  await enter();
  await posted('/api/chats');
  await toFirstChat(opened);
  await toNewChat(opened);
  await type('Something else');
  await sees('Something else');
  resolve(Response.json({ error: 'No room.' }, { status: 409 }));
  await sees('Look into it');
  await sees('These messages were for chats in different places.');
});

test('a chat that starts while you write in another one leaves you there', async () => {
  const { promise, resolve } = Promise.withResolvers<{ key: string }>();
  const opened = await newChat([site], { '/api/chats': () => promise });
  const { enter, sees, sent, type } = opened;

  await send(opened);
  await toFirstChat(opened);
  await type('Now fix');
  await sees('Now fix');
  resolve({ key: 'chat-9' });
  await sees('Your chat started. Press Ctrl-P');
  await type(' the login');
  await sees('Now fix the login');
  await enter();

  expect(await sent('messages')).toMatchObject({ content: 'Now fix the login' });
});

test('keeps where it runs and its event too, until the chat is started', async () => {
  const opened = await newChat([site], { ...EVENTS, ...SITE_RUNS_IN });

  const { click, sees, gone, press } = opened;

  await click(' ▾');
  await click('site');
  await sees('PROJ-1-portal');
  await click('In the directory');
  await click('site, In the directory, site VM ▾');
  await click('This computer');
  await gone('site VM');
  await click('Link');
  await click(event.title);
  await sees('Linked');
  await press('ESCAPE');
  await gone('Linked');
  await toFirstChat(opened);
  await toNewChat(opened);
  await sees('site, In the directory');

  expect(await send(opened)).toMatchObject({
    folder: site.path,
    vm: null,
    planningSource: { kind: 'event', id: event.id },
  });
});

test('offers a model only once the agent is known', async () => {
  const { press, sees, frame } = await newChat();

  await press('ESCAPE');
  await sees('space Keys');
  await press(' ');
  await sees('Where it runs');
  expect(await frame()).not.toContain('Thinking level');
});

test('space m picks the model a new chat starts with', async () => {
  const { model } = conversationFixture().agent;

  const { press, sees } = await newChat([site], {
    '/api/chat-agent': {
      settings: { provider: model.provider, modelId: model.id, thinkingLevel: 'high' },
    },
    '/api/models/available': { models: [model], workspace: { path: null, branch: null } },
  });

  await sees(model.name);
  await press('ESCAPE');
  await sees('space Keys');
  await press(' ');
  await sees('Thinking level');
  await press('m');
  await sees('Applies to the next request');
});
