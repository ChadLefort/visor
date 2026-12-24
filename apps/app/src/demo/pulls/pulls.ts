import { hoursAgo } from '../clock';
import { DEMO_REPO } from '../github';
import { LARGE_PULL, largePullSize, OVERSIZE_PULL } from '../large-pulls/large-pulls';
import { PASSED_PULL, PASSED_TICKET } from '../needs/needs-pulls';

export const LABELS = [
  { name: 'bug', color: 'd73a4a', description: "Something isn't working" },
  { name: 'enhancement', color: 'a2eeef', description: 'New feature or request' },
  { name: 'checkout', color: 'f9d0c4', description: 'Cart, payment and orders' },
  { name: 'performance', color: 'fbca04', description: 'Faster pages and builds' },
  { name: 'dependencies', color: '0366d6', description: 'Updates a dependency' },
];

export const labelled = (names: string[] = []) => ({
  nodes: LABELS.filter((label) => names.includes(label.name)),
});

export const pull = (
  number: number,
  title: string,
  options: {
    repository?: string;
    review?: string;
    checks?: string;
    draft?: boolean;
    author?: string;
    ticket?: string;
    labels?: string[];
  } = {},
) => ({
  number,
  title,
  url: `https://github.com/${options.repository ?? DEMO_REPO}/pull/${number}`,
  state: 'OPEN',
  isDraft: options.draft ?? false,
  updatedAt: hoursAgo(number % 7),
  headRefName: `${options.ticket ? `${options.ticket}-` : ''}${title
    .toLowerCase()
    .replaceAll(/[^a-z]+/g, '-')
    .slice(0, 24)}`,
  baseRefName: 'main',
  additions: (number % 40) * 9 + 14,
  deletions: (number % 15) * 3 + 2,
  reviewDecision: options.review ?? 'REVIEW_REQUIRED',
  mergeable: 'MERGEABLE',
  author: { login: options.author ?? 'cjohnson' },
  repository: { nameWithOwner: options.repository ?? DEMO_REPO },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: options.checks ?? 'SUCCESS' } } }] },
  labels: labelled(options.labels),
  viewerCanUpdate: (options.author ?? 'cjohnson') === 'cjohnson',
});

export type Pull = ReturnType<typeof pull>;

export const STACK = [118, 121, 124];

const stacked = (node: Pull) => {
  const position = STACK.indexOf(node.number) + 1;

  return position
    ? { ...node, stackEntry: { position, stack: { number: 7, size: STACK.length } } }
    : node;
};

export const AUTHORED = [
  pull(124, 'Show saved carts on the account page', {
    review: 'APPROVED',
    ticket: 'TEST-412',
    labels: ['enhancement', 'checkout'],
  }),
  pull(121, 'Companion cube shows the wrong price at checkout', {
    checks: 'FAILURE',
    ticket: 'TEST-415',
    labels: ['bug', 'checkout'],
  }),
  pull(118, 'Move checkout copy into the CMS', {
    checks: 'PENDING',
    draft: true,
    ticket: 'TEST-417',
  }),
  pull(87, 'Bump react-native to 0.92.1', {
    repository: 'aperture/gel-mobile',
    review: '',
    labels: ['dependencies'],
  }),
].map(stacked);

export const REVIEWING = [
  pull(233, 'Speed up the test subject dashboard query', {
    repository: 'aperture/chamber-api',
    author: 'drattmann',
    review: 'CHANGES_REQUESTED',
    ticket: 'TEST-419',
    labels: ['performance'],
  }),
];

export const ENDED = [
  {
    ...pull(109, 'Export order history as CSV', {
      author: 'clindqvist',
      review: 'APPROVED',
      ticket: 'TEST-424',
    }),
    state: 'MERGED',
    mergeable: 'UNKNOWN',
    mergedAt: hoursAgo(2),
    mergedBy: { login: 'cjohnson' },
    mergeCommit: { oid: '3f9c2a17b4e85d06c1a9e7f2b3d4c5a6e7f80912' },
    closedAt: hoursAgo(2),
  },
  {
    ...pull(104, 'Try a one-page checkout', { labels: ['checkout'] }),
    state: 'CLOSED',
    mergeable: 'UNKNOWN',
    closedAt: hoursAgo(30),
  },
];

const openedByAgent = (number: number, title: string, branch: string) => ({
  ...pull(number, title, { checks: 'FAILURE' }),
  headRefName: branch,
});

export const CHAMBER_PULL = {
  ...pull(135, 'Make the chamber board readable on phones', { review: 'APPROVED' }),
  additions: 39,
  deletions: 23,
  headRefName: 'TEST-436-chamber-board-on-phones',
};

export const OPENED_BY_AGENTS = [
  openedByAgent(128, 'Fix the login redirect loop', 'TEST-428-fix-login-redirect-loop'),
  openedByAgent(131, 'Add a greeting banner to the home page', 'TEST-431-add-greeting-banner'),
  openedByAgent(132, 'Show how many chambers are ready', 'TEST-429-show-ready-chambers'),
  openedByAgent(133, 'Check the sign-in page copy', 'TEST-433-fix-sign-in-copy'),
  CHAMBER_PULL,
  pull(PASSED_PULL, 'Remember the last chamber a tester opened', {
    review: 'APPROVED',
    ticket: PASSED_TICKET,
  }),
  openedByAgent(137, 'Fix the login redirect loop', 'fix-login-redirect-loop'),
];

export const LARGE_PULLS = [
  { ...pull(LARGE_PULL, 'Relight every chamber'), ...largePullSize(LARGE_PULL) },
  {
    ...pull(OVERSIZE_PULL, 'Relight every chamber and its corridor'),
    ...largePullSize(OVERSIZE_PULL),
  },
];
