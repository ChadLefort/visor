/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { LinkSync } from '@visor/shared/link/link';
import { renderComponent } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toasts/toast';

import { LinkSettings } from './LinkSettings';

const tower = { url: 'https://visor-tower.example.com', name: 'Tower' };
const macbook = { url: 'https://pi-macbook.example.com', name: 'MacBook' };

const openGroup = async (start: LinkSync = { todos: false, calendar: false }) => {
  let sync = start;
  const sent: unknown[] = [];
  const waiting: ((refusal?: string) => void)[] = [];

  const view = () => ({
    linked: true,
    self: macbook.url,
    master: tower.url,
    members: [tower, macbook],
    sync,
  });

  const page = renderComponent(<LinkSettings />, {
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/link') return Response.json(view());

      if (pathname === '/api/link/backends') return Response.json([]);

      if (pathname === '/api/link/sync') {
        const choice: Partial<LinkSync> = await request.json();

        sent.push(choice);

        const refusal = await new Promise<string | undefined>((resolve) => {
          waiting.push(resolve);
        });

        if (refusal) return Response.json({ error: refusal }, { status: 503 });

        sync = { ...sync, ...choice };

        return Response.json(view());
      }

      return undefined;
    },
  });

  const todos = await screen.findByRole<HTMLInputElement>('switch', { name: /Sync todos/ });
  const calendar = screen.getByRole<HTMLInputElement>('switch', { name: /Sync the calendar/ });

  const answer = async (refusal?: string) => {
    await waitFor(() => expect(waiting.length).toBe(1));
    waiting.shift()?.(refusal);
  };

  return { ...page, todos, calendar, sent, answer };
};

test('the help beside Linked instances leads to the docs', async () => {
  const { user } = await openGroup();

  await user.click(screen.getByRole('button', { name: 'How linking works' }));
  expect(
    screen.getByRole('link', { name: 'Read how to link instances' }).getAttribute('href'),
  ).toBe('https://visor.chadlefort.com/docs/settings/instances/#link-instances');
});

test('the sync switches start off and a flip shows before the group answers, then saves', async () => {
  const { user, todos, calendar, sent, answer } = await openGroup();

  expect(todos.checked).toBe(false);
  expect(calendar.checked).toBe(false);

  await user.click(todos);

  expect(screen.queryByRole('alertdialog')).toBeNull();
  expect(todos.checked).toBe(true);
  await answer();
  expect(sent).toEqual([{ todos: true }]);
  expect(todos.checked).toBe(true);
  expect(calendar.checked).toBe(false);
});

test('an accepted sync writes the group’s view only, leaving the backends listed under the same key', async () => {
  const { user, todos, answer, queryClient } = await openGroup();
  const backends = ['link', 'backends'];

  await waitFor(() => expect(queryClient.getQueryData(backends)).toEqual([]));
  queryClient.setQueryData([...backends, 'https://visor-tower.example.com'], { held: true });

  await user.click(todos);
  await answer();

  await waitFor(() =>
    expect(queryClient.getQueryData<{ sync: LinkSync }>(['link'])?.sync.todos).toBe(true),
  );
  expect(queryClient.getQueryData(backends)).toEqual([]);
  expect(queryClient.getQueryData([...backends, 'https://visor-tower.example.com'])).toEqual({
    held: true,
  });
});

test('a sync flip the group refuses flips back with a toast', async () => {
  const { user, todos, sent, answer } = await openGroup({ todos: true, calendar: false });

  await user.click(todos);

  expect(todos.checked).toBe(false);
  await answer('Tower is not reachable.');
  await waitFor(() => expect(todos.checked).toBe(true));
  expect(sent).toEqual([{ todos: false }]);
  expect(Object.values(toastViews.getState())).toEqual([
    { kind: 'error', title: "Couldn't turn off todo sync", detail: 'Tower is not reachable.' },
  ]);
});

test("restarting a member's backend names it with its badge in the dialog", async () => {
  const backend = { bootId: 'boot-1', available: true, restarting: false };

  const { user } = renderComponent(<LinkSettings />, {
    handleRequest: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/link') {
        return Response.json({
          linked: true,
          self: macbook.url,
          master: tower.url,
          members: [{ ...tower, icon: 'server', shortName: 'Twr' }, macbook],
          sync: { todos: false, calendar: false },
        });
      }

      if (pathname === '/api/link/backends') {
        return Response.json([
          { url: tower.url, backend },
          { url: macbook.url, backend },
        ]);
      }

      return undefined;
    },
  });

  const restart = await screen.findByRole('button', { name: 'Restart backend on Tower' });

  await waitFor(() => expect(restart.hasAttribute('disabled')).toBe(false));
  await user.click(restart);

  const named = (await screen.findByRole('alertdialog')).querySelector('.instance-name');

  expect(named?.textContent).toBe('Tower');
  expect(named?.querySelector('.instance-badge svg')).not.toBeNull();
});

test('restarting every backend asks first, skips one out of reach and restarts this one last', async () => {
  const away = { url: 'https://away.example.com', name: 'Away' };
  const boots = new Map([macbook, tower].map(({ url }) => [url, 'first']));
  const restarted: string[] = [];

  const { user } = renderComponent(<LinkSettings />, {
    handleRequest: async (request) => {
      const { pathname, searchParams } = new URL(request.url);

      if (pathname === '/api/link') {
        return Response.json({
          linked: true,
          self: macbook.url,
          master: tower.url,
          members: [macbook, tower, away],
          sync: { todos: false, calendar: false },
        });
      }

      if (pathname === '/api/link/backends') {
        const asked = searchParams.get('url');

        return Response.json(
          [macbook, tower, away]
            .filter(({ url }) => !asked || url === asked)
            .map(({ url }) => ({
              url,
              ...(boots.has(url) && {
                backend: { bootId: boots.get(url), available: true, restarting: false },
              }),
            })),
        );
      }

      if (pathname === '/api/link/restart') {
        const { url, bootId }: { url: string; bootId: string } = await request.json();

        restarted.push(url);
        boots.set(url, 'second');

        return Response.json({ bootId, available: true, restarting: true });
      }

      return undefined;
    },
  });

  const restartAll = await screen.findByRole('button', { name: 'Restart all backends' });

  await user.click(restartAll);
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(restarted).toEqual([]);

  await user.click(restartAll);

  const dialog = await screen.findByRole('alertdialog');

  expect(dialog.textContent).toContain('Restart all linked backends?');
  await user.click(within(dialog).getByRole('button', { name: 'Restart all backends' }));
  await waitFor(() => expect(restarted).toEqual([tower.url, macbook.url]));
  await screen.findByText('Skipped: not reachable');
});

const SUMMARY = { complete: true, title: 'Update successful', detail: '' };

test('Update all starts the group, and each member says how far it is', async () => {
  const machines = [
    {
      url: tower.url,
      state: 'behind',
      note: 'Update it on that computer',
      command: 'sudo dnf install visor',
    },
    { url: macbook.url, state: 'updating', note: 'Downloading 0.3.0, 43%', progress: 35 },
  ];

  let running = false;

  renderComponent(<LinkSettings />, {
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/link') {
        return Response.json({
          linked: true,
          self: macbook.url,
          master: tower.url,
          members: [tower, macbook],
          sync: { todos: false, calendar: false },
        });
      }

      if (pathname === '/api/link/backends') return Response.json([]);

      if (pathname !== '/api/updates') return undefined;

      running ||= request.method === 'POST';

      return Response.json({ running, summary: SUMMARY, machines: running ? machines : [] });
    },
  });

  fireEvent.click(await screen.findByRole('button', { name: 'Update all' }));
  expect(await screen.findByText('Downloading 0.3.0, 43%')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Copy command for Tower' })).toBeDefined();
  expect(
    screen.getByRole('progressbar', { name: 'Update of MacBook' }).getAttribute('aria-valuenow'),
  ).toBe('35');
  expect(screen.getByRole('button', { name: 'Updating…' }).hasAttribute('disabled')).toBe(true);
});
