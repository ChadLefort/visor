import type { GithubPull, GithubPulls } from '@visor/shared/github/github';
import { withStage, withStanding } from '@visor/shared/github/github-stage';

const pull = (number: number, state: GithubPull['state'], draft = false): GithubPull =>
  withStanding(
    withStage({
      repository: 'example/site',
      number,
      title: `${state} change ${number}`,
      url: `https://github.com/example/site/pull/${number}`,
      author: 'owner',
      draft,
      state,
      branch: `change-${number}`,
      base: 'main',
      additions: 1,
      deletions: 0,
      review: 'approved',
      mergeable: 'mergeable',
      checks: 'passed',
      labels: [{ name: 'bug' }],
      updatedAt: '2026-11-01T12:00:00Z',
    }),
  );

const DATA: Record<string, GithubPulls> = {
  open: {
    login: 'owner',
    authored: [pull(1, 'open'), pull(2, 'open', true)],
    reviewing: [pull(3, 'open')],
  },
  merged: { login: 'owner', authored: [pull(4, 'merged'), pull(5, 'merged')], reviewing: [] },
  closed: { login: 'owner', authored: [pull(6, 'closed', true)], reviewing: [] },
};

const EVERY_ONLY: Record<string, GithubPull[]> = { open: [pull(7, 'open')] };

export const pullHistoryBackend = () => {
  const requests: string[] = [];
  let failHistory = false;

  const handleRequest = (request: Request) => {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/')) return undefined;

    if (url.pathname === '/api/github/pulls') {
      const state = url.searchParams.get('state') ?? 'open';

      requests.push(state);

      if (failHistory && state === 'closed') {
        return Response.json({ error: 'Fixture history unavailable.' }, { status: 502 });
      }

      return Response.json(DATA[state]);
    }

    if (url.pathname === '/api/github/pulls/all') {
      const state = url.searchParams.get('state') ?? 'open';
      const listed = DATA[state];

      return Response.json([
        ...(listed?.authored ?? []),
        ...(listed?.reviewing ?? []),
        ...(EVERY_ONLY[state] ?? []),
      ]);
    }

    return Response.json({ error: 'No live services in this fixture.' }, { status: 404 });
  };

  return {
    handleRequest,
    requests,
    failHistory: (fail: boolean) => {
      failHistory = fail;
    },
  };
};
