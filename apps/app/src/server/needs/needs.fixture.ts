import type { GithubPull, GithubPulls } from '@visor/shared/github/github';
import { withStanding } from '@visor/shared/github/github-stage';
import { emptyDashboard } from '@visor/shared/home/dashboard.fixture';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';
import { DELIVERY_BOARD } from '@visor/shared/jira/jira-panel.fixture';

import type { NeedsDependencies } from './service';

export const pull = (fields: Partial<GithubPull> = {}): GithubPull =>
  withStanding({
    repository: 'example/storefront',
    number: 1,
    title: 'PROJ-1: Fix the checkout',
    url: 'https://github.com/example/storefront/pull/1',
    author: 'chell',
    draft: false,
    state: 'open',
    branch: 'PROJ-1-checkout',
    base: 'main',
    additions: 1,
    deletions: 1,
    review: 'approved',
    mergeable: 'mergeable',
    checks: 'failed',
    labels: [],
    updatedAt: '2026-11-11T08:00:00.000Z',
    stage: 'approved',
    statusLabel: 'Approved',
    ...fields,
  });

export const pulls = (authored: GithubPull[], reviewing: GithubPull[] = []): GithubPulls => ({
  login: 'chell',
  authored,
  reviewing,
});

export const issue = (fields: Partial<JiraIssue> = {}): JiraIssue => ({
  key: 'PROJ-2',
  summary: 'Ship the search',
  status: 'QA Passed',
  statusCategory: 'indeterminate',
  type: 'Story',
  priority: 'Medium',
  updated: '2026-11-11T07:00:00.000Z',
  mine: true,
  ...fields,
});

export const jiraDashboard: typeof emptyDashboard = (overrides = {}) =>
  emptyDashboard({ jira: { enabled: true, baseline: false, panel: true }, ...overrides });

export const needsDependencies = (
  overrides: Partial<NeedsDependencies> = {},
): NeedsDependencies => ({
  dashboard: async () => emptyDashboard(),
  linked: async () => [],
  pulls: async () => pulls([]),
  issues: async () => [],
  board: async () => DELIVERY_BOARD,
  gh: () => true,
  todos: async () => [],
  calendars: async () => [],
  messages: async () => [],
  timeZone: () => 'UTC',
  self: () => undefined,
  prune: async () => {},
  ...overrides,
});
