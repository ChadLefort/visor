import type { GithubPullDetail } from '@visor/shared/github/github';
import type { JiraIssueDetail } from '@visor/shared/jira/jira-panel';

const description = Array.from(
  { length: 30 },
  (_, index) =>
    `## Section ${index + 1}\n\nRead the description before writing a comment. This is local fixture content.`,
).join('\n\n');

export const scrollIssue: JiraIssueDetail = {
  key: 'FIX-1',
  summary: 'Read the issue from the top',
  status: 'In Progress',
  type: 'Task',
  priority: 'Medium',
  updated: '2026-10-30T12:00:00Z',
  viewer: 'fixture',
  description,
  descriptionEditable: false,
  labels: [],
  subtasks: [],
  comments: [],
};

export const scrollPull: GithubPullDetail = {
  pull: {
    repository: 'fixture/scroll',
    number: 1,
    title: 'Read the pull request from the top',
    url: 'https://github.com/fixture/scroll/pull/1',
    author: 'fixture',
    draft: false,
    state: 'open',
    branch: 'scroll',
    base: 'main',
    additions: 0,
    deletions: 0,
    review: 'none',
    mergeable: 'unknown',
    checks: 'none',
    labels: [],
    updatedAt: '2026-10-30T12:00:00Z',
    stage: 'review',
    statusLabel: 'Open',
    standing: 'waiting',
    reviewStanding: 'ready',
  },
  merge: {
    methods: ['SQUASH'],
    preferred: 'SQUASH',
    status: 'unknown',
    bypass: false,
    head: 'a'.repeat(40),
  },
  reviewers: [],
  viewer: 'fixture',
  editable: false,
  labelable: false,
  checks: [],
  comments: [],
  threads: [],
  body: description,
};
