import { expect, mock, spyOn, test } from 'bun:test';

import type {
  GithubLabelChange,
  GithubMergeInput,
  GithubMergeResult,
  GithubRerunInput,
  GithubReviewerChange,
  GithubReviewInput,
} from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';

import { mountRoutes } from '~/lib/http/routes.fixture';
import { createGithubPanel } from '~/server/github/panel';
import { GithubError } from '~/server/github/panel-reads';
import type { RemoteImage } from '~/server/images/remote-image';

import { createPanelRoutes } from './panel-http.fixture';

const refusal = async (response: Response | Promise<Response>) => {
  const refused = await response;

  expect(refused.status).toBe(400);

  return ((await refused.json()) as { error: string }).error;
};

const fixture = () => {
  const review = mock(
    async (_repository: string, _number: number, _input: GithubReviewInput) => {},
  );

  const merge = mock(
    async (
      _repository: string,
      _number: number,
      _input: GithubMergeInput,
    ): Promise<GithubMergeResult> => ({ status: 'merged' }),
  );

  const describe = mock(async (_repository: string, _number: number, _body: string) => {});
  const ready = mock(async (_repository: string, _number: number) => {});
  const draft = mock(async (_repository: string, _number: number) => {});
  const close = mock(async (_repository: string, _number: number) => {});
  const reopen = mock(async (_repository: string, _number: number) => {});

  const changeReviewer = mock(
    async (_repository: string, _number: number, _change: GithubReviewerChange) => {},
  );

  const rerunJob = mock(async (_repository: string, _job: number) => {});
  const rerunRun = mock(async (_repository: string, _run: number, _input: GithubRerunInput) => {});

  const readImage = mock(
    async (
      _repository: string,
      _number: number,
      _source: string,
      _signal: AbortSignal,
    ): Promise<RemoteImage | undefined> => undefined,
  );

  const changeLabel = mock(
    async (_repository: string, _number: number, _change: GithubLabelChange) => {},
  );

  const readLabels = mock(async (_repository: string) => [{ name: 'bug', color: 'd73a4a' }]);

  const app = {
    panels: {
      github: {
        review,
        merge,
        ready,
        draft,
        close,
        reopen,
        describe,
        changeReviewer,
        rerunJob,
        rerunRun,
        changeLabel,
        readLabels,
        readImage,
        readPulls: async () => {
          throw new GithubError('GitHub read failed.');
        },
      },
      jira: () => ({
        avatar: async () => {
          throw new Error('no avatar');
        },
      }),
    },
  } as unknown as Parameters<typeof createPanelRoutes>[0];

  return {
    review,
    merge,
    ready,
    draft,
    close,
    reopen,
    describe,
    changeReviewer,
    rerunJob,
    rerunRun,
    changeLabel,
    readLabels,
    readImage,
    routes: mountRoutes('/api', createPanelRoutes(app)),
  };
};

const post = (path: string, body: unknown) =>
  new Request(`http://127.0.0.1:3141${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

test('pull lists validate state before reading GitHub and default to open', async () => {
  const calls: string[][] = [];

  const github = createGithubPanel(async (args) => {
    calls.push(args);

    return JSON.stringify({
      data: { viewer: { login: 'owner', pullRequests: { nodes: [] } }, search: { nodes: [] } },
    });
  });

  const app = { panels: { github, jira: () => ({}) } } as unknown as Parameters<
    typeof createPanelRoutes
  >[0];

  const routes = mountRoutes('/api', createPanelRoutes(app));
  const get = (query: string) => routes.request(`/api/github/pulls${query}`);

  for (const invalid of [
    '?state=all',
    '?state=MERGED',
    '?state=',
    '?state=merged&state=closed',
    '?state=open%20is:merged',
  ]) {
    expect((await get(invalid)).status).toBe(400);
  }

  expect(calls).toHaveLength(0);

  for (const state of ['merged', 'closed']) {
    const response = await get(`?state=${state}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ login: 'owner', authored: [], reviewing: [] });
    expect(
      calls.at(-1)?.some((arg) => arg.includes(`pullRequests(states: ${state.toUpperCase()}`)),
    ).toBe(true);
  }

  expect(calls).toHaveLength(2);
  expect((await get('')).status).toBe(200);
  expect(calls.some((args) => args.some((arg) => arg.includes('pullRequests(states: OPEN')))).toBe(
    true,
  );
  expect(
    calls.some((args) =>
      args.some((arg) => arg.includes('is:open draft:false archived:false review-requested:@me')),
    ),
  ).toBe(true);
});

test('pull lists mark the pull requests a conversation points at', async () => {
  const pull = (number: number) => ({
    number,
    url: `https://github.com/example/site/pull/${number}`,
  });

  const app = {
    panels: {
      github: {
        readPulls: async () => ({
          login: 'owner',
          authored: [pull(1), pull(2)],
          reviewing: [pull(3)],
        }),
      },
    },
    linked: new Set([pull(2).url, pull(3).url]),
  } as unknown as Parameters<typeof createPanelRoutes>[0];

  const response = await mountRoutes('/api', createPanelRoutes(app)).request('/api/github/pulls');
  const { authored, reviewing } = (await response.json()) as Record<string, { linked: boolean }[]>;

  expect([...(authored ?? []), ...(reviewing ?? [])].map(({ linked }) => linked)).toEqual([
    false,
    true,
    true,
  ]);
});

test('the GitHub overview is the open, every open and merged lists in one answer, sharing review requests', async () => {
  const pullNode = (number: number, state: 'OPEN' | 'MERGED' = 'OPEN') => ({
    number,
    title: `Change ${number}`,
    url: `https://github.com/example/site/pull/${number}`,
    isDraft: false,
    state,
    updatedAt: `2026-10-2${number}T10:00:00Z`,
    headRefName: `branch-${number}`,
    baseRefName: 'main',
    additions: 1,
    deletions: 0,
    reviewDecision: 'REVIEW_REQUIRED',
    mergeable: 'MERGEABLE',
    author: { login: 'owner' },
    repository: { nameWithOwner: 'example/site' },
    commits: { nodes: [] },
  });

  const calls: string[][] = [];

  const github = createGithubPanel(async (args) => {
    calls.push(args);

    const text = args.find((arg) => arg.startsWith('query=')) ?? '';

    if (text.includes('organizations')) {
      return JSON.stringify({
        data: { viewer: { login: 'owner', organizations: { nodes: [] } } },
      });
    }

    if (text.includes('pullRequests(states: OPEN')) {
      return JSON.stringify({
        data: { viewer: { login: 'owner', pullRequests: { nodes: [pullNode(1)] } } },
      });
    }

    if (text.includes('pullRequests(states: MERGED')) {
      return JSON.stringify({
        data: { viewer: { login: 'owner', pullRequests: { nodes: [pullNode(2, 'MERGED')] } } },
      });
    }

    if (text.includes('review-requested:@me')) {
      return JSON.stringify({
        data: { viewer: { login: 'owner' }, search: { nodes: [pullNode(3)] } },
      });
    }

    return JSON.stringify({
      data: { viewer: { login: 'owner' }, search: { nodes: [pullNode(1), pullNode(4)] } },
    });
  });

  const app = {
    panels: { github },
    linked: new Set(['https://github.com/example/site/pull/1']),
  } as unknown as Parameters<typeof createPanelRoutes>[0];

  const response = await mountRoutes('/api', createPanelRoutes(app)).request(
    '/api/github/overview',
  );

  const answer = (await response.json()) as {
    open: { authored: { number: number; linked: boolean }[]; reviewing: { number: number }[] };
    every: { number: number; linked: boolean }[];
    merged: { authored: { number: number }[] };
  };

  expect(answer.open.authored).toEqual([expect.objectContaining({ number: 1, linked: true })]);
  expect(answer.open.reviewing.map(({ number }) => number)).toEqual([3]);
  expect(answer.every.map(({ number, linked }) => [number, linked])).toEqual([
    [4, false],
    [3, false],
    [1, true],
  ]);
  expect(answer.merged.authored.map(({ number }) => number)).toEqual([2]);
  expect(
    calls.filter((args) => args.some((arg) => arg.includes('review-requested:@me'))),
  ).toHaveLength(1);
});

test.each(['ready', 'draft', 'close', 'reopen'] as const)(
  '%s validates the pull identity and returns state and GitHub failures',
  async (action) => {
    const f = fixture();
    const { routes } = f;
    const ready = f[action];
    const path = `/api/github/pulls/example/site/4/${action}`;
    const response = await routes.fetch(post(path, {}));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(ready.mock.calls).toEqual([['example/site', 4]]);

    for (const invalid of [
      '/api/github/pulls/example/site/not-a-number/ready',
      '/api/github/pulls/example/site/1000000000/ready',
      '/api/github/pulls/bad%20owner/site/4/ready',
    ]) {
      expect((await routes.fetch(post(invalid.replace(/ready$/, action), {}))).status).toBe(404);
    }

    expect(ready).toHaveBeenCalledTimes(1);
    ready.mockRejectedValueOnce(new RequestError('stale', 'No longer an open draft.'));
    expect((await routes.fetch(post(path, {}))).status).toBe(409);
    ready.mockRejectedValueOnce(new GithubError('GitHub did not accept that.'));

    const failed = await routes.fetch(post(path, {}));

    expect(failed.status).toBe(502);
    expect(await failed.json()).toEqual({ error: 'GitHub did not accept that.' });
  },
);

test('a GitHub failure it has no message for answers with the GitHub hint, not Jira', async () => {
  const f = fixture();

  f.ready.mockRejectedValueOnce(new Error('gh exited 1'));

  const failed = await f.routes.fetch(post('/api/github/pulls/example/site/4/ready', {}));

  expect(failed.status).toBe(502);
  expect(await failed.json()).toEqual({
    error: 'GitHub read failed.',
  });
});

test('workflow re-runs validate failed or all mode and preserve GitHub failures', async () => {
  const f = fixture();
  const path = '/api/github/runs/example/site/7/rerun';

  for (const mode of ['failed', 'all']) {
    expect((await f.routes.fetch(post(path, { mode }))).status).toBe(200);
  }

  expect(f.rerunRun.mock.calls).toEqual([
    ['example/site', 7, { mode: 'failed' }],
    ['example/site', 7, { mode: 'all' }],
  ]);

  for (const body of [{}, { mode: 'job' }, { mode: '--web' }, { mode: 1 }]) {
    await refusal(f.routes.fetch(post(path, body)));
  }

  expect(f.rerunRun).toHaveBeenCalledTimes(2);
  f.rerunRun.mockRejectedValueOnce(new RequestError('stale', 'Workflow is running.'));
  expect((await f.routes.fetch(post(path, { mode: 'all' }))).status).toBe(409);
});

test('a review keeps its verdict, summary and inline comments, and refuses empty ones', async () => {
  const { review, routes } = fixture();
  const path = '/api/github/pulls/example/site/4/reviews';
  const head = 'c'.repeat(40);

  const response = await routes.fetch(
    post(path, {
      event: 'REQUEST_CHANGES',
      head,
      body: ' Needs a test ',
      comments: [{ path: 'src/a.ts', side: 'new', start: 3, end: 5, body: 'Why?' }],
    }),
  );

  expect(response?.status).toBe(200);
  expect(review.mock.calls[0]).toEqual([
    'example/site',
    4,
    {
      event: 'REQUEST_CHANGES',
      head,
      body: 'Needs a test',
      comments: [{ path: 'src/a.ts', side: 'new', start: 3, end: 5, body: 'Why?' }],
    },
  ]);

  for (const body of [
    { event: 'MERGE', head, comments: [] },
    { event: 'APPROVE', comments: [] },
    { event: 'COMMENT', head, body: '', comments: [] },
    {
      event: 'COMMENT',
      head,
      comments: [{ path: 'a', side: 'middle', start: 1, end: 1, body: 'x' }],
    },
    { event: 'COMMENT', head, comments: [{ path: 'a', side: 'new', start: 4, end: 2, body: 'x' }] },
  ]) {
    expect((await routes.fetch(post(path, body))).status).toBe(400);
  }

  expect(review).toHaveBeenCalledTimes(1);
});

test('bad input answers with the message for what was wrong', async () => {
  const { routes } = fixture();
  const pull = '/api/github/pulls/example/site/4';
  const head = 'c'.repeat(40);
  const comment = { path: 'a', side: 'new', start: 1, end: 1, body: 'x' };

  for (const [part, body, message] of [
    [
      'reviews',
      { event: 'MERGE', head, comments: [] },
      'Choose Comment, Approve or Request changes.',
    ],
    ['reviews', { event: 'COMMENT', comments: [] }, 'Reload the pull request and review again.'],
    ['reviews', { event: 'COMMENT', head }, 'A review takes up to 100 inline comments.'],
    ['reviews', { event: 'COMMENT', head, comments: [] }, 'Add a comment or an inline note'],
    ['reviews', { event: 'COMMENT', head, comments: [null] }, 'Pick a side of the diff.'],
    ['reviews', { event: 'COMMENT', head, comments: [{ ...comment, start: 0 }] }, 'line numbers'],
    ['reviews', { event: 'COMMENT', head, comments: [{ ...comment, end: 0.5 }] }, 'line numbers'],
    ['reviews', { event: 'COMMENT', head, comments: [{ ...comment, start: 2 }] }, 'starts before'],
    ['reviews', { event: 'COMMENT', head, comments: [{ ...comment, path: ' ' }] }, 'up to 1000'],
    ['reviews', { event: 'COMMENT', head, comments: [], body: 4 }, 'at most 65000'],
    ['merge', { method: 'FAST', head }, 'Choose how to merge.'],
    ['merge', { method: 'MERGE', head: 'abc' }, 'Reload the pull request and merge again.'],
    ['labels', { action: 'toggle', name: 'bug' }, 'Add a label or take one off.'],
    ['labels', { action: 'add', name: ' ' }, 'Pick a label.'],
    ['reviewers', { action: 'ask', login: 'octocat' }, 'Ask for a review or take one back.'],
    ['reviewers', { action: 'request', login: 'not a login' }, 'Pick someone to review.'],
    ['reviewers', { action: 'request', login: 'octocat', team: '../x' }, 'Pick a team to review.'],
    ['description', {}, 'Write a description.'],
    ['comments', { body: ' ' }, 'Write up to 65000 characters.'],
    ['threads/resolve', { thread: 'a b' }, 'Pick a thread.'],
    ['threads/resolve', {}, 'Pick a thread.'],
    ['threads/unresolve', { thread: '../x' }, 'Pick a thread.'],
    ['threads/reply', { body: 'Thanks' }, 'Pick a thread.'],
    ['threads/reply', { thread: 'PRRT_a', body: '  ' }, 'Write up to 65000 characters.'],
  ] as const) {
    const path = `${pull}/${part}`;

    expect(await refusal(routes.fetch(post(path, body)))).toContain(message);
  }

  const issue = '/api/jira/issues/PROJ-1';

  for (const [part, body, message] of [
    ['comments', { body: '' }, 'Write up to 32000 characters.'],
    ['transitions', { id: 'done' }, 'Pick a status.'],
    ['assignee', {}, 'Pick someone to assign.'],
  ] as const) {
    const path = `${issue}/${part}`;

    expect(await refusal(routes.fetch(post(path, body)))).toContain(message);
  }
});

test("a merge takes one of GitHub's methods and the full head commit", async () => {
  const { merge, routes } = fixture();
  const path = '/api/github/pulls/example/site/4/merge';
  const head = 'b'.repeat(40);

  expect((await routes.fetch(post(path, { method: 'REBASE', head })))?.status).toBe(200);
  expect(merge.mock.calls[0]).toEqual(['example/site', 4, { method: 'REBASE', head }]);

  for (const body of [
    { method: 'FAST_FORWARD', head },
    { method: 'SQUASH' },
    { method: 'SQUASH', head: 'abc123' },
  ]) {
    expect((await routes.fetch(post(path, body))).status).toBe(400);
  }

  expect(merge).toHaveBeenCalledTimes(1);
});

test('a reviewer is asked or taken off by login, or a team by its slug', async () => {
  const { changeReviewer, routes } = fixture();
  const path = '/api/github/pulls/example/site/4/reviewers';

  expect((await routes.fetch(post(path, { action: 'request', login: 'sam' })))?.status).toBe(200);
  expect(
    (await routes.fetch(post(path, { action: 'remove', login: 'Front End', team: 'front-end' })))
      ?.status,
  ).toBe(200);
  expect(changeReviewer.mock.calls).toEqual([
    ['example/site', 4, { action: 'request', login: 'sam' }],
    ['example/site', 4, { action: 'remove', login: 'Front End', team: 'front-end' }],
  ]);

  for (const body of [
    { action: 'approve', login: 'sam' },
    { action: 'request' },
    { action: 'request', login: 'not a login' },
    { action: 'request', login: 'sam', team: '../admins' },
  ]) {
    expect((await routes.fetch(post(path, body))).status).toBe(400);
  }

  expect(changeReviewer).toHaveBeenCalledTimes(2);
});

test('a label goes on or comes off by name, and a bad one never reaches GitHub', async () => {
  const { changeLabel, readLabels, routes } = fixture();
  const path = '/api/github/pulls/example/site/4/labels';

  expect((await routes.fetch(post(path, { action: 'add', name: 'needs review' })))?.status).toBe(
    200,
  );
  expect((await routes.fetch(post(path, { action: 'remove', name: 'bug' })))?.status).toBe(200);
  expect(changeLabel.mock.calls).toEqual([
    ['example/site', 4, { action: 'add', name: 'needs review' }],
    ['example/site', 4, { action: 'remove', name: 'bug' }],
  ]);

  for (const body of [
    { action: 'rename', name: 'bug' },
    { action: 'add' },
    { action: 'add', name: '   ' },
    { action: 'add', name: 'x'.repeat(51) },
    { action: 'add', name: 'two\nlines' },
  ]) {
    expect((await routes.fetch(post(path, body))).status).toBe(400);
  }

  expect(changeLabel).toHaveBeenCalledTimes(2);

  const list = '/api/github/repos/example/site/labels';
  const read = await routes.fetch(new Request(`http://127.0.0.1:3141${list}`));

  expect(await read?.json()).toEqual([{ name: 'bug', color: 'd73a4a' }]);
  expect(readLabels.mock.calls[0]?.[0]).toBe('example/site');
});

test('a job is re-run by its repository and id, and nothing else matches', async () => {
  const { rerunJob, routes } = fixture();
  const path = '/api/github/jobs/example/site/71/rerun';

  expect((await routes.fetch(post(path, {})))?.status).toBe(200);
  expect(rerunJob.mock.calls).toEqual([['example/site', 71]]);

  for (const other of [
    '/api/github/jobs/example/site/abc/rerun',
    '/api/github/jobs/site/71/rerun',
  ]) {
    expect((await routes.fetch(post(other, {}))).status).toBe(404);
  }

  expect(rerunJob).toHaveBeenCalledTimes(1);
});

test('a description can be rewritten or emptied, but not left out', async () => {
  const { describe, routes } = fixture();
  const path = '/api/github/pulls/example/site/4/description';

  expect((await routes.fetch(post(path, { body: ' New summary \n' })))?.status).toBe(200);
  expect((await routes.fetch(post(path, { body: '' })))?.status).toBe(200);
  expect(describe.mock.calls).toEqual([
    ['example/site', 4, 'New summary'],
    ['example/site', 4, ''],
  ]);

  for (const body of [{}, { body: 5 }, { body: 'x'.repeat(65_001) }]) {
    expect((await routes.fetch(post(path, body))).status).toBe(400);
  }

  expect(describe).toHaveBeenCalledTimes(2);
});

test('attachment images keep the same-origin policy and never forward browser credentials', async () => {
  const { routes, readImage } = fixture();
  const path = '/api/github/pulls/example/site/4/image';
  const source = 'https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789abc';

  const signed =
    'https://private-user-images.githubusercontent.com/123/456-12345678-1234-1234-1234-123456789abc.png?jwt=server-only';

  const panel = createGithubPanel(async () =>
    JSON.stringify({
      data: {
        repository: {
          pullRequest: {
            number: 4,
            repository: { nameWithOwner: 'example/site' },
            body: `![Screenshot](${source})`,
            bodyHTML: `<img src="${signed}">`,
          },
        },
      },
    }),
  );

  readImage.mockImplementation(panel.readImage);

  const upstream = spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'image/png' },
    }),
  );

  try {
    const response = await routes.fetch(
      new Request(`http://127.0.0.1:3141${path}?source=${encodeURIComponent(source)}`, {
        headers: { cookie: 'pi=session', authorization: 'Bearer browser-secret' },
      }),
    );

    expect(response?.status).toBe(200);
    expect(response?.headers.get('content-type')).toBe('image/png');
    expect(response?.headers.get('cache-control')).toBe('private, no-store');
    expect(response?.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(response?.headers.get('x-content-type-options')).toBe('nosniff');
    expect((await response?.arrayBuffer())?.byteLength).toBe(3);
    expect(upstream.mock.calls[0]?.[0]).toBe(signed);
    expect(new Headers(upstream.mock.calls[0]?.[1]?.headers).has('cookie')).toBe(false);
    expect(new Headers(upstream.mock.calls[0]?.[1]?.headers).has('authorization')).toBe(false);

    const rejected = await routes.fetch(
      new Request(`http://127.0.0.1:3141${path}?source=https://evil.test/a.png`),
    );

    expect(rejected?.status).toBe(404);
    expect(rejected?.headers.get('cache-control')).toBe('private, no-store');
    expect(upstream).toHaveBeenCalledTimes(1);
  } finally {
    upstream.mockRestore();
  }
});

test('GitHub failures answer with the safe message and avatars fall back to not found', async () => {
  const { routes } = fixture();

  const pulls = await routes.fetch(new Request('http://127.0.0.1:3141/api/github/pulls'));

  expect(pulls?.status).toBe(502);
  expect(await pulls?.json()).toEqual({
    error: 'GitHub read failed.',
  });

  const avatar = await routes.fetch(
    new Request('http://127.0.0.1:3141/api/jira/avatar?u=https://example.com/a.png'),
  );

  expect(avatar?.status).toBe(404);
});
