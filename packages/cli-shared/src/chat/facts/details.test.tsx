import { afterEach, expect, test } from 'bun:test';

import { currentTheme, useThemeStore } from '@visor/cli-shared/theme/appearance';
import { icons } from '@visor/cli-shared/theme/icons';
import { STAGE_COLORS } from '@visor/shared/appearance/stage-colors';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { GithubPullDetail } from '@visor/shared/github/github';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';
import { todo } from '@visor/shared/todos/todo.fixture';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';

const AT = '2026-12-01T10:00:00.000Z';
const PULL = 'https://github.com/aperture/portals/pull/12';

const pullDetail: GithubPullDetail = {
  pull: {
    repository: 'aperture/portals',
    number: 12,
    title: 'Keep the portal color',
    url: PULL,
    author: 'chell',
    draft: false,
    state: 'open',
    branch: 'color',
    base: 'main',
    additions: 3,
    deletions: 1,
    review: 'changes',
    mergeable: 'mergeable',
    checks: 'failed',
    labels: [],
    updatedAt: AT,
    stage: 'changes',
    statusLabel: 'Changes requested',
    standing: 'attention',
    reviewStanding: 'attention',
  },
  merge: { methods: ['SQUASH'], preferred: 'SQUASH', status: 'blocked', bypass: false, head: 'a' },
  reviewers: [],
  viewer: 'chell',
  body: '',
  labelable: false,
  checks: [
    { name: 'Lint', workflow: 'CI', state: 'passed', runId: 5 },
    { name: 'Unit tests', workflow: 'CI', state: 'failed', runId: 7 },
  ],
  comments: [],
  threads: [],
};

const issue: JiraIssueDetail = {
  key: 'PROJ-1',
  summary: 'Portal color',
  status: 'In Review',
  type: 'Bug',
  priority: 'High',
  updated: AT,
  viewer: 'chell',
  description: '',
  descriptionEditable: true,
  labels: [],
  subtasks: [],
  comments: [],
};

const work = {
  ...chatTicket,
  kind: 'coding',
  description: 'The color resets after a reload. The **turret room** does it too.',
  repository: '/work/portals',
  stages: DEFAULT_WORKFLOW.stages.map(({ id, name }) => ({ id, name })),
  stage: 'implement',
} satisfies ConversationSnapshot['ticket'];

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const openDetails = async (
  changes: Partial<ConversationSnapshot>,
  answers?: Record<string, unknown>,
) => {
  chat = await openChat(conversationFixture(changes), answers);
  await chat.sees('Reply to Visor...');
  await chat.press('d', { ctrl: true });
  await chat.sees('Changes  History');

  return chat;
};

const linked = {
  ticket: {
    ...chatTicket,
    linkedTicket: { key: 'PROJ-1', summary: 'Portal color' },
    pullRequests: [{ number: 12, url: PULL }],
  },
};

const linkedAnswers = {
  '/api/jira/issues/PROJ-1': issue,
  '/api/github/pulls/aperture/portals/12': pullDetail,
};

test("links show where they stand, and a pull request opens in the CLI's own screen", async () => {
  const details = await openDetails(linked, linkedAnswers);

  await details.sees('In Review');
  await details.sees('Changes requested');

  await details.enter();
  await details.opened('/jira/PROJ-1');
  await details.sees('Opened in browser');

  await details.click('portals#12');
  await details.sees('Screen of aperture/portals#12');
  await details.press('ESCAPE');
  await details.sees('Changes requested');
});

test("a status takes its color from the owner's own board", async () => {
  const jiraBoard = {
    name: 'Portals',
    projectKeys: ['PROJ'],
    columns: [{ name: 'Lab', statuses: [{ id: '7', name: 'Turret trial' }] }],
    stages: { 7: 'testing' },
  };

  const details = await openDetails(linked, {
    ...linkedAnswers,
    '/api/jira/issues/PROJ-1': { ...issue, status: 'Turret trial' },
    '/api/settings': { revision: 4, settings: { jiraBoard } },
  });

  await details.sees('Turret trial');
  await details.seesIn(
    currentTheme(useThemeStore.getState().appearance).palette[STAGE_COLORS.testing],
    icons.circleFilled,
  );
});

test('checks list the failed ones first and open their run', async () => {
  const details = await openDetails(linked, linkedAnswers);

  await details.click('Checks');
  await details.sees('Unit tests');
  await details.enter();
  await details.opened('/github/aperture/portals/actions/runs/7');
});

test('the ticket and pull request in the header open too', async () => {
  chat = await openChat(conversationFixture(linked), linkedAnswers);

  await chat.click('PROJ-1');
  await chat.opened('/jira/PROJ-1');
  await chat.click('#12');
  await chat.sees('Screen of aperture/portals#12');
});

test('a description opens in full, and Escape comes back to the panel', async () => {
  const details = await openDetails({ ticket: work });

  await details.click('The color resets after a reload.');
  await details.sees('turret room does it too.');
  await details.press('ESCAPE');
  await details.gone('turret room does it too.');
});

test('a ticket with no description says so', async () => {
  const details = await openDetails({ ticket: { ...work, description: '' } });

  await details.sees('No description provided.');
});

test('stage results stay closed until asked for, then read in full', async () => {
  const details = await openDetails({
    ticket: {
      ...work,
      stages: work.stages.slice(0, 4),
      results: [
        {
          stage: 'research',
          outcome: 'completed',
          summary: 'It lives in state.\n\nThe store never saves it.',
          recordedAt: AT,
        },
      ],
    },
  });

  await details.click('▸ Stage results');
  await details.sees('It lives in state.');
  await details.click('It lives in state.');
  await details.sees('The store never saves it.');
});

test('the checklist above the message box leads to the whole one', async () => {
  chat = await openChat(
    conversationFixture({
      todos: Array.from({ length: 40 }, (_, index) => ({
        id: `t${index}`,
        subject: `Test chamber ${index}`,
        status: 'pending' as const,
      })),
    }),
  );

  await chat.click('34 more in Details');
  await chat.sees('Test chamber 20');
});

test('sections fold with the keyboard and the panel scrolls to its end', async () => {
  const details = await openDetails({
    todos: Array.from({ length: 40 }, (_, index) => ({
      id: `t${index}`,
      subject: `Test chamber ${index}`,
      status: 'pending' as const,
    })),
  });

  await details.sees('Test chamber 20');
  await details.press('g', { shift: true });
  await details.sees('Cache write');
  await details.press('g');
  await details.sees('▾ Checklist');
  await details.enter();
  await details.gone('Test chamber 20');
  await details.sees('▸ Checklist  0 of 40 done');
});

test('a checklist item reads out its details', async () => {
  const details = await openDetails({
    todos: [
      {
        id: 't1',
        subject: 'Read the color back',
        status: 'in_progress',
        detail: 'Wait for the store.\n\nThen paint the portal.',
      },
    ],
  });

  await details.click('Wait for the store.');
  await details.sees('Then paint the portal.');
});

test("artifacts open, Visor's own and Claude's", async () => {
  const details = await openDetails({
    artifacts: [
      {
        id: 'plan',
        title: 'Portal plan',
        kind: 'markdown',
        versions: [2, 1],
        updatedAt: AT,
        bytes: 9,
      },
    ],
    claudeArtifacts: [
      { id: 'map1', title: 'Chamber map', url: 'https://claude.ai/code/artifact/map1' },
    ],
  });

  await details.sees('Document · version 2');
  await details.click('Portal plan');
  await details.opened('/api/tickets/chat-1/artifacts/plan');
  await details.click('Chamber map');
  await details.opened('https://claude.ai/code/artifact/map1');
});

test('a client opens on the phone', async () => {
  const details = await openDetails({
    ticket: {
      ...chatTicket,
      repository: '/work/portals',
      workspace: '/work/portals.worktrees/color',
      branch: 'color',
      services: [{ service: 'web', kind: 'client', origin: 'http://web.localhost' }],
    },
  });

  await details.click('Open on phone');
  expect(await details.sent('phone')).toEqual({ service: 'web' });
});

test("copies a linked ticket's key and link, and a pull request's", async () => {
  const { press, sees, rightClick, click } = await openDetails(linked, {
    ...linkedAnswers,
    '/api/jira/issues/PROJ-1': { ...issue, url: 'https://aperture.atlassian.net/browse/PROJ-1' },
  });

  await sees('In Review');
  await sees('Y Copy link');
  await press('y');
  await sees('Copied PROJ-1');
  await press('Y', { shift: true });
  await sees('Copied https://aperture.atlassian.net/browse/PROJ-1');
  await rightClick('portals#12');
  await click('Copy #12');
  await sees('Copied #12');
  await press('Y', { shift: true });
  await sees(`Copied ${PULL}`);
});

test('a linked todo opens in the terminal, even one the lists no longer carry', async () => {
  const { click, sees } = await openDetails(
    {},
    {
      '/api/planning/chat-1': {
        todos: [{ id: todo.id, title: todo.title, completed: true }],
        events: [],
      },
      [`/api/todos/lookup?ids=${todo.id}`]: { items: [{ ...todo, completedAt: AT }] },
      '/api/todos/progress': { items: { [todo.id]: { state: 'not-started' } } },
    },
  );

  await click(todo.title);
  await sees('Reopen');
});

test('a ticket moves to another project until it has a worktree', async () => {
  const ticket = { ...work, workspace: undefined };

  const projects = [
    { path: '/work/portals', name: 'portals' },
    { path: '/work/turrets', name: 'turrets' },
  ];

  const { showDashboard, click, sees, sent, refuse, show, gone } = await openDetails({ ticket });

  showDashboard(dashboardFixture({ chats: [], tickets: [ticket], projects }));
  refuse('repository', 'It started already.');
  await click('Project ');
  await click('/work/turrets');
  expect(await sent('repository')).toEqual({ path: '/work/turrets' });
  await sees("Couldn't change the project. It started already.");
  show(conversationFixture({ ticket: { ...ticket, workspace: '/work/portals.worktrees/color' } }));
  await sees('Workspace');
  await gone('Change ');
});

test('a chat in a VM names it, and shows its directory as the VM has it', async () => {
  const ticket = {
    ...chatTicket,
    repository: '/work/portals',
    workspace: '/in-vm/work/portals',
    workspaceRuntime: 'vm' as const,
    vm: '/work/portals',
    archivedAt: AT,
  };

  const { sees, gone } = await openDetails({ ticket });

  await sees('portals VM');
  await sees('/work/portals');
  await gone('/in-vm');
});

test('a chat picks where it runs, and which VM, until it has a worktree', async () => {
  const ticket = { ...chatTicket, repository: '/work/portals' };

  const { click, sees, sent, sentAll, show, gone } = await openDetails(
    { ticket },
    {
      '/api/tools': { vm: true },
      '/api/vms': [
        {
          folder: '/work',
          name: 'work',
          clone: false,
          running: true,
          network: 'open',
          image: 'linux',
          desktop: false,
        },
      ],
    },
  );

  await click('Runs in ');
  await click('A Linux VM with its own packages');
  expect(await sent('workspace-runtime')).toEqual({ workspaceRuntime: 'vm' });
  show(conversationFixture({ ticket: { ...ticket, workspaceRuntime: 'vm' } }));
  await click('Its own VM');
  await sees('Made along with its worktree');
  await click('/work');
  expect((await sentAll('workspace-runtime', 2))[1]).toEqual({
    workspaceRuntime: 'vm',
    vm: '/work',
  });
  show(
    conversationFixture({
      ticket: { ...ticket, workspaceRuntime: 'vm', workspace: '/work/portals.worktrees/color' },
    }),
  );
  await gone('Its own VM');
});
