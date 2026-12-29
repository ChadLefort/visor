import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { eventually } from '@visor/testing/eventually.fixture';
import { toastQueue, toastViews } from '@visor/ui/toasts/toast';
import { renderToStaticMarkup } from 'react-dom/server';

import { useStartJira } from './useStartJira';

afterEach(() => {
  mock.restore();
  toastQueue.clear();
});

const mount = (client: QueryClient, key: string) => {
  const state: { current?: ReturnType<typeof useStartJira> } = {};

  const keep = (current: typeof state.current) => (state.current = current);

  const Probe = () => {
    keep(useStartJira(key, () => {}));

    return null;
  };

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );

  if (!state.current) throw new Error('Jira start hook did not render');

  return state.current;
};

it('waits on a start already running elsewhere instead of starting the issue twice', async () => {
  const client = new QueryClient();
  const started: string[] = [];
  const bodies: unknown[] = [];

  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

        const { pathname } = new URL(url, 'http://visor.test');

        if (pathname === '/api/chats/runs-in') return Response.json({ vm: null, choices: [] });

        const key = /^\/api\/jira\/([^/]+)\/start$/.exec(pathname)?.[1];

        if (init?.method !== 'POST' || !key) {
          throw new Error(`Unexpected ${init?.method} ${pathname}`);
        }

        started.push(key);
        bodies.push(init.body);

        return Response.json({ key });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );

  const running = client
    .getMutationCache()
    .build(client, { mutationKey: ['jira-start', 'PROJ-7'] });

  running.state = { ...running.state, status: 'pending' };

  try {
    const start = mount(client, 'PROJ-7');
    const other = mount(client, 'PROJ-8');

    expect(start.pending).toBe(true);
    expect(other.pending).toBe(false);
    await start.start();
    await other.start();
    await eventually(() => started.length > 0 && client.isMutating() === 1);
    expect(started).toEqual(['PROJ-8']);
    expect(bodies).toEqual(['{}']);
  } finally {
    client.clear();
  }
});

it('says in a toast when a start fails, and offers no Try again that could start it twice', async () => {
  const client = new QueryClient();
  const tries: string[] = [];

  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

        const { pathname } = new URL(url, 'http://visor.test');

        if (pathname === '/api/chats/runs-in') return Response.json({ vm: null, choices: [] });

        tries.push(pathname);

        return Response.json({ error: 'PROJ-9 has no worktree yet.' }, { status: 409 });
      },
      { preconnect: globalThis.fetch.preconnect },
    ),
  );

  try {
    await mount(client, 'PROJ-9').start();

    const failed = await eventually(() => Object.values(toastViews.getState())[0], {
      message: 'The failed start raised no toast.',
    });

    expect(failed).toMatchObject({
      kind: 'error',
      title: "Couldn't start PROJ-9",
      detail: 'PROJ-9 has no worktree yet.',
    });
    expect(failed.action).toBeUndefined();
    expect(tries).toEqual(['/api/jira/PROJ-9/start']);
  } finally {
    client.clear();
  }
});
