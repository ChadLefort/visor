import { jiraInProgressJql } from '@visor/shared/jira-panel';
import * as z from 'zod';

import type { GhCommand } from '@/server/github/commands';
import { type JiraReader, parseJiraIssues } from '@/server/jira/jira';
import { JIRA_READ_FAILED, JiraNotFound, type JiraRest } from '@/server/jira/panel';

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

// Canned gh and jira output for the GitHub and Jira views; the demo never calls either service.
// Aperture Laboratories is a made-up company. Test Chambers, its shop for test subjects, has a web
// app, an API and a mobile app.

const WEB = 'aperture/test-chambers';

// The web app's labels, in GitHub's default colors.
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
  url: `https://github.com/${options.repository ?? WEB}/pull/${number}`,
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
  repository: { nameWithOwner: options.repository ?? WEB },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: options.checks ?? 'SUCCESS' } } }] },
  labels: labelled(options.labels),
});

// Three web pull requests stack on each other, from the base branch up.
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

// Finished pull requests, which only their ticket or a link reaches: one merged and one closed.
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

// Threads resolved from a pull request's page, kept until the demo restarts.
const resolvedThreads = new Set<string>();

const reviewThreadsDetail = (number: number) => ({
  nodes: [
    {
      id: `demo-thread-${number}`,
      path: 'src/cart/saved.ts',
      line: 4,
      diffSide: 'RIGHT',
      isResolved: resolvedThreads.has(`demo-thread-${number}`),
      isOutdated: false,
      viewerCanResolve: true,
      comments: {
        nodes: [
          {
            author: { login: 'clindqvist' },
            body: 'Could this read from the cart cache instead? It saves a round trip on every page.',
            createdAt: hoursAgo(4),
          },
        ],
      },
    },
  ],
});

const reviewsDetail = (node: ReturnType<typeof pull>) => ({
  nodes: [
    {
      author: { login: 'drattmann' },
      body: '',
      state: node.reviewDecision === 'APPROVED' ? 'APPROVED' : 'COMMENTED',
      submittedAt: hoursAgo(3),
    },
  ],
});

const checksDetail = (node: ReturnType<typeof pull>) => ({
  nodes: [
    {
      commit: {
        statusCheckRollup: {
          contexts: {
            nodes: [
              {
                name: 'verify',
                status: 'COMPLETED',
                conclusion:
                  node.commits.nodes[0]?.commit.statusCheckRollup.state === 'FAILURE'
                    ? 'FAILURE'
                    : 'SUCCESS',
                detailsUrl: `https://github.com/${WEB}/actions/runs/9001/job/71`,
                checkSuite: { workflowRun: { workflow: { name: 'CI' } } },
              },
              {
                name: 'e2e',
                status: 'COMPLETED',
                conclusion: 'SUCCESS',
                detailsUrl: `https://github.com/${WEB}/actions/runs/9001/job/72`,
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

// Descriptions edited in the demo, by pull request number, until it restarts.
const descriptions = new Map<number, string>();

const detail = (node: ReturnType<typeof pull>) => ({
  ...node,
  stack: stackDetail(node),
  body:
    descriptions.get(node.number) ??
    `## Summary\n\n${node.title}.\n\n- Adds tests for the new path\n- Keeps the old endpoint until the mobile app moves over`,
  viewerCanUpdate: node.author.login === 'cjohnson',
  comments: {
    nodes: [
      {
        author: { login: 'chayes' },
        body: 'Looks good once CI is green. Greg can take it in QA tomorrow.',
        createdAt: hoursAgo(5),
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
    url: `https://github.com/${WEB}/actions/runs/9001`,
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
    url: `https://github.com/${WEB}/actions/runs/9000`,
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
    url: `https://github.com/${WEB}/actions/runs/8999`,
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
      url: `https://github.com/${WEB}/actions/runs/9001/job/71`,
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

// The failing verify job's log, by step, and the passing lint job's.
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

const findPull = (number: number) =>
  [...AUTHORED, ...REVIEWING, ...ENDED].find((item) => item.number === number);

// Labels put on or taken off from a pull request's page, kept until the demo restarts.
const editLabels = (method: string, path = '', body?: string) => {
  const added = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/labels$/.exec(path);
  const removed = /^repos\/[^/]+\/[^/]+\/issues\/(\d+)\/labels\/(.+)$/.exec(path);
  const node = findPull(Number(added?.[1] ?? removed?.[1]));

  if (!node) return false;

  const names = new Set(node.labels.nodes.map((label) => label.name));
  const input: unknown = method === 'POST' && body ? JSON.parse(body) : undefined;

  if (input && typeof input === 'object' && 'labels' in input && Array.isArray(input.labels))
    for (const name of input.labels) names.add(String(name));

  if (method === 'DELETE' && removed?.[2]) names.delete(decodeURIComponent(removed[2]));

  node.labels = labelled([...names]);

  return true;
};

// A pull request's description saved from its page, kept until the demo restarts.
const editDescription = (path = '', body?: string) => {
  const edited = /^repos\/[^/]+\/[^/]+\/pulls\/(\d+)$/.exec(path);
  const input: unknown = edited?.[1] && body ? JSON.parse(body) : undefined;

  if (
    edited?.[1] &&
    input &&
    typeof input === 'object' &&
    'body' in input &&
    typeof input.body === 'string'
  )
    descriptions.set(Number(edited[1]), input.body);
};

// The demo's GitHub GraphQL: a pull request, reviewer candidates, review requests and ticket searches.
const demoGraphql = (args: string[]) => {
  const query = args.find((arg) => arg.startsWith('query=')) ?? '';
  const number = args.find((arg) => arg.startsWith('number='));

  // People to ask for a review: one suggestion, then the demo's people.
  if (query.includes('assignableUsers'))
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

  // A review thread looked up before it's resolved, then resolved.
  const thread = /^id=demo-thread-(\d+)$/.exec(args.find((arg) => arg.startsWith('id=')) ?? '');

  if (thread?.[1] && query.includes('resolveReviewThread')) {
    resolvedThreads.add(`demo-thread-${thread[1]}`);

    return JSON.stringify({ data: { resolveReviewThread: { thread: { isResolved: true } } } });
  }

  if (thread?.[1])
    return JSON.stringify({
      data: {
        node: {
          isResolved: resolvedThreads.has(`demo-thread-${thread[1]}`),
          viewerCanResolve: true,
          pullRequest: {
            number: Number(thread[1]),
            repository: findPull(Number(thread[1]))?.repository,
          },
        },
      },
    });

  if (number) {
    const node = findPull(Number(number.slice(7)));

    return JSON.stringify({
      data: {
        viewer: { login: 'cjohnson' },
        repository: { viewerPermission: 'ADMIN', pullRequest: node ? detail(node) : null },
      },
    });
  }

  if (query.includes('review-requested'))
    return JSON.stringify({ data: { search: { nodes: REVIEWING } } });

  // A ticket's pull requests: the search names its key in quotes.
  const ticket = /^q="([^"]+)"/.exec(args.find((arg) => arg.startsWith('q=')) ?? '')?.[1];

  if (ticket)
    return JSON.stringify({
      data: {
        search: {
          nodes: [...AUTHORED, ...REVIEWING, ...ENDED].filter((node) =>
            node.headRefName.startsWith(`${ticket}-`),
          ),
        },
      },
    });

  return JSON.stringify({
    data: { viewer: { login: 'cjohnson', pullRequests: { nodes: AUTHORED } } },
  });
};

export const demoGh: GhCommand = async (args, options) => {
  if (args[0] === 'api' && args[1] === 'graphql') return demoGraphql(args);

  if (args[0] === 'api' && /^repos\/[^/]+\/[^/]+\/labels\?/.test(args[1] ?? ''))
    return JSON.stringify(LABELS);

  if (
    args[0] === 'api' &&
    args[1] === '--method' &&
    editLabels(args[2] ?? '', args[3], options?.input)
  )
    return '{}';

  if (args[0] === 'api' && args[2] === 'PATCH') {
    editDescription(args[3], options?.input);

    return '{}';
  }

  // The demo accepts comments and reviews without sending them anywhere.
  if (args[0] === 'api' || (args[0] === 'pr' && args[1] === 'comment')) return '{}';

  if (args[0] === 'pr' && args[1] === 'diff') return PATCH;

  if (args[0] === 'run' && args[1] === 'list')
    return JSON.stringify(args.includes(WEB) ? RUNS : []);

  if (args[0] === 'run' && args[1] === 'view') return JSON.stringify(runDetail(Number(args[2])));

  throw new Error('Unexpected demo gh command.');
};

export const DEMO_JIRA_SITE = 'https://jira.aperture.example';

// Aperture's Test Chambers team: Chell, who owns the demo, two engineers, a product manager, QA
// and design.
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

const doc = (text: string) => ({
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

// Each sub-task's parent, by key.
const PARENTS = new Map<string, string>();

// A sub-task of `parent`, which Jira types as one.
const subtask = (parent: string, ...[key, summary, status, assignee]: Parameters<typeof issue>) => {
  const item = issue(key, summary, status, assignee);

  PARENTS.set(key, parent);

  return { ...item, fields: { ...item.fields, issuetype: { name: 'Sub-task', subtask: true } } };
};

// A story split into sub-tasks that have moved on from it: Ready for QA shares its Code Review
// column, so only the three in other columns are cards of their own, and one is done.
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
  // After the eight the Link picker suggests, yet still the card in QA's QA Passed lane.
  issue('TEST-423', 'Remove the legacy checkout feature flag', 'QA Passed', 'doug'),
  // Off the Sprint board's lanes, so only the Gel and Core boards show them.
  issue('GEL-77', 'Keep the cart when the app goes offline', 'Selected for Development', 'cave'),
  issue('GEL-81', 'Show order status in a push notification', 'In Review', 'caroline'),
  issue('GEL-84', 'Support dark mode on the receipt screen', 'Backlog'),
  issue('CORE-31', 'Rotate the payments service certificates', 'Blocked', 'doug'),
  // The Sprint board's backlog, which its Jira page hides until shown.
  issue('TEST-440', 'Let test subjects pick their own chamber music', 'Solutioning'),
  issue('TEST-442', 'Archive chamber results older than a year', 'Solutioning', 'rick'),
  issue('TEST-445', 'Translate the safety briefing into Portuguese', 'Solutioning'),
  issue('TEST-450', 'Export chamber results as a spreadsheet', 'Code Review', 'cave'),
  ...EXPORT_SUBTASKS,
];

type DemoIssue = (typeof ISSUES)[number];

const isSubtask = ({ key }: DemoIssue) => PARENTS.has(key);

// The issue as Jira answers it, naming its parent as it stands now and listing its sub-tasks.
const answer = (item: DemoIssue) => {
  const parent = ISSUES.find(({ key }) => key === PARENTS.get(item.key));

  const subtasks = ISSUES.filter(({ key }) => PARENTS.get(key) === item.key).map(
    ({ key, fields }) => ({
      key,
      fields: {
        summary: fields.summary,
        status: demoStatusWithCategory(fields.status.name),
        issuetype: fields.issuetype,
        priority: fields.priority,
      },
    }),
  );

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

// Which issue types the JQL asks for: the board's cards, its sub-tasks, or any.
const typeFilter = (jql: string) => {
  if (jql.includes('issuetype NOT IN subTaskIssueTypes()'))
    return (item: DemoIssue) => !isSubtask(item);

  if (jql.includes('issuetype IN subTaskIssueTypes()')) return isSubtask;

  return () => true;
};

// The issues a board's JQL asks for, by its projects and statuses.
const boardIssues = (jql: string) => {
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

  return ISSUES.filter(
    (item) =>
      keys.includes(item.key.split('-')[0] ?? '') &&
      typed(item) &&
      (!wanted.size || wanted.has(status(item).name) || wanted.has(status(item).id ?? '')),
  ).map(answer);
};

// A tinted circle with initials stands in for each person's photo.
const avatarSvg = (id: Person) => {
  const { name, color } = PEOPLE[id];

  const initials = name
    .split(' ')
    .map((part) => part[0])
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" rx="24" fill="${color}"/><text x="24" y="30" font-family="system-ui" font-size="18" font-weight="600" text-anchor="middle" fill="#1b1f24">${initials}</text></svg>`;
};

export const demoJiraRest: JiraRest = {
  site: async () => DEMO_JIRA_SITE,
  avatar: async (url) => {
    const id = /\/avatars\/(\w+)\.png$/.exec(url)?.[1] as Person | undefined;

    if (!id || !(id in PEOPLE)) throw new Error('Unknown demo avatar.');

    return {
      body: new TextEncoder().encode(avatarSvg(id)).buffer as ArrayBuffer,
      type: 'image/svg+xml',
    };
  },
  attachment: async () => {
    throw new Error('The demo has no attachments.');
  },
  request: async (path, options = {}) => {
    if (options.api === 'agile') return demoBoardRequest(path) ?? {};

    if (path === '/status') return demoStatuses();

    if (path === '/myself') return user('chell');

    if (path.startsWith('/user/assignable/search')) {
      const query = new URL(path, DEMO_JIRA_SITE).searchParams.get('query')?.toLowerCase() ?? '';

      return (Object.keys(PEOPLE) as Person[])
        .filter((id) => PEOPLE[id].name.toLowerCase().includes(query))
        .map(user);
    }

    if (path === '/search/jql') {
      const jql = String((options.body as { jql?: string } | undefined)?.jql ?? '');
      const key = /^key = (\S+)/.exec(jql)?.[1];
      const text = /text ~ "(.+)"/.exec(jql)?.[1]?.toLowerCase();

      if (key) return { issues: ISSUES.filter((item) => item.key === key).map(answer) };

      if (text)
        return {
          issues: ISSUES.filter((item) => item.fields.summary.toLowerCase().includes(text)).map(
            answer,
          ),
        };

      return { issues: boardIssues(jql) };
    }

    // The demo accepts comments and assignees without sending them anywhere, and keeps status
    // moves in memory so the board shows them.
    if (/^\/issue\/[A-Z]+-\d+\/(comment|assignee)$/.test(path)) return {};

    const moving = /^\/issue\/([A-Z]+-\d+)\/transitions$/.exec(path)?.[1];

    if (moving) {
      const moved = ISSUES.find((item) => item.key === moving);

      // Jira lists the moves the issue's workflow has from where it is.
      if (options.method !== 'POST')
        return {
          transitions: demoTransitions(moved?.fields.status.name ?? '').map(({ id, status }) => ({
            id,
            name: `Move to ${status}`,
            to: { name: status },
          })),
        };

      const status = demoTransitionStatus(
        String((options.body as { transition?: { id?: string } }).transition?.id),
      );

      if (status && moved) moved.fields.status = demoStatus(status);

      return {};
    }

    // A description saved from the issue page stays until the demo restarts.
    const described = ISSUES.find((item) => path === `/issue/${item.key}`);

    if (described && options.method === 'PUT') {
      described.fields.description = (
        options.body as { fields: { description: DemoIssue['fields']['description'] } }
      ).fields.description;

      return {};
    }

    const found = ISSUES.find((item) => path.startsWith(`/issue/${item.key}?`));

    if (!found && /^\/issue\/[A-Z]+-\d+\?/.test(path)) throw new JiraNotFound(JIRA_READ_FAILED);

    if (!found) throw new Error('Unknown demo Jira request.');

    // The demo's owner can edit every description, which Jira says through the edit metadata.
    return { ...answer(found), editmeta: { fields: { description: {} } } };
  },
};

const DemoSearchSchema = z.object({
  issues: z.array(
    z.looseObject({
      fields: z.looseObject({ assignee: z.nullable(z.object({ accountId: z.string() })) }),
    }),
  ),
});

/**
 * Jira intake's read, in place of the jira CLI the demo doesn't have: Chell's tickets in the Sprint
 * board's building lane, so moving one of hers to In Progress starts it on the next poll.
 */
export const demoJiraReader: JiraReader = async (signal) => {
  const jql = jiraInProgressJql(DEMO_JIRA_BOARD);

  if (!jql) return [];

  const { issues } = DemoSearchSchema.parse(
    await demoJiraRest.request('/search/jql', { method: 'POST', body: { jql }, signal }),
  );

  return parseJiraIssues(
    JSON.stringify(issues.filter(({ fields }) => fields.assignee?.accountId === 'demo-chell')),
  );
};
