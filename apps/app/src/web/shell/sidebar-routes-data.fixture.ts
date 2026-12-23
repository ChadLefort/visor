import type { Ticket } from '@visor/shared/chats/ticket';
import type { GithubPull, GithubPulls } from '@visor/shared/github/github';
import { withStanding } from '@visor/shared/github/github-stage';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, generalTicket, withSections } from '@visor/shared/home/dashboard.fixture';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import { LinkedItemSchema } from '@visor/shared/link/link';
import type { LinkedNow } from '@visor/shared/link/link';
import * as z from 'zod/mini';

import { manyArchivedChats } from '~/web/archive/archived-backend.fixture';
import { orchestratorChats } from '~/web/orchestration/runs-data.fixture';

export const sidebarRouteDashboard: Dashboard = {
  ...dashboard,
  jira: { ...dashboard.jira, panel: true },
  tickets: [
    {
      ...generalTicket,
      key: 'local-approval',
      summary: 'Approve implementation',
      status: 'approval',
    },
    { ...generalTicket, key: 'local-blocked', summary: 'Resolve blocker', status: 'blocked' },
    { ...generalTicket, key: 'local-waiting', summary: 'Waiting for direction', status: 'waiting' },
    { ...generalTicket, key: 'local-idle', summary: 'Idle ticket', status: 'stopped' },
  ],
  chats: [
    {
      ...generalTicket,
      kind: 'chat',
      key: 'chat-finished',
      summary: 'Standup',
      status: 'waiting',
      unseenCompletion: true,
    },
    {
      ...generalTicket,
      kind: 'chat',
      key: 'chat-project',
      summary: 'Project response',
      repository: '/fixture/project',
      status: 'blocked',
    },
    {
      ...generalTicket,
      kind: 'chat',
      key: 'chat-snoozed',
      summary: 'Snoozed response',
      status: 'blocked',
      snoozedUntil: '2099-01-01T00:00:00.000Z',
    },
  ],
};

export const sidebarArchivedChat: Ticket = {
  ...generalTicket,
  kind: 'chat',
  key: 'chat-archived',
  summary: 'Archived run',
  status: 'waiting',
  origin: 'cron',
  archivedAt: '2026-01-02T00:00:00.000Z',
};

export const sidebarArchived = (params: URLSearchParams) => {
  if (params.has('manyArchived')) return manyArchivedChats(sidebarArchivedChat, 120);

  if (params.has('crowded')) return [sidebarCrowdedArchived];

  return params.has('archived') ? [sidebarArchivedChat] : [];
};

export const sidebarCalendar = (now: number): Pick<Dashboard, 'upcoming' | 'todos'> => ({
  upcoming: {
    events: [],
    home: [
      {
        id: 'calendar.family|dentist|1',
        calendar: { id: 'calendar.family', name: 'Family' },
        title: 'Dentist',
        time: {
          kind: 'timed',
          start: new Date(now + 10 * 60_000).toISOString(),
          end: new Date(now + 70 * 60_000).toISOString(),
        },
      },
    ],
  },
  todos: [
    {
      id: 'todo-12345678-1234-4234-8234-123456789abc',
      revision: 0,
      title: 'Water the plants',
      notes: '',
      dueAt: new Date(now - 2 * 60_000).toISOString(),
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ],
});

export const sidebarLinkedItems = [
  {
    instance: { url: 'https://fixture.invalid', name: 'Linked fixture' },
    items: [
      {
        key: 'remote-approval',
        summary: 'Remote approval',
        kind: 'coding',
        status: 'approval',
        updatedAt: generalTicket.updatedAt,
      },
    ],
  },
];

export const sidebarLinkedNow: LinkedNow = sidebarLinkedItems.map(({ instance, items }) => ({
  instance,
  items: items.map(({ kind: _, ...item }) => z.parse(LinkedItemSchema, item)),
}));

const pull = (fields: Partial<GithubPull>): GithubPull =>
  withStanding({
    repository: 'example/storefront',
    number: 1,
    title: 'Fixture PR',
    url: 'https://github.com/example/storefront/pull/1',
    author: 'owner',
    draft: false,
    state: 'open',
    branch: 'fixture',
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

const issue = (fields: Pick<JiraIssue, 'key' | 'summary' | 'status'>): JiraIssue => ({
  statusCategory: 'indeterminate',
  type: 'Story',
  priority: 'Medium',
  updated: '2026-11-01T12:00:00.000Z',
  mine: true,
  ...fields,
});

export const sidebarHandoffPulls: GithubPulls = {
  login: 'owner',
  authored: [
    pull({ number: 11, branch: 'PROJ-11-merge', title: 'PROJ-11: Ready to merge' }),
    pull({ number: 12, branch: 'PROJ-12-blocked', title: 'PROJ-12: Blocked', checks: 'failed' }),
    pull({ number: 13, branch: 'PROJ-13-qa', title: 'PROJ-13: Approved' }),
    pull({ number: 21, branch: 'flaky-test', title: 'Fix a flaky test', checks: 'failed' }),
    pull({ number: 22, branch: 'docs', title: 'Waiting for review', review: 'required' }),
  ],
  reviewing: [
    pull({
      number: 20,
      author: 'alice',
      branch: 'review',
      title: 'Review fixture',
      review: 'required',
    }),
  ],
};

export const sidebarHandoffIssues = [
  issue({ key: 'PROJ-1', summary: 'Assigned Jira fixture', status: 'In Progress' }),
  issue({ key: 'PROJ-11', summary: 'Merge fixture', status: 'QA Passed' }),
  issue({ key: 'PROJ-12', summary: 'Blocked merge fixture', status: 'QA Passed' }),
  issue({ key: 'PROJ-13', summary: 'QA handoff fixture', status: 'In Review' }),
  issue({ key: 'PROJ-14', summary: 'In QA fixture', status: 'In QA' }),
];

export const sidebarRouteIssues = (params: URLSearchParams) =>
  params.has('handoffs')
    ? sidebarHandoffIssues
    : [issue({ key: 'PROJ-1', summary: 'Assigned Jira fixture', status: 'In Progress' })];

export const expectedRows = [
  'Approve implementation',
  'Resolve blocker',
  'Waiting for direction',
  'Standup',
  'Project response',
  'Remote approval',
];

const sidebarWorkingProjects: Required<Pick<Dashboard, 'projects' | 'chats'>> = {
  projects: [
    { path: '/fixture/bookshop', name: 'bookshop', color: 'blue', icon: 'code' },
    { path: '/fixture/scripts', name: 'scripts', color: 'orange', icon: 'terminal' },
  ],
  chats: [
    {
      ...generalTicket,
      kind: 'chat',
      key: 'chat-roster',
      summary: 'Fix the conflicts on the roster branch',
      repository: '/fixture/bookshop',
      status: 'running',
    },
    {
      ...generalTicket,
      kind: 'chat',
      key: 'chat-rebase',
      summary: 'Update the whole stack and rebase it',
      repository: '/fixture/bookshop',
      status: 'running',
    },
    {
      ...generalTicket,
      kind: 'chat',
      key: 'chat-backups',
      summary: 'Rotate the backup keys on the file server',
      repository: '/fixture/scripts',
      status: 'running',
    },
    {
      ...generalTicket,
      kind: 'chat',
      key: 'chat-screenshots',
      summary: 'Rename screenshots by date',
      repository: '/fixture/scripts',
      status: 'waiting',
    },
  ],
};

const orderedChat = (key: string, summary: string, day: number, repository?: string): Ticket => ({
  ...generalTicket,
  kind: 'chat',
  key,
  summary,
  status: 'waiting',
  createdAt: `2026-02-0${day}T00:00:00.000Z`,
  ...(repository ? { repository } : {}),
});

const sidebarOrdered: Required<Pick<Dashboard, 'projects' | 'chats' | 'tickets'>> = {
  projects: [{ path: '/fixture/bookshop', name: 'bookshop', color: 'blue', icon: 'code' }],
  chats: [
    orderedChat('chat-garden', 'Plan the garden', 4),
    orderedChat('chat-newsletter', 'Draft the newsletter', 3),
    orderedChat('chat-receipts', 'Sort the receipts', 2),
    orderedChat('chat-dentist', 'Book the dentist', 1),
    orderedChat('chat-shelves', 'Measure the shelves', 2, '/fixture/bookshop'),
  ],
  tickets: [
    {
      ...generalTicket,
      key: 'local-catalogue',
      summary: 'Catalogue the returns',
      status: 'stopped',
      repository: '/fixture/bookshop',
      createdAt: '2026-02-01T00:00:00.000Z',
    },
  ],
};

const crowdedChat = (fields: Pick<Ticket, 'key' | 'summary'> & Partial<Ticket>): Ticket => ({
  ...generalTicket,
  kind: 'chat',
  status: 'waiting',
  ...fields,
});

const RUNNING = Array.from({ length: 12 }, (_, index) =>
  crowdedChat({
    key: `chat-lantern-${index}`,
    summary: `Sweep the lantern archive, part ${index + 1}`,
    repository: '/fixture/lantern',
    status: 'running',
  }),
);

const LONG = 'a long run of words that keeps going well past the width of any phone';

const sidebarCrowded: Required<Pick<Dashboard, 'projects' | 'chats' | 'pins'>> = {
  projects: [
    { path: '/fixture/pinned', name: 'pinned-quilting-pattern-library', icon: 'code' },
    {
      path: '/fixture/marmalade',
      name: 'marmalade-orchard-inventory-reconciliation-service-with-a-very-long-name',
      color: 'green',
      icon: 'code',
    },
    { path: '/fixture/kettle', name: 'kettle-and-teapot-catalogue', color: 'blue', icon: 'code' },
    {
      path: '/fixture/lantern',
      name: 'lantern-archive-sweeper',
      color: 'orange',
      icon: 'terminal',
    },
  ],
  pins: [
    { kind: 'project', path: '/fixture/pinned' },
    { kind: 'item', key: 'chat-pinned' },
  ],
  chats: [
    crowdedChat({
      key: 'chat-marmalade',
      summary: `Count the jars in ${LONG}`,
      repository: '/fixture/marmalade',
    }),
    crowdedChat({
      key: 'chat-kettle',
      summary: `Polish the kettles in ${LONG}`,
      repository: '/fixture/kettle',
      status: 'running',
    }),
    ...RUNNING,
    crowdedChat({ key: 'chat-pinned', summary: `Pinned note about ${LONG}` }),
    crowdedChat({
      key: 'chat-crowded-snoozed',
      summary: `Snoozed question about ${LONG}`,
      status: 'blocked',
      snoozedUntil: '2099-01-01T00:00:00.000Z',
    }),
  ],
};

const sidebarCrowdedArchived = crowdedChat({
  key: 'chat-crowded-archived',
  summary: `Archived answer about ${LONG}`,
  archivedAt: '2026-01-02T00:00:00.000Z',
});

const sidebarCrowdedTicket: Ticket = {
  ...generalTicket,
  key: 'MARMALADEX-12345',
  source: 'jira',
  kind: 'coding',
  summary: `Approve the reconciliation plan for ${LONG}`,
  status: 'approval',
};

export const sidebarRoutesData = (params: URLSearchParams) => {
  const empty = params.has('empty');

  const tickets = params.has('many')
    ? Array.from({ length: 30 }, (_, index) => ({
        ...sidebarRouteDashboard.tickets[0],
        key: `local-approval-${index}`,
        summary: `Approval ${index + 1}`,
      }))
    : sidebarRouteDashboard.tickets;

  const working = params.has('working') ? sidebarWorkingProjects.chats : [];
  const crowded = params.has('crowded');
  const ordered = params.has('ordered');

  return withSections({
    ...sidebarRouteDashboard,
    tickets: empty
      ? []
      : [
          ...(crowded ? [sidebarCrowdedTicket] : []),
          ...tickets,
          ...(ordered ? sidebarOrdered.tickets : []),
        ],
    chats: empty
      ? []
      : [
          ...(sidebarRouteDashboard.chats ?? []),
          ...working,
          ...(crowded ? sidebarCrowded.chats : []),
          ...(params.has('runs') ? orchestratorChats : []),
          ...(ordered ? sidebarOrdered.chats : []),
        ],
    archivedCount: empty ? 0 : sidebarArchived(params).length,
    ...(params.has('working') ? { projects: sidebarWorkingProjects.projects } : {}),
    ...(crowded ? { projects: sidebarCrowded.projects, pins: sidebarCrowded.pins } : {}),
    ...(ordered ? { projects: sidebarOrdered.projects } : {}),
    ...(params.has('pinnedReceipts')
      ? { pins: [{ kind: 'item', key: 'chat-receipts' } as const] }
      : {}),
    ...(params.has('pinnedBookshop')
      ? {
          pins: [
            { kind: 'item', key: 'chat-receipts' } as const,
            { kind: 'project', path: '/fixture/bookshop' } as const,
          ],
        }
      : {}),
    ...(params.has('calendar') ? sidebarCalendar(Date.now()) : {}),
    ...(params.has('plain')
      ? { appearance: { theme: 'one-dark', custom: [], background: 'plain' as const } }
      : {}),
  });
};
