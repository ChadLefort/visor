/** @vitest-environment happy-dom */
import { afterEach, beforeEach, expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import { testQueryClient } from '@visor/testing/render.fixture';

import { closeSideChat } from '@/web/side-chats/side-chat';
import { renderWebComponent } from '@/web/testing/render.fixture';

import {
  pullChatBackend,
  pullChatEntry,
  PullChatRoot,
  pullChatRoutes,
  QuietEventSource,
} from './PullChat.fixture';

const streams = Object.getOwnPropertyDescriptor(globalThis, 'EventSource');

beforeEach(() => {
  Object.assign(globalThis, { EventSource: QuietEventSource });
});

// The side chat's store is a plain module one, so each test closes it.
afterEach(() => {
  closeSideChat();

  if (streams) Object.defineProperty(globalThis, 'EventSource', streams);
  else Reflect.deleteProperty(globalThis, 'EventSource');
});

it('Guided review opens a side chat whose hot spots open the diff, and reopens it after', async () => {
  const backend = pullChatBackend();

  const { user, router } = await renderWebComponent(<PullChatRoot />, {
    dashboard: backend.dashboard(),
    route: pullChatEntry,
    routes: pullChatRoutes,
    handleRequest: backend.handleRequest,
  });

  const drawer = () => screen.getByRole('dialog');

  const starts = () =>
    backend.requests.filter(({ method, path }) => method === 'POST' && path === '/api/chats');

  const guidedReview = async () => {
    await user.click(await screen.findByRole('button', { name: 'Guided review' }));
    await waitFor(() => expect(drawer().textContent).toContain('adds a column without a default'));
  };

  await guidedReview();

  const [started] = starts();

  expect(String(started?.body?.content)).toStartWith('Guided review of #1 ');
  expect(started?.body?.links).toEqual({
    pullRequest: 'https://github.com/fixture/scroll/pull/1',
  });
  expect(String(started?.body?.context)).toContain(
    '1. db/migrations/0004_users.sql (+40 -0; migration): /github/fixture/scroll/pull/1?tab=files&file=db%2Fmigrations%2F0004_users.sql',
  );
  expect(String(started?.body?.context)).toContain('guided review');
  expect(String(started?.body?.context)).toContain('```diff\ndiff --git a/src/a.ts');

  // A hot spot opens its file and line behind the drawer, in the app rather than a page load, and
  // the drawer stays for the next question.
  const hotSpot = drawer().querySelector<HTMLAnchorElement>('a[href*="file=src%2Fa.ts"]');

  if (!hotSpot) throw new Error('The hot spot link is missing.');

  let loadedPage = true;

  // After the app's own handlers, which keep a link they handle from loading a page.
  window.addEventListener(
    'click',
    (event) => {
      loadedPage = !event.defaultPrevented;
    },
    { once: true },
  );
  await user.click(hotSpot);
  await waitFor(() => expect(router.state.location.search.file).toBe('src/a.ts'));
  expect([
    router.state.location.search.line,
    loadedPage,
    document.querySelector('.side-chat') !== null,
  ]).toEqual([2, false, true]);

  await user.click(within(drawer()).getByRole('button', { name: 'Close side chat' }));
  await waitFor(() => expect(document.querySelector('.side-chat')).toBeNull());
  await guidedReview();
  expect(starts()).toHaveLength(1);
});

it('Guided review opens an archived guided review again rather than starting another', async () => {
  const backend = pullChatBackend({ archived: true });

  const queryClient = testQueryClient();

  const { user } = await renderWebComponent(<PullChatRoot />, {
    queryClient,
    dashboard: backend.dashboard(),
    route: pullChatEntry,
    routes: pullChatRoutes,
    handleRequest: backend.handleRequest,
  });

  // The archived list has answered before the button is pressed.
  await waitFor(() =>
    expect(
      queryClient
        .getQueriesData<{ items: unknown[] }>({ queryKey: ['archived'] })
        .some(([, page]) => page?.items.length),
    ).toBe(true),
  );
  await user.click(await screen.findByRole('button', { name: 'Guided review' }));
  await waitFor(() =>
    expect(screen.getByRole('dialog').textContent).toContain('adds a column without a default'),
  );
  expect(backend.requests.filter(({ path }) => path === '/api/chats')).toEqual([]);
});
