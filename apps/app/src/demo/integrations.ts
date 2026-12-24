import { jiraInProgressJql } from '@visor/shared/jira/jira-panel';
import { objectKeys, ownKey } from '@visor/shared/object-keys';
import * as z from 'zod';

import type { GhCommand } from '~/server/github/commands';
import { AdfNodeSchema } from '~/server/jira/adf';
import type { AdfNode } from '~/server/jira/adf';
import { JIRA_READ_FAILED, parseJiraIssues } from '~/server/jira/jira';
import type { JiraReader } from '~/server/jira/jira';
import { JiraNotFound } from '~/server/jira/panel';
import type { JiraRest } from '~/server/jira/panel';

import { DEMO_REPO, openedPulls } from './github';
import type { DemoJob } from './github';
import {
  DEMO_JIRA_BOARD,
  demoBoardRequest,
  demoStatus,
  demoStatuses,
  demoStatusWithCategory,
  demoTransitions,
  demoTransitionStatus,
} from './jira-boards';
import {
  LARGE_TICKET_COMMENTS,
  LARGE_TICKET_DESCRIPTION,
  LARGE_TICKET_KEY,
} from './jira-large-ticket';
import {
  LARGE_PULL,
  largePullDiff,
  largePullFilePages,
  largePullRemarks,
  largePullSize,
  OVERSIZE_PULL,
} from './large-pulls/large-pulls';
import { PASSED_PULL, PASSED_TICKET } from './needs/needs-pulls';

const LABELS = [
  { name: 'bug', color: 'd73a4a', description: "Something isn't working" },
  { name: 'enhancement', color: 'a2eeef', description: 'New feature or request' },
  { name: 'checkout', color: 'f9d0c4', description: 'Cart, payment and orders' },
  { name: 'performance', color: 'fbca04', description: 'Faster pages and builds' },
  { name: 'dependencies', color: '0366d6', description: 'Updates a dependency' },
];

const labelled = (names: string[] = []) => ({
  nodes: LABELS.filter((label) => names.includes(label.name)),
});

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

/** Nobody can have said anything about a pull request before it was opened. */
const writtenAt = (number: number, hours: number) => openedPulls.get(number) ?? hoursAgo(hours);

const pull = (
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

const STACK = [118, 121, 124];

const stacked = (node: ReturnType<typeof pull>) => {
  const position = STACK.indexOf(node.number) + 1;

  return position
    ? { ...node, stackEntry: { position, stack: { number: 7, size: STACK.length } } }
    : node;
};

const AUTHORED = [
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

const REVIEWING = [
  pull(233, 'Speed up the test subject dashboard query', {
    repository: 'aperture/chamber-api',
    author: 'drattmann',
    review: 'CHANGES_REQUESTED',
    ticket: 'TEST-419',
    labels: ['performance'],
  }),
];

const ENDED = [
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

const CHAMBER_PULL = {
  ...pull(135, 'Make the chamber board readable on phones', { review: 'APPROVED' }),
  additions: 39,
  deletions: 23,
  headRefName: 'TEST-436-chamber-board-on-phones',
};

const OPENED_BY_AGENTS = [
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

const sinceOpened = (node: ReturnType<typeof pull>) => {
  const opened = openedPulls.get(node.number);

  return opened && opened > node.updatedAt ? { ...node, updatedAt: opened } : node;
};

const stackDetail = (node: ReturnType<typeof pull>) =>
  STACK.includes(node.number)
    ? {
        number: 7,
        baseRefName: 'main',
        entries: {
          nodes: STACK.map((number, index) => ({
            position: index + 1,
            pullRequest: AUTHORED.find((item) => item.number === number),
          })),
        },
      }
    : null;

const resolvedThreads = new Set<string>();

const checkedAgain = new Set<number>();

const threadReplies = new Map<
  string,
  { author: { login: string }; body: string; createdAt: string }[]
>();

const viewedFiles = new Set<string>();

const CART_REMARK = {
  path: 'src/cart/saved.ts',
  line: 4,
  body: 'Could this read from the cart cache instead? It saves a round trip on every page.',
};

const OTHER_REMARKS: Record<number, typeof CART_REMARK> = {
  135: {
    path: 'src/board.ts',
    line: 31,
    body: 'Good that the order still comes from here and not from the stylesheet: a screen reader hears the chamber in test first too.',
  },
};

const threadDetail = (number: number, id: string, { path, line, body }: typeof CART_REMARK) => ({
  id,
  path,
  line,
  diffSide: 'RIGHT',
  isResolved: resolvedThreads.has(id),
  isOutdated: false,
  viewerCanResolve: true,
  viewerCanUnresolve: true,
  viewerCanReply: true,
  comments: {
    nodes: [
      {
        author: { login: 'clindqvist' },
        body,
        createdAt: writtenAt(number, 4),
      },
      ...(threadReplies.get(id) ?? []),
    ],
  },
});

const reviewThreadsDetail = (number: number) => ({
  nodes: largePullRemarks(number)?.map((remark, index) =>
    threadDetail(number, `demo-thread-${number}-${index}`, remark),
  ) ?? [threadDetail(number, `demo-thread-${number}`, OTHER_REMARKS[number] ?? CART_REMARK)],
});

const reviewsDetail = (node: ReturnType<typeof pull>) => ({
  nodes: [
    {
      author: { login: 'drattmann' },
      body: '',
      state: node.reviewDecision === 'APPROVED' ? 'APPROVED' : 'COMMENTED',
      submittedAt: writtenAt(node.number, 3),
    },
  ],
});

const verifyCheck = (node: ReturnType<typeof pull>) => {
  if (checkedAgain.has(node.number)) return { status: 'IN_PROGRESS', conclusion: null };

  const failed = node.commits.nodes[0]?.commit.statusCheckRollup.state === 'FAILURE';

  return { status: 'COMPLETED', conclusion: failed ? 'FAILURE' : 'SUCCESS' };
};

const checksDetail = (node: ReturnType<typeof pull>) => ({
  nodes: [
    {
      commit: {
        statusCheckRollup: {
          contexts: {
            nodes: [
              {
                name: 'verify',
                ...verifyCheck(node),
                detailsUrl: `https://github.com/${DEMO_REPO}/actions/runs/9001/job/71`,
                checkSuite: { workflowRun: { workflow: { name: 'CI' } } },
              },
              {
                name: 'e2e',
                status: 'COMPLETED',
                conclusion: 'SUCCESS',
                detailsUrl: `https://github.com/${DEMO_REPO}/actions/runs/9001/job/72`,
                checkSuite: { workflowRun: { workflow: { name: 'CI' } } },
              },
              {
                context: 'Preview deploy',
                state: 'SUCCESS',
                targetUrl: 'https://preview.test-chambers.aperture.example',
              },
            ],
          },
        },
      },
    },
  ],
});

const descriptions = new Map<number, string>([
  [
    CHAMBER_PULL.number,
    [
      '## Summary',
      '',
      'The chamber board fits a phone now, without scrolling sideways.',
      '',
      '- The cards lose their fixed 340px, and the grid picks as many columns as fit',
      '- A chamber in test takes a whole row',
      '- A chamber without its cake still turns red',
    ].join('\n'),
  ],
]);

const mergeState = (node: ReturnType<typeof pull>) => {
  if (node.isDraft) return 'DRAFT';

  return node.reviewDecision === 'APPROVED' &&
    node.commits.nodes[0]?.commit.statusCheckRollup.state === 'SUCCESS'
    ? 'CLEAN'
    : 'BLOCKED';
};

const detail = (node: ReturnType<typeof pull>) => ({
  ...node,
  headRefOid: node.number.toString(16).padStart(40, '7c4e1f09'),
  mergeStateStatus: mergeState(node),
  stack: stackDetail(node),
  body:
    descriptions.get(node.number) ??
    `## Summary\n\n${node.title}.\n\n- Adds tests for the new path\n- Keeps the old endpoint until the mobile app moves over`,
  comments: {
    nodes: [
      {
        author: { login: 'chayes' },
        body:
          node.number === CHAMBER_PULL.number
            ? 'Tried it on my phone between two chambers. No more swiping sideways.'
            : 'Looks good once CI is green. Greg can take it in QA tomorrow.',
        createdAt: writtenAt(node.number, 5),
      },
    ],
  },
  reviewThreads: reviewThreadsDetail(node.number),
  reviews: reviewsDetail(node),
  reviewRequests: {
    nodes: [
      { requestedReviewer: { login: 'gwheatley' } },
      { requestedReviewer: { name: 'frontend', slug: 'frontend' } },
    ],
  },
  latestReviews: { nodes: reviewsDetail(node).nodes },
  checks: checksDetail(node),
});

const RUNS = [
  {
    databaseId: 9001,
    displayTitle: 'Companion cube shows the wrong price at checkout',
    workflowName: 'CI',
    status: 'completed',
    conclusion: 'failure',
    headBranch: AUTHORED[1]?.headRefName,
    event: 'pull_request',
    url: `https://github.com/${DEMO_REPO}/actions/runs/9001`,
    createdAt: hoursAgo(1),
  },
  {
    databaseId: 9000,
    displayTitle: 'Show saved carts on the account page',
    workflowName: 'CI',
    status: 'completed',
    conclusion: 'success',
    headBranch: AUTHORED[0]?.headRefName,
    event: 'pull_request',
    url: `https://github.com/${DEMO_REPO}/actions/runs/9000`,
    createdAt: hoursAgo(4),
  },
  {
    databaseId: 8999,
    displayTitle: 'Move checkout copy into the CMS',
    workflowName: 'Preview',
    status: 'in_progress',
    conclusion: '',
    headBranch: AUTHORED[2]?.headRefName,
    event: 'push',
    url: `https://github.com/${DEMO_REPO}/actions/runs/8999`,
    createdAt: hoursAgo(0.2),
  },
];

const JOBS = {
  jobs: [
    {
      databaseId: 71,
      name: 'verify',
      status: 'completed',
      conclusion: 'failure',
      url: `https://github.com/${DEMO_REPO}/actions/runs/9001/job/71`,
      steps: [
        { name: 'Set up job', status: 'completed', conclusion: 'success' },
        { name: 'Install', status: 'completed', conclusion: 'success' },
        { name: 'Test', status: 'completed', conclusion: 'failure' },
      ],
    },
    {
      databaseId: 72,
      name: 'lint',
      status: 'completed',
      conclusion: 'success',
      steps: [{ name: 'Lint', status: 'completed', conclusion: 'success' }],
    },
  ],
};

export const DEMO_GITHUB_JOBS: Record<number, DemoJob> = {
  71: {
    name: 'verify',
    steps: [
      {
        name: 'Set up job',
        conclusion: 'success',
        lines: ['##[group]Run bun install', '412 packages installed', '##[endgroup]'],
      },
      { name: 'Install', conclusion: 'success', lines: [] },
      {
        name: 'Test',
        conclusion: 'failure',
        lines: [
          'bun test',
          'checkout/pay.test.ts:',
          '✗ charges once when Pay is pressed twice',
          '  Expected 1 charge, received 2',
          '##[error]Process completed with exit code 1.',
        ],
      },
    ],
  },
  72: {
    name: 'lint',
    steps: [{ name: 'Lint', conclusion: 'success', lines: ['$ oxlint', 'Found 0 warnings.'] }],
  },
};

const PATCH = [
  'diff --git a/src/cart/saved.ts b/src/cart/saved.ts',
  'index 1111111..2222222 100644',
  '--- a/src/cart/saved.ts',
  '+++ b/src/cart/saved.ts',
  '@@ -1,5 +1,9 @@',
  " import { readCart } from './cart';",
  ' ',
  '-export const savedCarts = (user: string) => readCart(user).saved;',
  '+export const savedCarts = async (user: string) => {',
  '+  const cart = await readCart(user);',
  '+',
  '+  return cart.saved.filter((item) => !item.expired);',
  '+};',
  ' ',
  ' export const SAVED_LIMIT = 20;',
  'diff --git a/src/account/AccountPage.tsx b/src/account/AccountPage.tsx',
  'index 3333333..4444444 100644',
  '--- a/src/account/AccountPage.tsx',
  '+++ b/src/account/AccountPage.tsx',
  '@@ -10,5 +10,6 @@ export const AccountPage = () => (',
  '   <Page title="Account">',
  '     <Profile />',
  '     <Orders />',
  '+    <SavedCarts />',
  '   </Page>',
  ' );',
  '',
].join('\n');

const runDetail = (id: number) => {
  const run = RUNS.find((item) => item.databaseId === id) ?? RUNS[0];

  return { ...run, ...JOBS };
};

const LISTED_PULLS = [...AUTHORED, ...REVIEWING, ...ENDED];

const LARGE_PULLS = [
  { ...pull(LARGE_PULL, 'Relight every chamber'), ...largePullSize(LARGE_PULL) },
  {
    ...pull(OVERSIZE_PULL, 'Relight every chamber and its corridor'),
    ...largePullSize(OVERSIZE_PULL),
  },
];

const findPull = (number: number) =>
  [...LISTED_PULLS, ...OPENED_BY_AGENTS, ...LARGE_PULLS].find((item) => item.number === number);

const LabelsBodySchema = z.object({ labels: z.array(z.unknown()) });

const DescriptionBodySchema = z.object({ body: z.string() });

const editLabels = (method: string, path = '', body?: string) => {
  const added = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/labels$/.exec(path);
  const removed = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/labels\/(.+)$/.exec(path);
  const node = findPull(Number(added?.[1] ?? removed?.[1]));

  if (!node) return false;

  const names = new Set(node.labels.nodes.map((label) => label.name));
  const input: unknown = method === 'POST' && body ? JSON.parse(body) : undefined;

  for (const name of LabelsBodySchema.safeParse(input).data?.labels ?? []) names.add(String(name));

  if (method === 'DELETE' && removed?.[2]) names.delete(decodeURIComponent(removed[2]));

  node.labels = labelled([...names]);

  return true;
};

const editDescription = (path = '', body?: string) => {
  const edited = /^repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(path);
  const input: unknown = edited?.[1] && body ? JSON.parse(body) : undefined;

  const description = DescriptionBodySchema.safeParse(input).data?.body;

  if (edited?.[1] && description !== undefined) descriptions.set(Number(edited[1]), description);
};

const MERGING = /^repos\/[^/]+\/[^/]+\/pulls\/(\d+)\/merge-async$/;

const mergePull = (path = '') => {
  const node = findPull(Number(MERGING.exec(path)?.[1]));

  if (!node) return undefined;

  const now = new Date().toISOString();

  Object.assign(node, {
    state: 'MERGED',
    mergeable: 'UNKNOWN',
    updatedAt: now,
    mergedAt: now,
    mergedBy: { login: 'cjohnson' },
    mergeCommit: { oid: '9d1e6b4f27a35c80e2f4d6a8b0c1e3f5a7b9d2c4' },
    closedAt: now,
  });

  return JSON.stringify({ status: 'merged', details: {} });
};

const RERUNNING = /^repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)\/rerun/;

const rerunChecks = (path = '') => {
  const run = RUNS.find(({ databaseId }) => databaseId === Number(RERUNNING.exec(path)?.[1]));
  const node = LISTED_PULLS.find(({ headRefName }) => headRefName === run?.headBranch);

  if (!run || !node) return;

  checkedAgain.add(node.number);
  node.commits = { nodes: [{ commit: { statusCheckRollup: { state: 'PENDING' } } }] };
  Object.assign(run, { status: 'in_progress', conclusion: '' });
};

const ASKS_PULL_ID = /pullRequest\(number: \$number\) \{\s*id\s*\}/;

const demoViewed = (query: string, args: string[]) => {
  if (query.includes('viewerViewedState') || ASKS_PULL_ID.test(query)) {
    const pull = Number(args.find((arg) => arg.startsWith('number='))?.slice(7));

    return JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            id: `demo-pull-${pull}`,
            files: {
              nodes: [...viewedFiles]
                .filter((key) => key.startsWith(`${pull}:`))
                .map((key) => ({
                  path: key.slice(key.indexOf(':') + 1),
                  viewerViewedState: 'VIEWED',
                })),
              pageInfo: { hasNextPage: false },
            },
          },
        },
      },
    });
  }

  const marking = query.includes('FileAsViewed');
  const pull = /^id=demo-pull-(\d+)$/.exec(args.find((arg) => arg.startsWith('id=')) ?? '')?.[1];
  const path = args.find((arg) => arg.startsWith('path='))?.slice(5);

  if (!marking || !pull || !path) return undefined;

  if (query.includes('unmarkFileAsViewed')) viewedFiles.delete(`${pull}:${path}`);
  else viewedFiles.add(`${pull}:${path}`);

  return JSON.stringify({ data: {} });
};

const demoThread = (query: string, args: string[]) => {
  const [, id, number] =
    /^id=(demo-thread-(\d+)(?:-\d+)?)$/.exec(args.find((arg) => arg.startsWith('id=')) ?? '') ?? [];

  if (!id) return undefined;

  if (query.includes('unresolveReviewThread')) {
    resolvedThreads.delete(id);

    return JSON.stringify({ data: { unresolveReviewThread: { thread: { isResolved: false } } } });
  }

  if (query.includes('resolveReviewThread')) {
    resolvedThreads.add(id);

    return JSON.stringify({ data: { resolveReviewThread: { thread: { isResolved: true } } } });
  }

  if (query.includes('addPullRequestReviewThreadReply')) {
    const body = args.find((arg) => arg.startsWith('body='))?.slice(5) ?? '';
    const reply = { author: { login: 'cjohnson' }, body, createdAt: new Date().toISOString() };

    threadReplies.set(id, [...(threadReplies.get(id) ?? []), reply]);

    return JSON.stringify({ data: { addPullRequestReviewThreadReply: { comment: { id } } } });
  }

  return JSON.stringify({
    data: {
      node: {
        isResolved: resolvedThreads.has(id),
        viewerCanResolve: true,
        viewerCanUnresolve: true,
        viewerCanReply: true,
        pullRequest: {
          number: Number(number),
          repository: findPull(Number(number))?.repository,
        },
      },
    },
  });
};

const searchedPulls = (searched: string, listed: typeof LISTED_PULLS) => {
  const every = /^q=is:(open|closed|merged)/.exec(searched)?.[1]?.toUpperCase();

  if (every) return listed.filter((node) => node.state === every);

  const ticket = /^q="([^"]+)"/.exec(searched)?.[1];

  if (ticket) return listed.filter((node) => node.headRefName.startsWith(`${ticket}-`));

  const words = /^q=(.+?) is:pr /.exec(searched)?.[1]?.toLowerCase();

  return words
    ? listed.filter(
        (node) => String(node.number) === words || node.title.toLowerCase().includes(words),
      )
    : undefined;
};

const demoGraphql = (args: string[], authored: typeof AUTHORED, reviewing: typeof REVIEWING) => {
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';
  const number = args.find((arg) => arg.startsWith('number='));
  const viewed = demoViewed(query, args);

  if (viewed) return viewed;

  if (query.includes('assignableUsers')) {
    return JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            suggestedReviewers: [{ reviewer: { login: 'clindqvist', name: 'Cave Lindqvist' } }],
          },
          assignableUsers: {
            nodes: ['clindqvist', 'drattmann', 'gwheatley', 'chayes'].map((login) => ({ login })),
          },
        },
      },
    });
  }

  const thread = demoThread(query, args);

  if (thread) return thread;

  if (number) {
    const node = findPull(Number(number.slice(7)));

    return JSON.stringify({
      data: {
        viewer: { login: 'cjohnson' },
        repository: {
          viewerPermission: 'ADMIN',
          squashMergeAllowed: true,
          mergeCommitAllowed: true,
          viewerDefaultMergeMethod: 'SQUASH',
          pullRequest: node ? detail(sinceOpened(node)) : null,
        },
      },
    });
  }

  if (query.includes('review-requested')) {
    return JSON.stringify({ data: { search: { nodes: reviewing } } });
  }

  const opened = OPENED_BY_AGENTS.filter((node) => openedPulls.has(node.number)).map(sinceOpened);
  const searched = args.find((arg) => arg.startsWith('q=')) ?? '';
  const found = searchedPulls(searched, [...opened, ...LISTED_PULLS]);

  if (found) return JSON.stringify({ data: { search: { nodes: found } } });

  return JSON.stringify({
    data: {
      viewer: {
        login: 'cjohnson',
        pullRequests: {
          nodes: [...opened, ...authored].filter((node) => node.state === 'OPEN'),
        },
      },
    },
  });
};

type PatchOf = (pull: number) => Promise<string> | undefined;

type DemoGhOptions = { patchOf?: PatchOf; needsStory?: boolean };

const authoredPulls = (rows: number) => [
  ...AUTHORED,
  ...Array.from({ length: rows }, (_, index) =>
    pull(1000 + index, `Tidy the notes for test chamber ${index + 1}`),
  ),
  ...(rows ? LARGE_PULLS : []),
];

export const createDemoGh = (
  rows = 0,
  { patchOf, needsStory = false }: DemoGhOptions = {},
): GhCommand => {
  const reviewing = needsStory ? [] : REVIEWING;

  if (needsStory) openedPulls.set(PASSED_PULL, new Date().toISOString());

  const authored = authoredPulls(rows);

  return async (args, options) => {
    if (args[0] === 'api' && args[1] === 'graphql') {
      return demoGraphql(args, authored, reviewing);
    }

    if (args[0] === 'api' && /^repos\/[^/]+\/[^/]+\/labels\?/.test(args[1] ?? '')) {
      return JSON.stringify(LABELS);
    }

    if (
      args[0] === 'api' &&
      args[1] === '--method' &&
      editLabels(args[2] ?? '', args[3], options?.input)
    ) {
      return '{}';
    }

    const merged = args[2] === 'PUT' ? mergePull(args[3]) : undefined;

    if (merged) return merged;

    if (needsStory && args[0] === 'api' && args[2] === 'POST') rerunChecks(args[3]);

    if (args[0] === 'api' && args[2] === 'PATCH') {
      editDescription(args[3], options?.input);

      return '{}';
    }

    const pages = args[0] === 'api' && args[1] === '--paginate' && largePullFilePages(args[3]);

    if (pages) return pages;

    if (args[0] === 'api' || (args[0] === 'pr' && args[1] === 'comment')) return '{}';

    if (args[0] === 'pr' && args[1] === 'diff') {
      const number = Number(args[2]);

      return patchOf?.(number) ?? largePullDiff(number) ?? PATCH;
    }

    if (args[0] === 'run' && args[1] === 'list') {
      return JSON.stringify(args.includes(DEMO_REPO) ? RUNS : []);
    }

    if (args[0] === 'run' && args[1] === 'view') return JSON.stringify(runDetail(Number(args[2])));

    throw new Error('Unexpected demo gh command.');
  };
};

export const DEMO_JIRA_SITE = 'https://jira.aperture.example';

const PEOPLE = {
  chell: { name: 'Chell Johnson', color: '#4ec9b0' },
  cave: { name: 'Cave Lindqvist', color: '#569cd6' },
  caroline: { name: 'Caroline Hayes', color: '#ddb5f2' },
  doug: { name: 'Doug Rattmann', color: '#dcdcaa' },
  greg: { name: 'Greg Wheatley', color: '#ff8e87' },
  rick: { name: 'Rick Adventure', color: '#ce9178' },
} as const;

type Person = keyof typeof PEOPLE;

const user = (id: Person) => ({
  accountId: `demo-${id}`,
  displayName: PEOPLE[id].name,
  emailAddress: `${id}@aperture.example`,
  avatarUrls: { '48x48': `${DEMO_JIRA_SITE}/avatars/${id}.png` },
});

export type DemoCard = [key: string, summary: string, status: string, assignee?: Person];

const doc = (text: string): AdfNode & { version?: number } => ({
  type: 'doc',
  version: 1,
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const issue = (key: string, summary: string, status: string, assignee?: Person) => ({
  key,
  fields: {
    summary,
    status: demoStatus(status),
    issuetype: { name: 'Story' },
    priority: { name: 'Medium' },
    assignee: assignee ? user(assignee) : null,
    reporter: user('caroline'),
    updated: hoursAgo(Number(key.split('-')[1]) % 30),
    labels: ['web'],
    description: doc(`${summary}. Acceptance: covered by tests and checked on a phone.`),
    subtasks: [],
    comment: {
      comments: [
        {
          id: '1',
          author: user('rick'),
          body: doc('Designs are linked in the epic.'),
          created: hoursAgo(20),
        },
      ],
    },
  },
});

const PARENTS = new Map<string, string>();

const subtask = (parent: string, ...[key, summary, status, assignee]: Parameters<typeof issue>) => {
  const item = issue(key, summary, status, assignee);

  PARENTS.set(key, parent);

  return { ...item, fields: { ...item.fields, issuetype: { name: 'Sub-task', subtask: true } } };
};

// Not on any board, so the board and its tests stay as they are; the bench opens it by its key.
const largeTicket = () => {
  const item = issue(
    LARGE_TICKET_KEY,
    'Keep the evening chamber schedule on time',
    'In Progress',
    'cave',
  );

  return {
    ...item,
    fields: {
      ...item.fields,
      description: LARGE_TICKET_DESCRIPTION,
      comment: {
        comments: LARGE_TICKET_COMMENTS.map(({ id, author, hours, body }) => ({
          id,
          author: user(author),
          body,
          created: hoursAgo(hours),
        })),
      },
    },
  };
};

const EXPORT_SUBTASKS = [
  subtask('TEST-450', 'TEST-451', 'Agree the spreadsheet columns', 'Done', 'caroline'),
  subtask('TEST-450', 'TEST-452', 'Write the spreadsheet writer', 'Ready for QA', 'cave'),
  subtask('TEST-450', 'TEST-453', 'Stream rows instead of loading them all', 'In Progress', 'doug'),
  subtask('TEST-450', 'TEST-454', 'Add the export button to the results page', 'To Do', 'greg'),
  subtask('TEST-450', 'TEST-455', 'Note the export in the release notes', 'Ready to Release'),
];

const ISSUES = [
  issue('TEST-412', 'Show saved carts on the account page', 'Code Review', 'chell'),
  issue('TEST-415', 'Companion cube shows the wrong price at checkout', 'In Progress', 'chell'),
  issue('TEST-417', 'Move checkout copy into the CMS', 'In Progress', 'cave'),
  issue('TEST-419', 'Speed up the test subject dashboard query', 'In QA', 'doug'),
  issue('TEST-421', 'Send a welcome email after onboarding', 'To Do'),
  issue('TEST-424', 'Export order history as CSV', 'Ready to Release', 'cave'),
  issue('TEST-426', 'Cake countdown on the rewards page is off by one', 'To Do', 'chell'),
  issue('TEST-436', 'Make the chamber board readable on phones', 'In Progress', 'chell'),
  issue('TEST-423', 'Remove the legacy checkout feature flag', 'QA Passed', 'doug'),
  issue('GEL-77', 'Keep the cart when the app goes offline', 'Selected for Development', 'cave'),
  issue('GEL-81', 'Show order status in a push notification', 'In Review', 'caroline'),
  issue('GEL-84', 'Support dark mode on the receipt screen', 'Backlog'),
  issue('CORE-31', 'Rotate the payments service certificates', 'Blocked', 'doug'),
  issue('TEST-440', 'Let test subjects pick their own chamber music', 'Solutioning'),
  issue('TEST-442', 'Archive chamber results older than a year', 'Solutioning', 'rick'),
  issue('TEST-445', 'Translate the safety briefing into Portuguese', 'Solutioning'),
  issue('TEST-450', 'Export chamber results as a spreadsheet', 'Code Review', 'cave'),
  issue('TEST-428', 'Fix the login redirect loop', 'Triage', 'chell'),
  issue('TEST-429', 'Show how many chambers are ready', 'In Review', 'chell'),
  issue('TEST-431', 'Add a greeting banner to the home page', 'Blocked', 'chell'),
  issue('TEST-433', 'Check the sign-in page copy', 'Blocked', 'chell'),
  ...EXPORT_SUBTASKS,
  largeTicket(),
];

type DemoIssue = (typeof ISSUES)[number];

type DemoIssues = DemoIssue[];

const isSubtask = ({ key }: DemoIssue) => PARENTS.has(key);

const answer = (issues: DemoIssues) => (item: DemoIssue) => {
  const parent = issues.find(({ key }) => key === PARENTS.get(item.key));

  const subtasks = issues
    .filter(({ key }) => PARENTS.get(key) === item.key)
    .map(({ key, fields }) => ({
      key,
      fields: {
        summary: fields.summary,
        status: demoStatusWithCategory(fields.status.name),
        issuetype: fields.issuetype,
        priority: fields.priority,
      },
    }));

  return {
    ...item,
    fields: {
      ...item.fields,
      subtasks,
      ...(parent && {
        parent: {
          key: parent.key,
          fields: {
            summary: parent.fields.summary,
            status: parent.fields.status,
            issuetype: parent.fields.issuetype,
          },
        },
      }),
    },
  };
};

const typeFilter = (jql: string) => {
  if (jql.includes('issuetype NOT IN subTaskIssueTypes()')) {
    return (item: DemoIssue) => !isSubtask(item);
  }

  if (jql.includes('issuetype IN subTaskIssueTypes()')) return isSubtask;

  return () => true;
};

const boardIssues = (issues: DemoIssues, jql: string) => {
  const projects = /project (?:= (\w+)|IN \(([^)]+)\))/.exec(jql);
  const keys = (projects?.[1] ?? projects?.[2] ?? '').split(', ');

  // A board from Jira names its statuses by id; the built-in one quotes their names.
  const terms = (/status (?:IN \(([^)]+)\)|= (\S+))/.exec(jql)?.slice(1).find(Boolean) ?? '')
    .split(', ')
    .filter(Boolean)
    .map((term) => term.replaceAll('"', ''));

  const wanted = new Set(terms);
  const status = ({ fields }: DemoIssue) => fields.status;
  const typed = typeFilter(jql);
  const assigned = jql.includes('assignee = currentUser()');

  return issues
    .filter(
      (item) =>
        keys.includes(item.key.split('-')[0] ?? '') &&
        typed(item) &&
        (!assigned || item.fields.assignee?.accountId === 'demo-chell') &&
        (!wanted.size || wanted.has(status(item).name) || wanted.has(status(item).id ?? '')),
    )
    .map(answer(issues));
};

const avatarSvg = (id: Person) => {
  const { name, color } = PEOPLE[id];

  const initials = name
    .split(' ')
    .map((part) => part[0])
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="24" fill="${color}"/><text x="24" y="30" font-family="system-ui" font-size="18" font-weight="600" text-anchor="middle" fill="#1b1f24">${initials}</text></svg>`;
};

const DemoSearchSchema = z.object({ issues: z.array(z.unknown()) });

const demoJiraRequest =
  (issues: DemoIssues): JiraRest['request'] =>
  async (path, options = {}) => {
    if (options.api === 'agile') return demoBoardRequest(path) ?? {};

    if (path === '/status') return demoStatuses();

    if (path === '/myself') return user('chell');

    if (path.startsWith('/user/assignable/search')) {
      const query = new URL(path, DEMO_JIRA_SITE).searchParams.get('query')?.toLowerCase() ?? '';

      return objectKeys(PEOPLE)
        .filter((id) => PEOPLE[id].name.toLowerCase().includes(query))
        .map(user);
    }

    if (path === '/search/jql') {
      const jql = z.object({ jql: z.string() }).safeParse(options.body).data?.jql ?? '';
      const key = /^key = (\S+)/.exec(jql)?.[1];
      const text = /text ~ "(.+)"/.exec(jql)?.[1]?.toLowerCase();

      if (key) return { issues: issues.filter((item) => item.key === key).map(answer(issues)) };

      if (text) {
        return {
          issues: issues
            .filter((item) => item.fields.summary.toLowerCase().includes(text))
            .map(answer(issues)),
        };
      }

      return { issues: boardIssues(issues, jql) };
    }

    if (/^\/issue\/[A-Z]+-\d+\/(comment|assignee)$/.test(path)) return {};

    const moving = /^\/issue\/([A-Z]+-\d+)\/transitions$/.exec(path)?.[1];

    if (moving) {
      const moved = issues.find((item) => item.key === moving);

      if (options.method !== 'POST') {
        return {
          transitions: demoTransitions(moved?.fields.status.name ?? '').map(({ id, status }) => ({
            id,
            name: `Move to ${status}`,
            to: { name: status },
          })),
        };
      }

      const status = demoTransitionStatus(
        z.object({ transition: z.object({ id: z.string() }) }).safeParse(options.body).data
          ?.transition.id ?? '',
      );

      if (status && moved) moved.fields.status = demoStatus(status);

      return {};
    }

    const described = issues.find((item) => path === `/issue/${item.key}`);

    if (described && options.method === 'PUT') {
      described.fields.description = z
        .object({ fields: z.object({ description: AdfNodeSchema }) })
        .parse(options.body).fields.description;

      return {};
    }

    const found = issues.find((item) => path.startsWith(`/issue/${item.key}?`));

    if (!found && /^\/issue\/[A-Z]+-\d+\?/.test(path)) throw new JiraNotFound(JIRA_READ_FAILED);

    if (!found) throw new Error('Unknown demo Jira request.');

    // The demo's owner can edit every description, which Jira says through the edit metadata.
    return { ...answer(issues)(found), editmeta: { fields: { description: {} } } };
  };

export const createDemoJira = (rows = 0, more: readonly DemoCard[] = []) => {
  const changed = new Set(more.map(([key]) => key));

  const issues = structuredClone([
    ...ISSUES.filter(({ key }) => !changed.has(key)),
    ...more.map((card) => issue(...card)),
    ...Array.from({ length: rows }, (_, index) =>
      issue(
        `TEST-${1000 + index}`,
        `Recheck the turrets in test chamber ${index + 1}`,
        'In Progress',
        'chell',
      ),
    ),
  ]);

  const rest: JiraRest = {
    site: async () => DEMO_JIRA_SITE,
    avatar: async (url) => {
      const id = ownKey(PEOPLE, /\/avatars\/(\w+)\.png$/.exec(url)?.[1] ?? '');

      if (!id) throw new Error('Unknown demo avatar.');

      return {
        body: new TextEncoder().encode(avatarSvg(id)).buffer,
        type: 'image/svg+xml',
      };
    },
    attachment: async () => {
      throw new Error('The demo has no attachments.');
    },
    request: demoJiraRequest(issues),
  };

  const reader: JiraReader = async (signal) => {
    const jql = jiraInProgressJql(DEMO_JIRA_BOARD);

    if (!jql) return [];

    const found = DemoSearchSchema.parse(
      await rest.request('/search/jql', { method: 'POST', body: { jql }, signal }),
    );

    return parseJiraIssues(JSON.stringify(found.issues));
  };

  return { rest, reader };
};
