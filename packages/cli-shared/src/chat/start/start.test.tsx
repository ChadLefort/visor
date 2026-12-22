import { afterEach, expect, test } from 'bun:test';

import type { GithubPull } from '@visor/shared/github/github';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import type { Project } from '@visor/shared/projects/projects';

import { conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { event, EVENTS } from '../planning/event.fixture';
import { openChat } from '../screen/chat-driver.fixture';
import { readChatPlace } from './place';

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

const newChat = async (projects: Project[] = [site], answers: Record<string, unknown> = {}) => {
  chat = await openChat(
    conversationFixture(),
    {
      '/api/repositories/worktrees': [
        { path: '/work/site.worktrees/portal', branch: 'PROJ-1-portal', ticket: 'PROJ-1' },
      ],
      '/api/github/pulls': { login: 'chell', authored: [pull], reviewing: [] },
      '/api/jira/issues/suggestions': [issue],
      '/api/folders': [{ path: '/home/chell/notes', label: '~/notes' }],
      '/api/folders/check': { path: '/home/chell/notes', label: '~/notes' },
      '/api/chats': { key: 'chat-9' },
      ...answers,
    },
    dashboardFixture({ projects }),
  );

  await chat.sees('Reply to Visor');
  await chat.press('ESCAPE');
  await chat.sees('i Write');
  await chat.press(' ');
  await chat.press('n');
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
  const { click, press, type, enter, sees } = opened;

  await press('ESCAPE');
  await sees('NORMAL');
  await press(' ');
  await press('f');
  await type('site');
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
  const { click, sees, type, enter } = opened;

  await click(' ▾');
  await click('No directory');
  await sees('What are you working on today?');
  await click('No directory ▾');
  await click('Choose a directory...');
  await sees('~/notes');
  await type('notes');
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

test("runs in the project's VM, unless this computer is picked", async () => {
  const vm = {
    name: 'site',
    folder: site.path,
    running: true,
    clone: false,
    network: 'allowlist',
    image: 'base',
    desktop: false,
  };

  const opened = await newChat([{ ...site, vm: site.path }], {
    '/api/tools': { vm: true },
    '/api/vms': [vm],
  });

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
