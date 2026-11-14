/** @jest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { LinkSync } from '@visor/shared/link';
import { renderComponent } from '@visor/testing/render.fixture';
import { toastViews } from '@visor/ui/toast';

import { LinkSettings } from './LinkSettings';

const tower = { url: 'https://visor-tower.example.com', name: 'Tower' };
const macbook = { url: 'https://pi-macbook.example.com', name: 'MacBook' };

// The group as Tower leads it, which keeps the sync choices; each answer waits for `answer`, which
// can turn it down.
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

        const refusal = await new Promise<string | undefined>((resolve) => waiting.push(resolve));

        if (refusal) return Response.json({ error: refusal }, { status: 503 });

        sync = { ...sync, ...choice };

        return Response.json(view());
      }

      return undefined;
    },
  });

  const todos = await screen.findByRole<HTMLInputElement>('switch', { name: /Sync to-dos/ });
  const calendar = screen.getByRole<HTMLInputElement>('switch', { name: /Sync the calendar/ });

  const answer = async (refusal?: string) => {
    await waitFor(() => expect(waiting.length).toBe(1));
    waiting.shift()?.(refusal);
  };

  return { ...page, todos, calendar, sent, answer };
};

test('the sync switches start off and a flip shows before the group answers, then saves', async () => {
  const { user, todos, calendar, sent, answer } = await openGroup();

  expect(todos.checked).toBe(false);
  expect(calendar.checked).toBe(false);
  // A non-breaking hyphen keeps "to-dos" whole when the line wraps on a phone.
  expect(todos.closest('label')?.textContent).toContain('the same to\u2011dos.');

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
  // A second answer under the same prefix, which the backends' poll would hold.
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
    { kind: 'error', title: "Couldn't turn off to-do sync", detail: 'Tower is not reachable.' },
  ]);
});
