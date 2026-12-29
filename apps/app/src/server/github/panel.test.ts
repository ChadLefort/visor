import { afterEach, expect, mock, setSystemTime, spyOn, test } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parsePatchFiles } from '@pierre/diffs';
import { eventually } from '@visor/testing/eventually.fixture';

import { ghAt } from './commands';
import type { GhCommand } from './commands';
import { ghFailure, GithubFailure } from './failures';
import { createGithubPanel } from './panel';

const node = (number: number, repository = 'example/site', state = 'SUCCESS') => ({
  number,
  title: `Change ${number}`,
  url: `https://github.com/${repository}/pull/${number}`,
  isDraft: false,
  state: 'OPEN',
  updatedAt: '2026-10-20T10:00:00Z',
  headRefName: `branch-${number}`,
  baseRefName: 'main',
  additions: 10,
  deletions: 2,
  reviewDecision: 'CHANGES_REQUESTED',
  mergeable: 'CONFLICTING',
  author: { login: 'owner' },
  repository: { nameWithOwner: repository },
  commits: { nodes: [{ commit: { statusCheckRollup: { state } } }] },
});

const fake = (respond: (args: string[]) => unknown) => {
  const calls: string[][] = [];

  const command: GhCommand = async (args) => {
    calls.push(args);

    const value = respond(args);

    return typeof value === 'string' ? value : JSON.stringify(value);
  };

  return { calls, panel: createGithubPanel(command) };
};

const authored = (nodes: object[]) => ({
  data: { viewer: { login: 'owner', pullRequests: { nodes } } },
});

const requested = (nodes: object[]) => ({
  data: { viewer: { login: 'owner' }, search: { nodes } },
});

const query = (args: string[]) => args.find((arg) => arg.startsWith('query=')) ?? '';

test('pull request lists map review, merge and check states, and skip unknown and archived repositories', async () => {
  const { panel } = fake((args) =>
    query(args).includes('pullRequests(states: OPEN')
      ? authored([
          {
            ...node(1),
            stackEntry: { position: 2, stack: { number: 7, size: 3 } },
          },
          node(2, 'bad repo'),
          {
            ...node(4, 'example/old'),
            repository: { nameWithOwner: 'example/old', isArchived: true },
          },
          {},
        ])
      : requested([node(3, 'example/api', 'PENDING')]),
  );

  const pulls = await panel.readPulls();

  expect(pulls.login).toBe('owner');
  expect(pulls.authored).toEqual([
    expect.objectContaining({
      repository: 'example/site',
      number: 1,
      review: 'changes',
      mergeable: 'conflicting',
      checks: 'passed',
      stack: { number: 7, position: 2, size: 3 },
      stage: 'changes',
      statusLabel: 'Changes requested',
    }),
  ]);
  expect(pulls.reviewing[0]).toMatchObject({
    repository: 'example/api',
    checks: 'running',
  });
  expect(pulls.reviewing[0]).not.toHaveProperty('stack');
});

test('list pull requests say whether the viewer can change them, as GitHub answers', async () => {
  const { calls, panel } = fake((args) =>
    query(args).includes('pullRequests(states: OPEN')
      ? authored([{ ...node(1), viewerCanUpdate: true }])
      : requested([{ ...node(2, 'example/api'), viewerCanUpdate: false }, node(3, 'example/api')]),
  );

  const pulls = await panel.readPulls();

  expect(calls.every((args) => query(args).includes('viewerCanUpdate'))).toBe(true);
  expect(pulls.authored.map((pull) => pull.editable)).toEqual([true]);
  expect(pulls.reviewing.map((pull) => pull.editable)).toEqual([false, false]);
});

// GitHub works mergeability out lazily: a list answers UNKNOWN (or null) until it has, and a push
// to the base branch can turn a clean pull request CONFLICTING without the pull request changing.
test('the next poll reads mergeability again, so unknown and clean pull requests can turn conflicting', async () => {
  let answers = [
    { ...node(5), mergeable: 'UNKNOWN' },
    { ...node(6), mergeable: null },
    { ...node(7), mergeable: 'MERGEABLE' },
  ];

  const { panel } = fake((args) =>
    query(args).includes('pullRequests(states: OPEN') ? authored(answers) : requested([]),
  );

  const mergeable = async () =>
    (await panel.readPulls()).authored.map((pull) => [pull.number, pull.mergeable]);

  try {
    setSystemTime(new Date('2026-11-10T19:00:00Z'));
    expect(await mergeable()).toEqual([
      [5, 'unknown'],
      [6, 'unknown'],
      [7, 'mergeable'],
    ]);

    answers = answers.map((item) => ({ ...item, mergeable: 'CONFLICTING' }));
    setSystemTime(new Date('2026-11-10T19:01:00Z'));
    expect(await mergeable()).toEqual([
      [5, 'conflicting'],
      [6, 'conflicting'],
      [7, 'conflicting'],
    ]);
  } finally {
    setSystemTime();
  }
});

test.each(['merged', 'closed'] as const)(
  '%s history selects the exact authored state, caches separately, and never reads review requests',
  async (state) => {
    const { panel, calls } = fake((args) => {
      if (args[0] === 'pr') return '';

      return authored([
        node(1),
        { ...node(2), isDraft: true },
        { ...node(3), state: 'MERGED' },
        { ...node(4), state: 'CLOSED', isDraft: true },
        {
          ...node(5),
          state: state.toUpperCase(),
          repository: { nameWithOwner: 'example/old', isArchived: true },
        },
      ]);
    });

    const history = await panel.readPulls(undefined, state);

    expect(history.login).toBe('owner');
    expect(history.reviewing).toEqual([]);
    expect(history.authored).toEqual([
      expect.objectContaining({
        number: state === 'merged' ? 3 : 4,
        state,
        draft: state === 'closed',
      }),
    ]);
    expect(calls).toHaveLength(1);
    expect(query(calls[0] ?? [])).toContain(
      `pullRequests(states: ${state.toUpperCase()}, first: 50`,
    );
    await panel.readPulls(undefined, state);
    expect(calls).toHaveLength(1);

    await panel.readRuns();
    expect(query(calls[1] ?? [])).toContain('pullRequests(states: OPEN');
    expect(calls.some((args) => query(args).includes('search('))).toBe(false);

    await panel.comment('example/site', 1, 'Thanks');
    await panel.readPulls(undefined, state);
    expect(
      calls.filter((args) => query(args).includes(`states: ${state.toUpperCase()}`)),
    ).toHaveLength(2);
  },
);

test('history respects the configured repository scope and retries failed reads', async () => {
  let failed = true;

  const panel = createGithubPanel(
    async () => {
      if (failed) return 'not json';

      return JSON.stringify(
        authored([
          { ...node(1, 'owner/site'), state: 'MERGED' },
          { ...node(2, 'example/site'), state: 'MERGED' },
        ]),
      );
    },
    undefined,
    async () => 'mine',
  );

  await expect(panel.readPulls(undefined, 'merged')).rejects.toThrow('GitHub read failed.');
  failed = false;
  expect((await panel.readPulls(undefined, 'merged')).authored.map((pull) => pull.number)).toEqual([
    1,
  ]);
});

test('review requests hide approved pull requests and the viewer approval, unless their review is requested again', async () => {
  const opinion = (login: string, state: string) => ({
    author: { login },
    state,
  });

  let reviews = [opinion('OWNER', 'APPROVED')];
  let requests: { requestedReviewer: { login?: string; slug?: string } }[] = [];
  let updatedAt = '2026-11-01T12:00:00Z';

  const { panel, calls } = fake((args) =>
    query(args).includes('pullRequests(states: OPEN')
      ? authored([])
      : requested([
          {
            ...node(1),
            updatedAt,
            latestOpinionatedReviews: { nodes: reviews },
            reviewRequests: { nodes: requests },
          },
          {
            ...node(2),
            reviewDecision: 'APPROVED',
            latestOpinionatedReviews: {
              nodes: [opinion('someone-else', 'APPROVED')],
            },
          },
          { ...node(3), latestOpinionatedReviews: null, reviewRequests: null },
        ]),
  );

  const numbers = async () => (await panel.readPulls()).reviewing.map((pull) => pull.number);

  expect(await numbers()).toEqual([3]);
  expect(calls.filter((args) => query(args).includes('search('))).toHaveLength(1);
  updatedAt = '2026-11-02T12:00:00Z';
  expect(await numbers()).toEqual([3]);

  requests = [{ requestedReviewer: { slug: 'team' } }];
  expect(await numbers()).toEqual([3]);
  requests = [{ requestedReviewer: { login: 'Owner' } }];
  expect(await numbers()).toEqual([1, 3]);

  requests = [];
  reviews = [opinion('owner', 'DISMISSED')];
  expect(await numbers()).toEqual([1, 3]);
  reviews = [opinion('owner', 'CHANGES_REQUESTED')];
  expect(await numbers()).toEqual([1, 3]);
});

test('a dismissed required review returns even without a pending review request, without duplicates', async () => {
  const review = (login: string, state: string) => ({
    author: { login },
    state,
  });

  const dismissed = {
    ...node(1),
    reviewDecision: 'REVIEW_REQUIRED',
    reviews: { nodes: [review('owner', 'DISMISSED')] },
  };

  const { panel, calls } = fake((args) =>
    query(args).includes('pullRequests(states: OPEN')
      ? authored([])
      : {
          data: {
            viewer: { login: 'owner' },
            search: { nodes: [node(2)] },
            reviewed: {
              nodes: [
                dismissed,
                { ...dismissed, number: 2 },
                { ...dismissed, number: 3, reviewDecision: 'APPROVED' },
                {
                  ...dismissed,
                  number: 4,
                  reviews: { nodes: [review('other', 'DISMISSED')] },
                },
                {
                  ...dismissed,
                  number: 5,
                  reviews: {
                    nodes: [review('owner', 'DISMISSED'), review('owner', 'APPROVED')],
                  },
                  latestOpinionatedReviews: {
                    nodes: [review('owner', 'APPROVED')],
                  },
                },
                {
                  ...dismissed,
                  number: 6,
                  reviews: {
                    nodes: [review('owner', 'DISMISSED'), review('owner', 'CHANGES_REQUESTED')],
                  },
                },
              ],
            },
          },
        },
  );

  expect((await panel.readPulls()).reviewing.map((pull) => pull.number)).toEqual([2, 1]);
  expect(query(calls[1] ?? [])).toContain('reviewed-by:@me review:required');
});

test.each(['search', 'reviewed'])(
  '%s review results exclude drafts and stale closed or merged PRs while retaining authored drafts',
  async (source) => {
    const candidates = [
      node(1),
      { ...node(2), isDraft: true },
      { ...node(3), state: 'CLOSED' },
      { ...node(4), state: 'MERGED' },
    ].map((pull) => ({
      ...pull,
      reviewDecision: 'REVIEW_REQUIRED',
      reviewRequests: { nodes: [{ requestedReviewer: { login: 'owner' } }] },
      reviews: { nodes: [{ author: { login: 'owner' }, state: 'DISMISSED' }] },
    }));

    const { panel } = fake((args) =>
      query(args).includes('pullRequests(states: OPEN')
        ? authored([{ ...node(2), isDraft: true }])
        : {
            data: {
              viewer: { login: 'owner' },
              [source]: { nodes: candidates },
            },
          },
    );

    const pulls = await panel.readPulls();

    expect(pulls.reviewing.map((pull) => pull.number)).toEqual([1]);
    expect(pulls.authored).toEqual([
      expect.objectContaining({ number: 2, draft: true, state: 'open' }),
    ]);
  },
);

test('an empty review request search after results is asked again before it is believed', async () => {
  const answers = [[node(3, 'example/api')], [], [node(3, 'example/api')], [], [], []];

  const { calls, panel } = fake((args) =>
    query(args).includes('pullRequests(states: OPEN')
      ? authored([])
      : requested(answers.shift() ?? []),
  );

  const searches = () => calls.filter((args) => query(args).includes('search(')).length;

  const reviewing = async () => (await panel.readPulls()).reviewing.map((pull) => pull.number);

  expect(await reviewing()).toEqual([3]);
  expect(searches()).toBe(1);

  expect(await reviewing()).toEqual([3]);
  expect(searches()).toBe(3);

  expect(await reviewing()).toEqual([]);
  expect(searches()).toBe(6);
  await panel.readPulls();
  expect(searches()).toBe(7);
});

test('a dismissed review shows beside an empty review request search', async () => {
  let searches = 0;

  const dismissed = {
    ...node(5),
    reviewDecision: 'REVIEW_REQUIRED',
    reviews: { nodes: [{ author: { login: 'owner' }, state: 'DISMISSED' }] },
  };

  const { panel } = fake((args) => {
    if (query(args).includes('pullRequests(states: OPEN')) return authored([]);

    searches += 1;

    return {
      data: {
        viewer: { login: 'owner' },
        search: { nodes: [] },
        reviewed: { nodes: [dismissed] },
      },
    };
  });

  expect((await panel.readPulls()).reviewing.map((pull) => pull.number)).toEqual([5]);
  expect(searches).toBe(1);
});

test('the pulls and runs views share one read of the owner pull requests until a write', async () => {
  const { calls, panel } = fake((args) => {
    if (query(args).includes('pullRequests(states: OPEN')) return authored([node(1)]);

    if (args[0] === 'api') return requested([node(3, 'example/api')]);

    return [];
  });

  const reads = () => calls.filter((args) => query(args).includes('pullRequests(states: OPEN'));

  await Promise.all([panel.readPulls(), panel.readRuns()]);
  await panel.readRuns();
  expect(reads()).toHaveLength(1);
  expect(calls.filter((args) => query(args).includes('search('))).toHaveLength(1);

  await panel.comment('example/site', 1, 'Thanks');
  await panel.readPulls();
  expect(reads()).toHaveLength(2);

  await panel.merge('example/site', 1, { method: 'SQUASH', head: HEAD });
  await panel.readRuns();
  expect(reads()).toHaveLength(3);
});

test('a failed read of the owner pull requests is asked again next time', async () => {
  let fail = true;

  const { panel } = fake((args) => {
    if (!query(args).includes('pullRequests(states: OPEN')) return requested([]);

    if (fail) return 'not json';

    return authored([node(1)]);
  });

  await expect(panel.readRuns()).rejects.toThrow('GitHub read failed.');
  fail = false;
  expect((await panel.readPulls()).authored.map((pull) => pull.number)).toEqual([1]);
});

const detailReviews = {
  nodes: [
    {
      author: { login: 'sam' },
      body: '',
      state: 'COMMENTED',
      submittedAt: '2026-10-20T09:00:00Z',
    },
    {
      author: { login: 'ana', avatarUrl: 'https://example.com/ana.png' },
      authorAssociation: 'MEMBER',
      body: '',
      state: 'APPROVED',
      submittedAt: '2026-10-20T11:00:00Z',
    },
  ],
};

const detailChecks = {
  nodes: [
    {
      commit: {
        statusCheckRollup: {
          contexts: {
            nodes: [
              {
                name: 'verify',
                status: 'COMPLETED',
                conclusion: 'TIMED_OUT',
                checkSuite: { workflowRun: { workflow: { name: 'CI' } } },
              },
              { name: 'e2e', status: 'IN_PROGRESS', conclusion: null },
              {
                context: 'deploy',
                state: 'ERROR',
                targetUrl: 'https://example.com',
              },
            ],
          },
        },
      },
    },
  ],
};

const actionsCheck = (run: number, conclusion: string, workflow: number, name: string) => ({
  name: 'unit',
  status: 'COMPLETED',
  conclusion,
  detailsUrl: `https://github.com/acme/app/actions/runs/${run}/job/${run + 10}`,
  checkSuite: { conclusion, workflowRun: { workflow: { name, databaseId: workflow } } },
});

const HEAD = 'a'.repeat(40);

const detailRequests = {
  nodes: [
    {
      requestedReviewer: {
        login: 'sam',
        avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
      },
    },
    {
      requestedReviewer: {
        name: 'frontend',
        slug: 'frontend-team',
        avatarUrl: 'https://example.com/team.png',
      },
    },
    { requestedReviewer: {} },
  ],
};

const detailLatestReviews = {
  nodes: [
    { author: { login: 'sam' }, state: 'COMMENTED' },
    { author: { login: 'ana' }, state: 'APPROVED' },
    { author: { login: 'lee' }, state: 'DISMISSED' },
  ],
};

const pullDetail = () => ({
  data: {
    repository: {
      mergeCommitAllowed: false,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true,
      viewerDefaultMergeMethod: 'MERGE',
      pullRequest: {
        ...node(4),
        body: 'Summary',
        viewerCanUpdate: true,
        author: {
          login: 'owner',
          avatarUrl: 'https://avatars.githubusercontent.com/u/9?v=4',
        },
        headRefOid: HEAD,
        mergeStateStatus: 'UNSTABLE',
        viewerCanMergeAsAdmin: false,
        stack: {
          number: 7,
          baseRefName: 'main',
          entries: {
            nodes: [
              {
                position: 2,
                pullRequest: { ...node(4), state: 'OPEN', mergeStateStatus: 'BLOCKED' },
              },
              { position: 1, pullRequest: { ...node(3), state: 'MERGED' } },
            ],
          },
        },
        comments: {
          nodes: [
            {
              author: {
                login: 'sam',
                avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4',
              },
              // Someone who once had a commit merged, which gives no say over the repository.
              authorAssociation: 'CONTRIBUTOR',
              body: 'Later',
              createdAt: '2026-10-20T12:00:00Z',
            },
            {
              author: { login: 'github-actions[bot]' },
              body: 'Coverage report',
              createdAt: '2026-10-20T13:00:00Z',
            },
            {
              author: { login: 'github-actions' },
              body: ' ',
              createdAt: '2026-10-20T14:00:00Z',
            },
          ],
        },
        reviewThreads: {
          nodes: [
            {
              id: 'PRRT_a',
              path: 'src/a.ts',
              line: 12,
              diffSide: 'RIGHT',
              isOutdated: false,
              viewerCanResolve: true,
              viewerCanReply: true,
            },
            {
              id: 'PRRT_b',
              path: 'src/b.ts',
              line: null,
              originalLine: 4,
              diffSide: 'RIGHT',
              isOutdated: true,
              isResolved: true,
              viewerCanResolve: true,
              viewerCanUnresolve: true,
            },
          ],
        },
        reviews: detailReviews,
        reviewRequests: detailRequests,
        latestReviews: detailLatestReviews,
        checks: detailChecks,
      },
    },
  },
});

test('marking ready rechecks the draft, uses explicit gh arguments and refreshes authored pulls', async () => {
  const detail = pullDetail();

  detail.data.repository.pullRequest.isDraft = true;

  const { calls, panel } = fake((args) => {
    if (query(args).includes('pullRequests(states: OPEN')) return authored([node(4)]);

    if (query(args).includes('search(')) return requested([node(3)]);

    if (args[0] === 'pr') return '';

    return detail;
  });

  await panel.readPulls();
  expect(calls.some((args) => args[0] === 'pr')).toBe(false);
  await panel.ready('example/site', 4);
  expect(calls.at(-1)).toEqual(['pr', 'ready', '4', '--repo', 'example/site']);
  expect(calls.at(-2)).toContain('number=4');
  await panel.readPulls();
  expect(calls.filter((args) => query(args).includes('pullRequests(states: OPEN'))).toHaveLength(2);
});

test.each([
  { state: 'CLOSED', isDraft: true, viewerCanUpdate: true },
  { state: 'MERGED', isDraft: true, viewerCanUpdate: true },
  { state: 'OPEN', isDraft: false, viewerCanUpdate: true },
  { state: 'OPEN', isDraft: true, viewerCanUpdate: false },
  { state: undefined, isDraft: true, viewerCanUpdate: true },
  { state: 'OPEN', isDraft: 'true', viewerCanUpdate: true },
  { state: 'OPEN', isDraft: true, viewerCanUpdate: 'true' },
])('marking ready refuses an unavailable draft: %j', async (state) => {
  const detail = pullDetail();

  Object.assign(detail.data.repository.pullRequest, state);

  const { calls, panel } = fake(() => detail);

  await expect(panel.ready('example/site', 4)).rejects.toThrow('Only an editable open draft');
  expect(calls.every((args) => args[0] === 'api')).toBe(true);
});

const threadNode = (extra: object = {}) => ({
  data: {
    node: {
      isResolved: false,
      viewerCanResolve: true,
      pullRequest: { number: 4, repository: { nameWithOwner: 'Example/Site' } },
      ...extra,
    },
  },
});

test('resolving a thread checks it belongs to the pull request, then resolves it by its id', async () => {
  const { calls, panel } = fake((args) =>
    query(args).startsWith('query=mutation') ? '{}' : threadNode(),
  );

  await panel.resolveThread('example/site', 4, 'PRRT_a');

  expect(calls).toHaveLength(2);
  expect(calls[0]).toContain('id=PRRT_a');
  expect(calls[1]).toEqual([
    'api',
    'graphql',
    '-f',
    'query=mutation ($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { isResolved } } }',
    '-f',
    'id=PRRT_a',
  ]);
});

test.each([
  { pullRequest: { number: 5, repository: { nameWithOwner: 'example/site' } } },
  { pullRequest: { number: 4, repository: { nameWithOwner: 'someone/else' } } },
  { isResolved: true },
  { viewerCanResolve: false },
  { pullRequest: null },
])('resolving refuses a thread from elsewhere or not open to the viewer: %j', async (extra) => {
  const { calls, panel } = fake(() => threadNode(extra));

  await expect(panel.resolveThread('example/site', 4, 'PRRT_a')).rejects.toThrow(
    'Only an open thread on this pull request can be resolved',
  );
  expect(calls).toHaveLength(1);
});

test('reopening a resolved thread checks it belongs to the pull request, then unresolves it', async () => {
  const { calls, panel } = fake((args) =>
    query(args).startsWith('query=mutation')
      ? '{}'
      : threadNode({ isResolved: true, viewerCanUnresolve: true }),
  );

  await panel.unresolveThread('example/site', 4, 'PRRT_a');

  expect(calls).toHaveLength(2);
  expect(query(calls[1] ?? [])).toContain('unresolveReviewThread(input: { threadId: $id })');
  expect(calls[1]).toContain('id=PRRT_a');
});

test.each([
  { isResolved: false, viewerCanUnresolve: true },
  { isResolved: true, viewerCanUnresolve: false },
  {
    isResolved: true,
    viewerCanUnresolve: true,
    pullRequest: { number: 5, repository: { nameWithOwner: 'example/site' } },
  },
])(
  'reopening refuses a thread that is open, locked to the viewer or elsewhere: %j',
  async (extra) => {
    const { calls, panel } = fake(() => threadNode(extra));

    await expect(panel.unresolveThread('example/site', 4, 'PRRT_a')).rejects.toThrow(
      'Only a resolved thread on this pull request can be reopened',
    );
    expect(calls).toHaveLength(1);
  },
);

test('a reply goes to the thread as the owner wrote it, once the thread takes replies', async () => {
  const body = 'Fixed in the last commit.\n\n@someone -F @file stays text';

  const { calls, panel } = fake((args) =>
    query(args).startsWith('query=mutation') ? '{}' : threadNode({ viewerCanReply: true }),
  );

  await panel.replyToThread('example/site', 4, { thread: 'PRRT_a', body });

  expect(calls).toHaveLength(2);
  expect(query(calls[1] ?? [])).toContain('addPullRequestReviewThreadReply');
  expect(calls[1]).toContain('id=PRRT_a');
  expect(calls[1]?.at(-2)).toBe('-f');
  expect(calls[1]?.at(-1)).toBe(`body=${body}`);
});

test.each([
  { viewerCanReply: false },
  {
    viewerCanReply: true,
    pullRequest: { number: 4, repository: { nameWithOwner: 'someone/else' } },
  },
  { viewerCanReply: true, pullRequest: null },
])('a reply is refused for a thread that takes none or is elsewhere: %j', async (extra) => {
  const { calls, panel } = fake(() => threadNode(extra));

  await expect(
    panel.replyToThread('example/site', 4, { thread: 'PRRT_a', body: 'Thanks' }),
  ).rejects.toThrow('Only a thread on this pull request that takes replies can be answered');
  expect(calls).toHaveLength(1);
});

test('converting to draft rechecks state and uses gh ready --undo', async () => {
  const detail = pullDetail();
  const { calls, panel } = fake((args) => (args[0] === 'pr' ? '' : detail));

  detail.data.repository.pullRequest.isDraft = false;
  await panel.draft('example/site', 4);
  expect(calls.at(-1)).toEqual(['pr', 'ready', '4', '--repo', 'example/site', '--undo']);
});

test.each([
  { state: 'CLOSED', isDraft: false, viewerCanUpdate: true },
  { state: 'MERGED', isDraft: false, viewerCanUpdate: true },
  { state: 'OPEN', isDraft: true, viewerCanUpdate: true },
  { state: 'OPEN', isDraft: false, viewerCanUpdate: false },
  { state: 'OPEN', isDraft: undefined, viewerCanUpdate: true },
])('converting to draft refuses unavailable pulls: %j', async (state) => {
  const detail = pullDetail();

  Object.assign(detail.data.repository.pullRequest, state);

  const { calls, panel } = fake(() => detail);

  await expect(panel.draft('example/site', 4)).rejects.toThrow('Only an editable open non-draft');
  expect(calls.every((args) => args[0] === 'api')).toBe(true);
});

test('marking ready never writes after a failed read and sanitizes a failed write', async () => {
  const unreadable = fake(() => 'not JSON');

  await expect(unreadable.panel.ready('example/site', 4)).rejects.toThrow('GitHub read failed');
  expect(unreadable.calls).toHaveLength(1);

  const detail = pullDetail();

  detail.data.repository.pullRequest.isDraft = true;

  const failed = fake((args) => {
    if (args[0] === 'pr') throw new Error('secret response');

    return detail;
  });

  await expect(failed.panel.ready('example/site', 4)).rejects.toThrow("GitHub didn't accept that.");
  expect(failed.calls).toHaveLength(2);
});

test('a pull request opened again soon asks gh once, and afresh after a change to it', async () => {
  const { calls, panel } = fake(pullDetail);

  await panel.readPull('example/site', 4);
  await panel.readPull('example/site', 4);
  expect(calls).toHaveLength(1);

  await panel.comment('example/site', 4, 'Looks right.');

  const changed = calls.length;

  await panel.readPull('example/site', 4);
  expect(calls).toHaveLength(changed + 1);
});

test('a pull request detail orders the conversation and leaves out empty reviews', async () => {
  const { calls, panel } = fake(pullDetail);

  const detail = await panel.readPull('example/site', 4);

  expect(calls[0]).toContain('number=4');
  expect(detail.merge).toEqual({
    methods: ['SQUASH', 'REBASE'],
    preferred: 'SQUASH',
    status: 'unstable',
    bypass: false,
    head: HEAD,
  });
  expect(detail.stack).toEqual({
    number: 7,
    base: 'main',
    pulls: [
      {
        number: 3,
        title: 'Change 3',
        branch: 'branch-3',
        state: 'merged',
        draft: false,
        position: 1,
        status: 'unknown',
        stage: 'merged',
        statusLabel: 'Merged',
      },
      {
        number: 4,
        title: 'Change 4',
        branch: 'branch-4',
        state: 'open',
        draft: false,
        position: 2,
        status: 'blocked',
        stage: 'review',
        statusLabel: 'Open',
      },
    ],
  });
  expect(detail.checks).toEqual([
    { name: 'verify', workflow: 'CI', state: 'failed', url: undefined },
    { name: 'e2e', workflow: undefined, state: 'running', url: undefined },
    { name: 'deploy', state: 'failed', url: 'https://example.com' },
  ]);
  expect(
    detail.threads.map((thread) => [
      thread.id,
      thread.path,
      thread.line,
      thread.outdated,
      thread.resolvable,
      thread.unresolvable,
      thread.replyable,
    ]),
  ).toEqual([
    ['PRRT_a', 'src/a.ts', 12, false, true, false, true],
    ['PRRT_b', 'src/b.ts', 4, true, false, true, false],
  ]);
  expect(detail.pull.editable).toBe(true);
  expect(detail.authorAvatar).toBe('https://avatars.githubusercontent.com/u/9?v=4');
  expect(
    detail.comments.map((comment) => [
      comment.author,
      comment.review,
      comment.avatar,
      comment.collaborator,
      comment.collapsed,
    ]),
  ).toEqual([
    ['ana', 'approved', undefined, true, undefined],
    ['sam', undefined, 'https://avatars.githubusercontent.com/u/1?v=4', undefined, undefined],
    ['github-actions[bot]', undefined, undefined, undefined, true],
    ['github-actions', undefined, undefined, undefined, undefined],
  ]);
  expect(detail.reviewers).toEqual([
    {
      login: 'sam',
      avatar: 'https://avatars.githubusercontent.com/u/1?v=4',
      state: 'requested',
    },
    { login: 'frontend', state: 'requested', team: 'frontend-team' },
    { login: 'ana', state: 'approved' },
  ]);
});

test('deleted or missing comment and review authors fall back to ghost without an avatar', async () => {
  const response = pullDetail();
  const pullRequest = response.data.repository.pullRequest;

  pullRequest.comments = {
    nodes: [
      {
        author: null as unknown as { login: string; avatarUrl: string },
        authorAssociation: 'NONE',
        body: 'From a deleted account',
        createdAt: '2026-10-20T12:00:00Z',
      },
    ],
  };
  pullRequest.reviews = {
    nodes: [
      {
        author: { login: '' },
        body: 'Needs a pass',
        state: 'CHANGES_REQUESTED',
        submittedAt: '2026-10-20T13:00:00Z',
      },
    ],
  };
  Object.assign(pullRequest.reviewThreads.nodes[0], {
    comments: {
      nodes: [{ author: null, body: 'Inline note', createdAt: '2026-10-20T12:30:00Z' }],
    },
  });

  const { panel } = fake(() => response);
  const detail = await panel.readPull('example/site', 4);

  expect(detail.comments).toEqual([
    {
      author: 'ghost',
      body: 'From a deleted account',
      createdAt: '2026-10-20T12:00:00Z',
    },
    {
      author: 'ghost',
      body: 'Needs a pass',
      createdAt: '2026-10-20T13:00:00Z',
      review: 'changes',
    },
  ]);
  expect(detail.threads[0]?.comments).toEqual([
    {
      author: 'ghost',
      body: 'Inline note',
      createdAt: '2026-10-20T12:30:00Z',
    },
  ]);
});

test('the cancelled copy of a workflow that a newer run replaced is not one of the checks', async () => {
  const detail = pullDetail();

  Object.assign(detail.data.repository.pullRequest, {
    checks: {
      nodes: [
        {
          commit: {
            statusCheckRollup: {
              contexts: {
                nodes: [
                  actionsCheck(6, 'CANCELLED', 100, 'CI'),
                  actionsCheck(7, 'SUCCESS', 100, 'CI'),
                  actionsCheck(5, 'CANCELLED', 200, 'CI'),
                  actionsCheck(4, 'CANCELLED', 300, 'Lint'),
                  actionsCheck(3, 'FAILURE', 100, 'CI'),
                ],
              },
            },
          },
        },
      ],
    },
  });

  const { panel } = fake(() => detail);
  const { checks } = await panel.readPull('example/site', 4);

  expect(checks.map(({ runId, state }) => [runId, state])).toEqual([
    [7, 'passed'],
    [5, 'neutral'],
    [4, 'neutral'],
    [3, 'failed'],
  ]);
});

test('a merged pull request says when, who merged it and the merge commit', async () => {
  const merged = pullDetail();

  Object.assign(merged.data.repository.pullRequest, {
    state: 'MERGED',
    mergedAt: '2026-10-20T12:00:00Z',
    mergedBy: { login: 'ana' },
    mergeCommit: { oid: 'b'.repeat(40) },
    closedAt: '2026-10-20T12:00:00Z',
  });

  const { panel } = fake(() => merged);
  const detail = await panel.readPull('example/site', 4);

  expect(detail.pull.state).toBe('merged');
  expect(detail.merge.merged).toEqual({
    at: '2026-10-20T12:00:00Z',
    by: 'ana',
    commit: 'b'.repeat(40),
  });
  expect(detail.merge.closedAt).toBe('2026-10-20T12:00:00Z');
});

afterEach(() => mock.restore());

const asyncMerge = (...answers: object[]) => {
  const calls: { args: string[]; input?: string }[] = [];

  spyOn(Bun, 'sleep').mockResolvedValue(undefined);

  const panel = createGithubPanel(async (args, options) => {
    calls.push({ args, input: options?.input });

    const answer = answers.shift() ?? {};

    if (answer instanceof Error) throw answer;

    return JSON.stringify(answer);
  });

  return { calls, panel };
};

const PENDING = { status: 'pending', details: { message: 'Merge request enqueued.', uuid: 'u-1' } };

test('merging goes through the API with the method and the head commit the owner saw', async () => {
  const { calls, panel } = asyncMerge(PENDING, {
    status: 'merged',
    details: { message: 'Merged.', sha: 'b'.repeat(40) },
  });

  expect(await panel.merge('example/site', 4, { method: 'SQUASH', head: HEAD })).toEqual({
    status: 'merged',
  });
  expect(calls).toEqual([
    {
      args: ['api', '--method', 'PUT', 'repos/example/site/pulls/4/merge-async', '--input', '-'],
      input: JSON.stringify({ merge_method: 'squash', merge_action: 'direct_merge', sha: HEAD }),
    },
    { args: ['api', 'repos/example/site/pulls/4/merge-async/u-1'], input: undefined },
  ]);

  const refused = createGithubPanel(async () => {
    throw new Error('405 Pull Request is not mergeable');
  });

  await expect(refused.merge('example/site', 4, { method: 'REBASE', head: HEAD })).rejects.toThrow(
    "GitHub didn't accept that.",
  );
});

test('a merge that skips requirements asks GitHub to bypass its rules', async () => {
  const { calls, panel } = asyncMerge({ status: 'enqueued', details: { message: 'Queued.' } });

  expect(
    await panel.merge('example/site', 4, { method: 'REBASE', head: HEAD, bypass: true }),
  ).toEqual({ status: 'enqueued' });
  expect(JSON.parse(calls[0]?.input ?? '{}')).toMatchObject({ bypass_rules: true });
});

test('a merge GitHub fails once it runs shows its reason', async () => {
  const { panel } = asyncMerge(PENDING, {
    status: 'failed',
    details: { message: 'Required status check "verify" is failing.' },
  });

  await expect(panel.merge('example/site', 4, { method: 'SQUASH', head: HEAD })).rejects.toThrow(
    'GitHub said no: Required status check "verify" is failing.',
  );
});

test('a merge GitHub accepted outlasts a check on it that fails', async () => {
  const { panel } = asyncMerge(
    PENDING,
    new GithubFailure('offline'),
    new GithubFailure('slow'),
    new SyntaxError('Unexpected end of JSON input'),
    { status: 'merged', details: {} },
  );

  expect(await panel.merge('example/site', 4, { method: 'SQUASH', head: HEAD })).toEqual({
    status: 'merged',
  });
});

test.each(['rate-limited', 'signed-out', 'missing', 'not-found', 'other'] as const)(
  'a merge GitHub accepted stays pending once a check on it fails as %s',
  async (kind) => {
    const { calls, panel } = asyncMerge(PENDING, new GithubFailure(kind), {
      status: 'merged',
      details: {},
    });

    expect(await panel.merge('example/site', 4, { method: 'SQUASH', head: HEAD })).toEqual({
      status: 'pending',
    });
    expect(calls).toHaveLength(2);
  },
);

test('closing and reopening set the state through the API and leave the branch alone', async () => {
  const calls: { args: string[]; input?: string }[] = [];

  const panel = createGithubPanel(async (args, options) => {
    calls.push({ args, input: options?.input });

    return '{}';
  });

  await panel.close('example/site', 4);
  await panel.reopen('example/site', 4);

  const args = ['api', '--method', 'PATCH', 'repos/example/site/pulls/4', '--input', '-'];

  expect(calls).toEqual([
    { args, input: JSON.stringify({ state: 'closed' }) },
    { args, input: JSON.stringify({ state: 'open' }) },
  ]);
});

test('a review is pinned to the head commit the owner saw', async () => {
  const calls: { args: string[]; input?: string }[] = [];

  const panel = createGithubPanel(async (args, options) => {
    calls.push({ args, input: options?.input });

    return '{}';
  });

  await panel.review('example/site', 4, {
    event: 'COMMENT',
    head: HEAD,
    body: '',
    comments: [{ path: 'src/a.ts', side: 'old', start: 2, end: 3, body: 'Why?' }],
  });

  expect(calls[0]?.args).toEqual([
    'api',
    '--method',
    'POST',
    'repos/example/site/pulls/4/reviews',
    '--input',
    '-',
  ]);

  expect(JSON.parse(calls[0]?.input ?? '{}')).toEqual({
    event: 'COMMENT',
    commit_id: HEAD,
    comments: [
      {
        path: 'src/a.ts',
        body: 'Why?',
        side: 'LEFT',
        line: 3,
        start_line: 2,
        start_side: 'LEFT',
      },
    ],
  });
});

test('a description is written through the API, and can be emptied', async () => {
  const calls: { args: string[]; input?: string }[] = [];

  const panel = createGithubPanel(async (args, options) => {
    calls.push({ args, input: options?.input });

    return '{}';
  });

  await panel.describe('example/site', 4, '- One\n- Two');
  await panel.describe('example/site', 4, '');

  expect(calls).toEqual([
    {
      args: ['api', '--method', 'PATCH', 'repos/example/site/pulls/4', '--input', '-'],
      input: JSON.stringify({ body: '- One\n- Two' }),
    },
    {
      args: ['api', '--method', 'PATCH', 'repos/example/site/pulls/4', '--input', '-'],
      input: JSON.stringify({ body: '' }),
    },
  ]);
});

test('runs come from the repositories of open pull requests, triggered by the owner', async () => {
  const { calls, panel } = fake((args) => {
    if (query(args).includes('pullRequests(states: OPEN')) {
      return authored([node(1), node(2), node(5, 'example/api')]);
    }

    if (args[0] === 'api') return requested([]);

    return [
      {
        databaseId: args.includes('example/api') ? 2 : 1,
        displayTitle: 'Run',
        workflowName: 'CI',
        status: 'completed',
        conclusion: 'failure',
        createdAt: args.includes('example/api') ? '2026-10-20T11:00:00Z' : '2026-10-20T10:00:00Z',
      },
    ];
  });

  const runs = await panel.readRuns();

  expect(calls.filter((args) => args[0] === 'run').map((args) => args[3])).toEqual([
    'example/site',
    'example/api',
  ]);
  expect(calls.find((args) => args[0] === 'run')).toEqual(
    expect.arrayContaining(['--user', 'owner']),
  );
  expect(runs.map((run) => [run.repository, run.state])).toEqual([
    ['example/api', 'failed'],
    ['example/site', 'failed'],
  ]);
});

const failingGh = async (stderr: string, code = 1) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-gh-failure-'));
  const gh = join(directory, 'gh');

  directories.push(directory);
  await Bun.write(gh, `#!/bin/sh\ncat >&2 <<'GH'\n${stderr}\nGH\nexit ${code}\n`);
  await chmod(gh, 0o755);

  return createGithubPanel(ghAt(gh));
};

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const NOT_FOUND =
  "GitHub couldn't find that pull request or repository. A private one the signed-in account can't see looks the same.";

const SIGNED_OUT =
  "gh isn't signed in to GitHub, or its token was refused. Check `gh auth status`.";

const OFFLINE = "Couldn't reach GitHub. Check the network connection.";

test.each([
  {
    case: 'a pull request that does not exist',
    stderr: 'gh: Could not resolve to a PullRequest with the number of 999.',
    code: 1,
    message: NOT_FOUND,
  },
  {
    case: 'a repository that does not exist or the account cannot see',
    stderr: "gh: Could not resolve to a Repository with the name 'example/gone'.",
    code: 1,
    message: NOT_FOUND,
  },
  {
    case: 'no sign-in at all',
    stderr:
      'To get started with GitHub CLI, please run:  gh auth login\nAlternatively, populate the GH_TOKEN environment variable with a GitHub API authentication token.',
    code: 4,
    message: SIGNED_OUT,
  },
  {
    case: 'a token GitHub refused',
    stderr: 'gh: Bad credentials (HTTP 401)\nTry authenticating with:  gh auth login',
    code: 1,
    message: SIGNED_OUT,
  },
  {
    case: 'a rate limit',
    stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)',
    code: 1,
    message: 'GitHub is rate limiting this account. Try again in a few minutes.',
  },
  {
    case: 'no network',
    stderr:
      'Post "https://api.github.com/graphql": proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused',
    code: 1,
    message: OFFLINE,
  },
  {
    case: 'no DNS',
    stderr:
      'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com',
    code: 1,
    message: OFFLINE,
  },
  {
    case: 'anything else, with GitHub its own reason and no address or token',
    stderr: 'gh: Server Error ghp_secret0123 (https://api.github.com/graphql?x=1) (HTTP 502)',
    code: 1,
    message: 'GitHub read failed: Server Error',
  },
])('opening a pull request says what gh reported: $case', async ({ stderr, code, message }) => {
  const panel = await failingGh(stderr, code);
  const failure = panel.readPull('example/site', 999);

  await expect(failure).rejects.toThrow(message);
  await expect(failure).rejects.toEqual(expect.objectContaining({ message }));
});

test('an answer with no pull request in it says it was not found', async () => {
  const { panel } = fake(() => ({ data: { repository: { pullRequest: null } } }));

  await expect(panel.readPull('example/site', 999)).rejects.toThrow(NOT_FOUND);
});

test('a run that does not exist says so, not to check the sign-in', async () => {
  const panel = await failingGh(
    'failed to get run: HTTP 404: Not Found (https://api.github.com/repos/example/site/actions/runs/7?exclude_pull_requests=true)',
  );

  await expect(panel.readRun('example/site', 7)).rejects.toThrow(
    "GitHub couldn't find that run or repository.",
  );
});

test('a change GitHub refuses shows its reason', async () => {
  const panel = await failingGh('gh: Pull Request is not mergeable (HTTP 405)');

  await expect(panel.merge('example/site', 4, { method: 'SQUASH', head: HEAD })).rejects.toThrow(
    /^GitHub said no: Pull Request is not mergeable$/,
  );
});

test('a missing gh says to install it', async () => {
  const panel = createGithubPanel(ghAt(join(tmpdir(), 'visor-no-gh', 'gh')));

  await expect(panel.readPull('example/site', 4)).rejects.toThrow(
    "The GitHub CLI, gh, isn't installed. Install it and run `gh auth login`.",
  );
});

test.each([
  {
    case: 'not found',
    answer: () => new Response('{"message":"Not Found"}', { status: 404 }),
    message: "GitHub couldn't find that job or repository.",
  },
  {
    case: 'a refused token',
    answer: () => new Response('{}', { status: 401 }),
    message: SIGNED_OUT,
  },
  {
    case: 'a rate limit',
    answer: () =>
      new Response('{"message":"API rate limit exceeded"}', {
        status: 403,
        headers: { 'x-ratelimit-remaining': '0' },
      }),
    message: 'GitHub is rate limiting this account.',
  },
  {
    case: 'anything else',
    answer: () => new Response('{"message":"Server Error"}', { status: 500 }),
    message: 'GitHub read failed: Server Error',
  },
  {
    case: 'no network',
    answer: () => {
      throw new TypeError('fetch failed');
    },
    message: OFFLINE,
  },
])('a job log says what GitHub answered: $case', async ({ answer, message }) => {
  const panel = createGithubPanel(
    async () => '',
    async (path) => (path.endsWith('/logs') ? answer() : Response.json({ name: 'verify' })),
  );

  await expect(panel.readJobLog('example/site', 7)).rejects.toThrow(message);
});

test('the job log reads one job through the REST API, grouped by step, without color codes', async () => {
  const paths: string[] = [];

  const panel = createGithubPanel(
    async () => '',
    async (path) => {
      paths.push(path);

      return path.endsWith('/logs')
        ? new Response('2026-10-20T10:00:04.1000000Z \u001b[31mExpected 3\u001b[0m\n')
        : Response.json({
            name: 'verify',
            steps: [{ name: 'Test', started_at: '2026-10-20T10:00:00Z' }],
          });
    },
  );

  expect(await panel.readJobLog('example/site', 7)).toEqual({
    text: 'verify\tTest\t\uFEFF2026-10-20T10:00:04.1000000Z Expected 3',
    truncated: false,
    sections: [{ step: 'Test', lines: ['2026-10-20T10:00:04.1000000Z Expected 3'] }],
  });
  expect(paths.sort()).toEqual([
    'repos/example/site/actions/jobs/7',
    'repos/example/site/actions/jobs/7/logs',
  ]);
});

test("the GitHub page shows only your own repositories, or only your organizations'", async () => {
  const calls: string[][] = [];

  const command: GhCommand = async (args) => {
    calls.push(args);

    if (query(args).includes('pullRequests(states: OPEN')) {
      return JSON.stringify(authored([node(1, 'Owner/site'), node(2, 'acme/app')]));
    }

    if (query(args).includes('search(')) {
      return JSON.stringify(requested([node(3, 'acme/api'), node(4, 'owner/tools')]));
    }

    if (query(args).includes('viewer { login }')) {
      return JSON.stringify({ data: { viewer: { login: 'owner' } } });
    }

    return '[]';
  };

  let scope: 'mine' | 'organizations' | undefined = 'mine';
  const panel = createGithubPanel(command, undefined, async () => scope);

  const repositories = async () => {
    const pulls = await panel.readPulls();

    return [...pulls.authored, ...pulls.reviewing].map((pull) => pull.repository);
  };

  expect(await repositories()).toEqual(['Owner/site', 'owner/tools']);

  await panel.readRuns();
  expect(calls.filter((args) => args[0] === 'run').map((args) => args[3])).toEqual(['Owner/site']);

  await expect(panel.readPull('acme/app', 2)).rejects.toThrow('your own GitHub account');
  await expect(
    panel.readImage(
      'acme/app',
      2,
      'https://user-images.githubusercontent.com/123/456-screen.png',
      new AbortController().signal,
    ),
  ).rejects.toThrow('your own GitHub account');
  await expect(panel.comment('acme/app', 2, 'Looks good')).rejects.toThrow(
    'your own GitHub account',
  );
  await expect(
    panel.merge('acme/app', 2, {
      method: 'SQUASH',
      head: 'a'.repeat(40),
    }),
  ).rejects.toThrow('your own GitHub account');
  await expect(panel.ready('acme/app', 2)).rejects.toThrow('your own GitHub account');
  expect(calls.some((args) => args.includes('ready'))).toBe(false);
  expect(calls.some((args) => args.includes('comment'))).toBe(false);
  expect(calls.some((args) => args.includes('PUT'))).toBe(false);

  scope = 'organizations';
  expect(await repositories()).toEqual(['acme/app', 'acme/api']);
  await expect(panel.readPullDiff('owner/tools', 4)).rejects.toThrow("organizations' repositories");

  scope = undefined;
  expect(await repositories()).toHaveLength(4);
});

const pushed = () => {
  const answers = { head: HEAD, base: 'main', files: 1 };
  const held = Promise.withResolvers<void>();
  let holding = false;
  const calls: string[] = [];

  const panel = createGithubPanel(async (args) => {
    if (args[1] === 'comment') return '';

    if (args.includes('--slurp')) {
      calls.push('files');

      return JSON.stringify([[{ filename: 'a.ts', status: 'added', patch: '@@ -0,0 +1 @@\n+a' }]]);
    }

    const what = args[0] === 'pr' ? 'diff' : 'detail';
    const { head, base, files } = answers;

    calls.push(what);

    if (holding) await held.promise;

    if (what === 'diff') return `diff of ${head} on ${base}`;

    const detail = pullDetail();

    Object.assign(detail.data.repository.pullRequest, {
      headRefOid: head,
      baseRefName: base,
      changedFiles: files,
    });

    return JSON.stringify(detail);
  });

  return {
    answers,
    calls,
    panel,
    hold: () => {
      holding = true;

      return held.resolve;
    },
    diffs: () => calls.filter((what) => what === 'diff').length,
    fresh: () => panel.readPull('example/site', 4, undefined, { fresh: true }),
    diff: async (signal?: AbortSignal) =>
      (await panel.readPullDiff('example/site', 4, signal)).patch,
  };
};

test('a diff is read once for every client until the pull request moves', async () => {
  const { answers, diff, diffs, panel } = pushed();
  const first = await diff();

  expect(await Promise.all([diff(), diff()])).toEqual([first, first]);
  expect(diffs()).toBe(1);

  answers.head = 'b'.repeat(40);
  await panel.comment('example/site', 4, 'Pushed.');

  const next = `diff of ${answers.head} on main`;

  expect(await Promise.all([diff(), diff()])).toEqual([next, next]);
  expect(diffs()).toBe(2);

  answers.base = 'release';
  await panel.comment('example/site', 4, 'Moved.');
  expect(await diff()).toBe(`diff of ${answers.head} on release`);
  expect(diffs()).toBe(3);
});

test('a refresh reads the diff again, and the first read starts it beside the detail', async () => {
  const { calls, diff, diffs, fresh, hold } = pushed();
  const release = hold();
  const reading = diff();

  await eventually(() => calls.length === 2);
  expect(calls.toSorted()).toEqual(['detail', 'diff']);
  release();
  await reading;
  await fresh();
  await diff();
  expect(diffs()).toBe(2);
});

test("a pull request known to be past GitHub's limit is read by its files at once", async () => {
  const { answers, calls, diff, fresh, panel } = pushed();

  answers.files = 301;
  await panel.readPull('example/site', 4);
  expect(await diff()).toContain('+++ b/a.ts');
  answers.head = 'b'.repeat(40);
  await fresh();
  await diff();
  expect(calls).toEqual(['detail', 'files', 'detail', 'files']);
});

test('a client that leaves does not stop the diff for the others', async () => {
  const { calls, diff, diffs, hold } = pushed();
  const release = hold();
  const leaving = new AbortController();
  const left = diff(leaving.signal);
  const stays = diff();

  await eventually(() => calls.length === 2);
  leaving.abort(new Error('Left.'));
  await expect(left).rejects.toThrow('Left.');
  release();
  expect(await stays).toContain('diff of');
  expect(diffs()).toBe(1);
});

test("a diff is shown but not kept while the pull request itself can't be read", async () => {
  let diffs = 0;

  const { panel } = fake((args) => {
    if (args[0] !== 'pr') return {};

    diffs += 1;

    return `diff ${diffs}`;
  });

  expect((await panel.readPullDiff('example/site', 4)).patch).toBe('diff 1');
  expect((await panel.readPullDiff('example/site', 4)).patch).toBe('diff 2');
});

test("a pull request too big for GitHub's diff still shows, from each file's own patch", async () => {
  const { calls, panel } = fake((args) => {
    if (args[0] === 'pr') {
      throw ghFailure({
        code: 1,
        signal: null,
        overLimit: false,
        stderr:
          'could not find pull request diff: HTTP 406: Sorry, the diff exceeded the maximum number of lines (20000)',
      });
    }

    return [
      [
        { filename: 'src/app.ts', status: 'modified', patch: '@@ -1 +1 @@\n-old\n+new' },
        { filename: 'logo.png', status: 'added' },
        { filename: 'bun.lock', status: 'modified', changes: 30_000 },
        { filename: 'src/new.ts', status: 'added', patch: '@@ -0,0 +1 @@\n+new' },
        { filename: 'src/old.ts', status: 'removed', patch: '@@ -1 +0,0 @@\n-old' },
      ],
      [
        {
          filename: 'src/next.ts',
          previous_filename: 'src/last.ts',
          status: 'renamed',
          patch: '@@ -1 +1 @@\n-a\n+b',
        },
      ],
    ];
  });

  const { patch } = await panel.readPullDiff('example/site', 7);

  expect(calls.at(-1)).toEqual([
    'api',
    '--paginate',
    '--slurp',
    'repos/example/site/pulls/7/files?per_page=100',
  ]);
  expect(
    parsePatchFiles(patch, { throwOnError: true })
      .flatMap(({ files }) => files)
      .map(({ name, prevName, type }) => [name, prevName, type]),
  ).toEqual([
    ['src/app.ts', undefined, 'change'],
    ['logo.png', undefined, 'new'],
    ['bun.lock', undefined, 'change'],
    ['src/new.ts', undefined, 'new'],
    ['src/old.ts', undefined, 'deleted'],
    ['src/next.ts', 'src/last.ts', 'rename-changed'],
  ]);
  expect(patch.match(/^Binary files .*/gm)).toEqual([
    'Binary files a/logo.png and b/logo.png differ',
  ]);
});

test("a ticket's pull requests are the ones named after it, in the owner's account and organizations", async () => {
  const { calls, panel } = fake((args) =>
    query(args).includes('organizations')
      ? {
          data: {
            viewer: {
              login: 'owner',
              organizations: { nodes: [{ login: 'acme' }] },
            },
          },
        }
      : requested([
          { ...node(1), title: 'PROJ-5310: Point links at Help' },
          { ...node(2), headRefName: 'PROJ-5310-follow-up' },
          { ...node(3), title: 'PROJ-5311: Next step' },
          { ...node(4), title: 'PROJ-53101: Different ticket' },
        ]),
  );

  const pulls = await panel.readTicketPulls('PROJ-5310');

  expect(pulls.map((pull) => pull.number)).toEqual([1, 2]);
  expect(calls.at(-1)).toContain(
    'q="PROJ-5310" is:pr archived:false sort:updated-desc user:owner org:acme',
  );
});

test("a pull request search looks in the owner's account and organizations", async () => {
  const { calls, panel } = fake((args) =>
    query(args).includes('organizations')
      ? {
          data: {
            viewer: {
              login: 'owner',
              organizations: { nodes: [{ login: 'acme' }] },
            },
          },
        }
      : requested([node(1), node(2, 'bad repo')]),
  );

  const pulls = await panel.searchPulls('  palette chips ');

  expect(pulls.map((pull) => pull.number)).toEqual([1]);
  expect(calls.at(-1)).toContain(
    'q=palette chips is:pr archived:false sort:updated-desc user:owner org:acme',
  );
  await expect(panel.searchPulls(' ')).rejects.toThrow('up to 200 characters');
  await expect(panel.searchPulls('a'.repeat(201))).rejects.toThrow('up to 200 characters');
});

test("All PRs joins every pull request in the owner's account and organizations with their own lists, newest first", async () => {
  const { calls, panel } = fake((args) => {
    const text = query(args);

    if (text.includes('organizations')) {
      return {
        data: { viewer: { login: 'owner', organizations: { nodes: [{ login: 'acme' }] } } },
      };
    }

    if (text.includes('pullRequests(states:')) {
      return authored([{ ...node(2), title: 'Own copy', updatedAt: '2026-10-22T10:00:00Z' }]);
    }

    if (text.includes('review-requested')) {
      return requested([{ ...node(3, 'example/api'), updatedAt: '2026-10-21T10:00:00Z' }]);
    }

    return requested([node(1, 'acme/app'), node(2)]);
  });

  const pulls = await panel.readEveryPull(undefined, 'open');

  expect(pulls.map((pull) => [pull.number, pull.title])).toEqual([
    [2, 'Own copy'],
    [3, 'Change 3'],
    [1, 'Change 1'],
  ]);

  const searches = () => calls.filter((args) => query(args).includes('$q'));

  expect(searches().at(-1)).toContain(
    'q=is:open is:pr archived:false sort:updated-desc user:owner org:acme',
  );
  expect(query(searches().at(-1) ?? [])).toContain('first: 100');

  await panel.readEveryPull(undefined, 'closed');
  expect(searches().at(-1)).toContain(
    'q=is:closed is:unmerged is:pr archived:false sort:updated-desc user:owner org:acme',
  );
});

test('All PRs searches only the repositories the GitHub scope shows, before the result cap', async () => {
  const calls: string[][] = [];
  let scope: 'mine' | 'organizations' | undefined = 'mine';

  const panel = createGithubPanel(
    async (args) => {
      calls.push(args);

      const text = query(args);

      if (text.includes('organizations')) {
        return JSON.stringify({
          data: { viewer: { login: 'owner', organizations: { nodes: [{ login: 'acme' }] } } },
        });
      }

      return JSON.stringify(
        text.includes('pullRequests(states:') ? authored([]) : requested([node(1, 'owner/site')]),
      );
    },
    undefined,
    async () => scope,
  );

  const searched = async () => {
    const before = calls.length;

    await panel.readEveryPull(undefined, 'open');

    return calls
      .slice(before)
      .filter((args) => query(args).includes('$q'))
      .map((args) => args.find((arg) => arg.startsWith('q=')));
  };

  expect(await searched()).toEqual(['q=is:open is:pr archived:false sort:updated-desc user:owner']);

  scope = 'organizations';
  expect(await searched()).toEqual(['q=is:open is:pr archived:false sort:updated-desc org:acme']);

  scope = undefined;
  expect(await searched()).toEqual([
    'q=is:open is:pr archived:false sort:updated-desc user:owner org:acme',
  ]);
});

test('All PRs searches nothing when the scope is organizations and the owner has none', async () => {
  const calls: string[][] = [];

  const panel = createGithubPanel(
    async (args) => {
      calls.push(args);

      const text = query(args);

      if (text.includes('organizations')) {
        return JSON.stringify({
          data: { viewer: { login: 'owner', organizations: { nodes: [] } } },
        });
      }

      return JSON.stringify(text.includes('pullRequests(states:') ? authored([]) : requested([]));
    },
    undefined,
    async () => 'organizations',
  );

  expect(await panel.readEveryPull(undefined, 'open')).toEqual([]);
  expect(calls.some((args) => query(args).includes('$q'))).toBe(false);
});

test('Viewed marks come from GitHub page by page and are set on the pull request by its id', async () => {
  const pages = [
    {
      files: {
        nodes: [
          { path: 'a.ts', viewerViewedState: 'VIEWED' },
          { path: 'b.ts', viewerViewedState: 'DISMISSED' },
        ],
        pageInfo: { hasNextPage: true, endCursor: 'next' },
      },
    },
    {
      files: {
        nodes: [{ path: 'c.ts', viewerViewedState: 'VIEWED' }],
        pageInfo: { hasNextPage: false },
      },
    },
  ];

  let page = 0;

  const { calls, panel } = fake((args) =>
    query(args).includes('viewerViewedState')
      ? { data: { repository: { pullRequest: pages[page++] } } }
      : /pullRequest\(number: \$number\) \{\s*id\s*\}/.test(query(args))
        ? { data: { repository: { pullRequest: { id: 'PR_1' } } } }
        : { data: {} },
  );

  expect(await panel.readViewedFiles('example/site', 4)).toEqual({ paths: ['a.ts', 'c.ts'] });
  expect(calls[1]).toContain('after=next');

  const before = calls.length;

  await panel.setViewedFile('example/site', 4, 'b.ts', true);
  expect(calls.length - before).toBe(2);
  expect(query(calls.at(-1) ?? [])).toContain('markFileAsViewed');
  expect(calls.at(-1)).toEqual(expect.arrayContaining(['id=PR_1', 'path=b.ts']));

  await panel.setViewedFile('example/site', 4, 'a.ts', false);
  expect(query(calls.at(-1) ?? [])).toContain('unmarkFileAsViewed');
});

test('a pull request shows the review threads past the first hundred', async () => {
  const thread = (line: number) => ({
    id: `T${line}`,
    path: 'a.ts',
    line,
    comments: { nodes: [] },
  });

  const { panel } = fake((args) => ({
    data: {
      repository: {
        pullRequest: args.includes('after=next')
          ? { reviewThreads: { nodes: [thread(2)], pageInfo: { hasNextPage: false } } }
          : {
              ...node(4),
              reviewThreads: {
                nodes: [thread(1)],
                pageInfo: { hasNextPage: true, endCursor: 'next' },
              },
            },
      },
    },
  }));

  const { threads } = await panel.readPull('example/site', 4);

  expect(threads.map(({ line }) => line)).toEqual([1, 2]);
});

test('labels go on and come off through the API, a name with spaces escaped in the path', async () => {
  const calls: { args: string[]; input?: string }[] = [];

  const panel = createGithubPanel(async (args, options) => {
    calls.push({ args, input: options?.input });

    return args[1]?.endsWith('/labels?per_page=100')
      ? JSON.stringify([
          { name: 'bug', color: 'D73A4A', description: 'Broken' },
          { name: 'odd', color: 'not-hex' },
          { color: 'ffffff' },
        ])
      : '{}';
  });

  await panel.changeLabel('example/site', 4, {
    action: 'add',
    name: 'needs review',
  });
  await panel.changeLabel('example/site', 4, {
    action: 'remove',
    name: 'needs review/#2',
  });
  expect(await panel.readLabels('example/site')).toEqual([
    { name: 'bug', color: 'd73a4a', description: 'Broken' },
    { name: 'odd' },
  ]);
  expect(calls.slice(0, 2)).toEqual([
    {
      args: ['api', '--method', 'POST', 'repos/example/site/issues/4/labels', '--input', '-'],
      input: JSON.stringify({ labels: ['needs review'] }),
    },
    {
      args: [
        'api',
        '--method',
        'DELETE',
        'repos/example/site/issues/4/labels/needs%20review%2F%232',
      ],
      input: undefined,
    },
  ]);
});

test('re-running a job goes through the API', async () => {
  const calls: string[][] = [];

  const panel = createGithubPanel(async (args) => {
    calls.push(args);

    return '{}';
  });

  await panel.rerunJob('example/site', 71);
  expect(calls).toEqual([['api', '--method', 'POST', 'repos/example/site/actions/jobs/71/rerun']]);
});

test('workflow re-runs use GitHub failed/all endpoints and recheck the latest run', async () => {
  let status = 'completed';
  let conclusion = 'failure';

  const { panel, calls } = fake((args) =>
    args[0] === 'run' ? { databaseId: 7, status, conclusion, jobs: [] } : {},
  );

  await panel.rerunRun('example/site', 7, { mode: 'failed' });
  await panel.rerunRun('example/site', 7, { mode: 'all' });
  expect(calls.filter((args) => args.includes('POST'))).toEqual([
    ['api', '--method', 'POST', 'repos/example/site/actions/runs/7/rerun-failed-jobs'],
    ['api', '--method', 'POST', 'repos/example/site/actions/runs/7/rerun'],
  ]);
  status = 'in_progress';
  await expect(panel.rerunRun('example/site', 7, { mode: 'all' })).rejects.toMatchObject({
    code: 'stale',
  });
  status = 'completed';
  conclusion = 'success';
  await expect(panel.rerunRun('example/site', 7, { mode: 'failed' })).rejects.toMatchObject({
    code: 'stale',
  });

  for (const id of [0, -1, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(panel.rerunRun('example/site', id, { mode: 'all' })).rejects.toMatchObject({
      code: 'invalid-request',
    });
  }

  expect(calls.filter((args) => args.includes('POST'))).toHaveLength(2);
});

test('asking for a review, again, or taking a request back goes through the API', async () => {
  const calls: { args: string[]; input?: string }[] = [];

  const panel = createGithubPanel(async (args, options) => {
    calls.push({ args, input: options?.input });

    return '{}';
  });

  await panel.changeReviewer('example/site', 4, {
    action: 'request',
    login: 'sam',
  });
  await panel.changeReviewer('example/site', 4, {
    action: 'remove',
    login: 'frontend',
    team: 'frontend-team',
  });

  const endpoint = 'repos/example/site/pulls/4/requested_reviewers';

  expect(calls).toEqual([
    {
      args: ['api', '--method', 'POST', endpoint, '--input', '-'],
      input: JSON.stringify({ reviewers: ['sam'] }),
    },
    {
      args: ['api', '--method', 'DELETE', endpoint, '--input', '-'],
      input: JSON.stringify({ team_reviewers: ['frontend-team'] }),
    },
  ]);
});

const imageAddress = (index: number) => {
  const id = `12345678-1234-1234-1234-123456789ab${index}`;

  return {
    original: `https://github.com/user-attachments/assets/${id}`,
    signed: `https://private-user-images.githubusercontent.com/123/456-${id}.png?jwt=server-only`,
  };
};

const imageBody = (index: number) => {
  const { original, signed } = imageAddress(index);

  return {
    body: `![Screenshot](${original})`,
    bodyHTML: `<img src="${signed}">`,
  };
};

test('private images resolve from the selected PR description, comments, reviews and threads without exposing rendered HTML or signatures', async () => {
  const { panel } = fake(() => ({
    data: {
      repository: {
        pullRequest: {
          ...node(4),
          ...imageBody(0),
          comments: { nodes: [imageBody(1)] },
          reviews: { nodes: [{ ...imageBody(2), state: 'COMMENTED' }] },
          reviewThreads: {
            nodes: [
              {
                path: 'src/a.ts',
                line: 1,
                comments: { nodes: [imageBody(3)] },
              },
            ],
          },
        },
      },
    },
  }));

  const upstream = spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (_url: Parameters<typeof fetch>[0], options?: Parameters<typeof fetch>[1]) => {
        expect(new Headers(options?.headers).has('authorization')).toBe(false);
        expect(new Headers(options?.headers).has('cookie')).toBe(false);

        return new Response(new Uint8Array([1, 2, 3]), {
          headers: { 'content-type': 'image/png' },
        });
      },
      { preconnect: fetch.preconnect },
    ),
  );

  try {
    const detail = await panel.readPull('example/site', 4);

    expect(detail.body).toBe(imageBody(0).body);
    expect(JSON.stringify(detail)).not.toContain('jwt=');
    expect(JSON.stringify(detail)).not.toContain('bodyHTML');

    for (const index of [0, 1, 2, 3]) {
      expect(
        (
          await panel.readImage(
            'example/site',
            4,
            imageAddress(index).original,
            new AbortController().signal,
          )
        )?.bytes.byteLength,
      ).toBe(3);
      expect(upstream.mock.calls.at(-1)?.[0]).toBe(imageAddress(index).signed);
    }
  } finally {
    upstream.mockRestore();
  }
});

test('images absent from that PR, plain links and mismatched API associations never reach an image host', async () => {
  const { panel } = fake((args) => ({
    data: {
      repository: {
        pullRequest: {
          ...node(args.includes('number=5') ? 5 : 4),
          body: args.includes('number=5') ? 'No image' : imageBody(0).body,
          bodyHTML: imageBody(1).bodyHTML,
        },
      },
    },
  }));

  const upstream = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('must not fetch'));

  try {
    for (const number of [4, 5]) {
      expect(
        await panel.readImage(
          'example/site',
          number,
          imageAddress(0).original,
          new AbortController().signal,
        ),
      ).toBeUndefined();
    }

    expect(upstream).not.toHaveBeenCalled();
  } finally {
    upstream.mockRestore();
  }
});

test('an API representation for another PR or repository cannot authorize an image', async () => {
  const { panel } = fake(() => ({
    data: { repository: { pullRequest: { ...node(4), ...imageBody(0) } } },
  }));

  const upstream = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('must not fetch'));

  try {
    for (const context of [
      { repository: 'example/site', number: 5 },
      { repository: 'example/other', number: 4 },
    ]) {
      await expect(
        panel.readImage(
          context.repository,
          context.number,
          imageAddress(0).original,
          new AbortController().signal,
        ),
      ).rejects.toThrow('GitHub read failed.');
    }

    expect(upstream).not.toHaveBeenCalled();
  } finally {
    upstream.mockRestore();
  }
});

for (const status of [401, 403, 404]) {
  test(`an expired signed image (${status}) refreshes the API representation once, then stops`, async () => {
    let reads = 0;

    const { panel, calls } = fake(() => {
      reads++;

      return {
        data: {
          repository: {
            pullRequest: {
              ...node(4),
              ...imageBody(0),
              bodyHTML: imageBody(0).bodyHTML.replace('server-only', `signed-${reads}`),
            },
          },
        },
      };
    });

    const upstream = spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status }));

    try {
      expect(
        await panel.readImage(
          'example/site',
          4,
          imageAddress(0).original,
          new AbortController().signal,
        ),
      ).toBeUndefined();
      expect(calls).toHaveLength(2);
      expect(upstream).toHaveBeenCalledTimes(2);
      expect(upstream.mock.calls[1]?.[0]).toContain('jwt=signed-2');
    } finally {
      upstream.mockRestore();
    }
  });
}

test('expiry recovery uses the refreshed source and refuses an image removed from the refreshed PR', async () => {
  for (const removed of [false, true]) {
    let reads = 0;

    const { panel } = fake(() => {
      reads++;

      const body = reads > 1 && removed ? { body: '', bodyHTML: '' } : imageBody(0);

      return { data: { repository: { pullRequest: { ...node(4), ...body } } } };
    });

    let downloads = 0;

    const upstream = spyOn(globalThis, 'fetch').mockImplementation(
      Object.assign(
        async () => {
          downloads++;

          return downloads === 1
            ? new Response(null, { status: 404 })
            : new Response(new Uint8Array([1]), {
                headers: { 'content-type': 'image/png' },
              });
        },
        { preconnect: fetch.preconnect },
      ),
    );

    try {
      const image = await panel.readImage(
        'example/site',
        4,
        imageAddress(0).original,
        new AbortController().signal,
      );

      expect(Boolean(image)).toBe(!removed);
      expect(reads).toBe(2);
      expect(downloads).toBe(removed ? 1 : 2);
    } finally {
      upstream.mockRestore();
    }
  }
});

test('unsafe redirects and non-raster answers never trigger a fresh authenticated API read', async () => {
  for (const response of [
    Response.redirect('http://127.0.0.1/secret.png'),
    new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }),
  ]) {
    const { panel, calls } = fake(() => ({
      data: { repository: { pullRequest: { ...node(4), ...imageBody(0) } } },
    }));

    const upstream = spyOn(globalThis, 'fetch').mockResolvedValue(response);

    try {
      expect(
        await panel.readImage(
          'example/site',
          4,
          imageAddress(0).original,
          new AbortController().signal,
        ),
      ).toBeUndefined();
      expect(calls).toHaveLength(1);
      expect(upstream).toHaveBeenCalledTimes(1);
    } finally {
      upstream.mockRestore();
    }
  }
});

test('people to ask come with GitHub’s suggestions first, and a search leaves suggestions out', async () => {
  const people = (withSuggestions: boolean) => ({
    data: {
      repository: {
        pullRequest: {
          suggestedReviewers: withSuggestions
            ? [
                {
                  reviewer: {
                    login: 'ana',
                    name: 'Ana',
                    avatarUrl: 'https://example.com/a.png',
                  },
                },
              ]
            : [],
        },
        assignableUsers: {
          nodes: [{ login: 'ana' }, { login: 'sam', name: 'Sam' }],
        },
      },
    },
  });

  const { calls, panel } = fake((args) => people(!args.includes('search=sa')));

  expect(await panel.readReviewerCandidates('example/site', 4, '')).toEqual([
    { login: 'ana', name: 'Ana', suggested: true },
    { login: 'sam', name: 'Sam', suggested: false },
  ]);
  expect(await panel.readReviewerCandidates('example/site', 4, 'sa')).toEqual([
    { login: 'ana', suggested: false },
    { login: 'sam', name: 'Sam', suggested: false },
  ]);
  expect(calls.at(-1)).toContain('search=sa');
  expect(calls.at(-1)?.filter((arg) => arg.startsWith('query='))).toHaveLength(1);
});

test.each([['in_progress', 'failure', 'running']] as const)(
  'run, job and step states agree for %s/%s',
  async (status, conclusion, state) => {
    const { panel } = fake(() => ({
      databaseId: 7,
      status,
      conclusion,
      jobs: [
        {
          databaseId: 9,
          name: 'Test',
          status,
          conclusion,
          steps: [{ number: 1, name: 'Run', status, conclusion }],
        },
      ],
    }));

    const detail = await panel.readRun('example/site', 7);

    expect(detail.run.state).toBe(state);
    expect(detail.jobs[0]?.state).toBe(state);
    expect(detail.jobs[0]?.steps[0]?.state).toBe(state);
  },
);

test('overview and concurrent pull reads share one review-request search', async () => {
  const { calls, panel } = fake((args) => {
    const text = query(args);

    if (text.includes('organizations')) {
      return {
        data: { viewer: { login: 'owner', organizations: { nodes: [{ login: 'acme' }] } } },
      };
    }

    if (text.includes('pullRequests(states: OPEN')) {
      return authored([{ ...node(1), updatedAt: '2026-10-22T10:00:00Z' }]);
    }

    if (text.includes('pullRequests(states: MERGED')) {
      return authored([{ ...node(2), state: 'MERGED', updatedAt: '2026-10-20T10:00:00Z' }]);
    }

    if (text.includes('review-requested')) {
      return requested([{ ...node(3, 'example/api'), updatedAt: '2026-10-21T10:00:00Z' }]);
    }

    return requested([node(4, 'acme/app'), node(1)]);
  });

  const reviewSearches = () => calls.filter((args) => query(args).includes('review-requested'));

  const overview = await panel.readOverview();

  expect(overview.open.authored.map((pull) => pull.number)).toEqual([1]);
  expect(overview.open.reviewing.map((pull) => pull.number)).toEqual([3]);
  expect(overview.every.map((pull) => pull.number)).toEqual([1, 3, 4]);
  expect(overview.merged.authored.map((pull) => pull.number)).toEqual([2]);
  expect(reviewSearches()).toHaveLength(1);

  await Promise.all([panel.readPulls(undefined, 'open'), panel.readEveryPull(undefined, 'open')]);
  expect(reviewSearches()).toHaveLength(2);
});
