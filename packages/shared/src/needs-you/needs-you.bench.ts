import type { CalendarEvent } from '../calendar/calendar';
import type { HomeCalendarEvent } from '../calendar/calendar-sources';
import type { GithubPull } from '../github/github';
import { withStanding } from '../github/github-stage';
import type { JiraIssue } from '../jira/jira-panel';
import { DELIVERY_BOARD } from '../jira/jira-panel.fixture';
import type { Todo } from '../todos/todo-list';
import { needsYouItems } from './needs-you';
import { calendarNeeds } from './needs-you-calendar';
import type { CalendarNeedsInput } from './needs-you-calendar';

const HOUR = 3_600_000;
const NOW = Date.parse('2026-11-07T15:00:00.000Z');
const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

const pull = (number: number, fields: Partial<GithubPull> = {}): GithubPull =>
  withStanding({
    repository: 'example/storefront',
    number,
    title: `PROJ-${number}: Change ${number}`,
    url: `https://github.com/example/storefront/pull/${number}`,
    author: 'chell',
    draft: false,
    state: 'open',
    branch: `PROJ-${number}-change`,
    base: 'main',
    additions: 10,
    deletions: 4,
    review: number % 3 ? 'approved' : 'changes',
    mergeable: 'mergeable',
    checks: number % 4 ? 'passed' : 'failed',
    labels: [],
    updatedAt: at(-number),
    stage: number % 3 ? 'approved' : 'changes',
    statusLabel: number % 3 ? 'Approved' : 'Changes requested',
    ...fields,
  });

const STATUSES = ['In Progress', 'In Review', 'In QA', 'QA Passed'];

const issue = (number: number): JiraIssue => ({
  key: `PROJ-${number}`,
  summary: `Ticket ${number}`,
  status: STATUSES[number % STATUSES.length] ?? 'In Progress',
  statusCategory: 'indeterminate',
  type: 'Story',
  priority: 'Medium',
  updated: at(-number),
  mine: true,
});

const piEvent = (index: number): CalendarEvent => ({
  id: `event-${uuid(index)}`,
  title: `Meeting ${index}`,
  body: '',
  time: { kind: 'timed', start: at(index * 4 - 6), end: at(index * 4 - 5), timeZone: 'UTC' },
  revision: 0,
  createdAt: at(-240),
  updatedAt: at(-240),
});

const homeEvent = (index: number): HomeCalendarEvent => ({
  id: `calendar.family|event|${index}`,
  calendar: { id: 'calendar.family', name: 'Family' },
  title: `Family ${index}`,
  time: { kind: 'timed', start: at(index * 6 - 3), end: at(index * 6 - 2) },
});

const todo = (index: number): Todo => ({
  id: `todo-${uuid(index)}`,
  revision: 0,
  title: `Todo ${index}`,
  notes: '',
  dueAt: at(index * 3 - 12),
  timeZone: 'UTC',
  createdAt: at(-240),
  updatedAt: at(-240),
});

const calendar: CalendarNeedsInput = {
  sources: {
    events: Array.from({ length: 40 }, (_, index) => piEvent(index)),
    home: Array.from({ length: 28 }, (_, index) => homeEvent(index)),
    google: [],
    reminder: '15m',
  },
  todos: Array.from({ length: 30 }, (_, index) => todo(index)),
  now: NOW,
  timeZone: 'UTC',
};

const authored = Array.from({ length: 12 }, (_, index) => pull(index + 1));

const reviewing = Array.from({ length: 6 }, (_, index) =>
  pull(index + 40, { author: 'sam', review: 'required' }),
);

const input = {
  pulls: { login: 'chell', authored, reviewing },
  issues: Array.from({ length: 16 }, (_, index) => issue(index + 1)),
  board: DELIVERY_BOARD,
  shown: new Set(['PROJ-2', 'PROJ-5']),
  calendar,
};

export const benchmarks: Record<string, () => unknown> = {
  'needs-you: items with calendar': () => needsYouItems(input),
  'needs-you: calendar needs': () => calendarNeeds(calendar),
};
