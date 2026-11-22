import type { Dashboard } from '@visor/shared/dashboard';
import type { GithubPull, GithubPulls } from '@visor/shared/github';
import type { JiraIssue } from '@visor/shared/jira-panel';
import { LinkedNowSchema } from '@visor/shared/link';
import type { Ticket } from '@visor/shared/types';
import * as z from 'zod/mini';

import { manyArchivedChats } from '@/web/archive/archived-backend.fixture';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { orchestratorChats } from '@/web/orchestration/runs-data.fixture';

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

/** A cron run that finished cleanly and archived itself. */
export const sidebarArchivedChat: Ticket = {
  ...generalTicket,
  kind: 'chat',
  key: 'chat-archived',
  summary: 'Archived run',
  status: 'waiting',
  origin: 'cron',
  archivedAt: '2026-01-02T00:00:00.000Z',
};

/** The archived chats the page's search asks for: `archived` one, `manyArchived` 120, `crowded`'s. */
export const sidebarArchived = (params: URLSearchParams) => {
  if (params.has('manyArchived')) return manyArchivedChats(sidebarArchivedChat, 120);

  if (params.has('crowded')) return [sidebarCrowdedArchived];

  return params.has('archived') ? [sidebarArchivedChat] : [];
};

/** A Home Assistant meeting ten minutes out and a todo just due, timed from when the page loads. */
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

/** The linked instances as the server sends them, where a ticket carries no kind. */
export const sidebarLinkedNow = z.parse(
  LinkedNowSchema,
  sidebarLinkedItems.map(({ instance, items }) => ({
    instance,
    items: items.map(({ kind: _, ...item }) => item),
  })),
);

const pull = (fields: Partial<GithubPull>): GithubPull => ({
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

// A handoff of each kind, a failing PR, a review request, a PR that only waits and tickets that
// only wait.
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

/** The board's issues the page reads: every handoff with `handoffs`, else one assigned ticket. */
export const sidebarRouteIssues = (params: URLSearchParams) =>
  params.has('handoffs')
    ? sidebarHandoffIssues
    : [issue({ key: 'PROJ-1', summary: 'Assigned Jira fixture', status: 'In Progress' })];

/** A dismissal of a PR row whose PR has since gone, from before the hour a new one is kept. */
export const staleDismissal = {
  key: 'dismiss:pull:example/storefront#99:failing:gone',
  mode: 'dismiss' as const,
  subject: 'pull:example/storefront#99',
  kind: 'pull',
  label: 'storefront#99',
  title: 'A closed fix',
  action: 'Fix checks',
  at: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
};

// All six fit in Needs you's seven rows, the linked instance's approval last.
export const expectedRows = [
  'Approve implementation',
  'Resolve blocker',
  'Waiting for direction',
  'Standup',
  'Project response',
  'Remote approval',
];

/** Two coloured projects, one with two chats running, for Working and the Projects banners. */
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

/**
 * Every kind of sidebar row at its widest: projects with a very long name and with 0, 1 and 12
 * chats running, pinned rows, a Needs you row with a long key, and long snoozed and archived rows.
 */
const sidebarCrowded: Required<Pick<Dashboard, 'projects' | 'chats' | 'pins'>> = {
  projects: [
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
    { path: '/fixture/pinned', name: 'pinned-quilting-pattern-library', icon: 'code' },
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

/** The crowded page's archived chat, which the archived list serves rather than the dashboard. */
const sidebarCrowdedArchived = crowdedChat({
  key: 'chat-crowded-archived',
  summary: `Archived answer about ${LONG}`,
  archivedAt: '2026-01-02T00:00:00.000Z',
});

/** A Jira ticket waiting on approval, with a long project key and a long title. */
const sidebarCrowdedTicket: Ticket = {
  ...generalTicket,
  key: 'MARMALADEX-12345',
  source: 'jira',
  kind: 'coding',
  summary: `Approve the reconciliation plan for ${LONG}`,
  status: 'approval',
};

/**
 * The dashboard the page shows, as its search asks: `empty`, `many`, `archived`, `calendar`, `stale`,
 * `working`, `crowded`.
 */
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

  return {
    ...sidebarRouteDashboard,
    tickets: empty ? [] : [...(crowded ? [sidebarCrowdedTicket] : []), ...tickets],
    chats: empty
      ? []
      : [
          ...(sidebarRouteDashboard.chats ?? []),
          ...working,
          ...(crowded ? sidebarCrowded.chats : []),
          ...(params.has('runs') ? orchestratorChats : []),
        ],
    archivedCount: empty ? 0 : sidebarArchived(params).length,
    ...(params.has('working') ? { projects: sidebarWorkingProjects.projects } : {}),
    ...(crowded ? { projects: sidebarCrowded.projects, pins: sidebarCrowded.pins } : {}),
    ...(params.has('calendar') ? sidebarCalendar(Date.now()) : {}),
    ...(params.has('stale') ? { needDismissals: [staleDismissal] } : {}),
  };
};
