/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import { toastQueue, toastViews } from '@visor/ui/toast';

import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { DashboardSearchSchema } from '@/web/router/search';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { LinkedItems } from './LinkedItems';

afterEach(() => toastQueue.clear());

const PULL = 'https://github.com/owner/repository/pull/1';

const CHATS = ['Login flow', 'Export button', 'Search ranking'];

const chat = (summary: string, index: number) => ({
  ...generalTicket,
  kind: 'chat' as const,
  key: `chat-${index}`,
  summary,
  updatedAt: `2026-11-0${index + 1}T09:00:00Z`,
});

type Held = { label: string; settle: (outcome: 'ok' | 'fail') => void };

// Visor's backend held open: each link, and each dashboard read while `holdReads` is on, waits until
// the test answers it, so a test can look at the page meanwhile and answer in any order.
const heldBackend = (linked: string[]) => {
  const links = new Set(linked);
  const held: Held[] = [];
  const state = { holdReads: false };

  const hold = (label: string) =>
    new Promise<'ok' | 'fail'>((settle) => {
      held.push({ label, settle });
    });

  const current = (): Dashboard => ({
    ...dashboard,
    tickets: [],
    chats: CHATS.map((summary, index) => ({
      ...chat(summary, index),
      ...(links.has(summary) ? { pullRequests: [{ number: 1, url: PULL }] } : {}),
    })),
  });

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/dashboard') {
      // What the backend had when the read started, however late it's answered.
      const answer = current();

      if (state.holdReads) await hold('read');

      return Response.json(answer);
    }

    const key = /^\/api\/tickets\/([^/]+)\/links$/.exec(pathname)?.[1];
    const summary = CHATS[Number(key?.replace('chat-', ''))];

    if (!summary || request.method !== 'POST') return undefined;

    const body = (await request.json()) as { pullRequest?: string };
    const set = body.pullRequest === PULL;

    if ((await hold(`${set ? 'link' : 'unlink'} ${summary}`)) === 'fail')
      return Response.json({ error: 'The backend could not save it.' }, { status: 500 });

    if (set) links.add(summary);
    else links.delete(summary);

    return Response.json({ ok: true });
  };

  /** Waits for the backend to be asked `label`, then answers it. */
  const answer = async (label: string, outcome: 'ok' | 'fail' = 'ok') => {
    await waitFor(() => expect(held.map((entry) => entry.label)).toContain(label));

    const [entry] = held.splice(
      held.findIndex((item) => item.label === label),
      1,
    );

    entry?.settle(outcome);
  };

  return { handleRequest, current, links, held, state, answer };
};

const renderLinked = async (linked: string[]) => {
  const backend = heldBackend(linked);

  const view = await renderWebComponent(
    <LinkedItems target={{ kind: 'pull', url: PULL, repository: 'owner/repository' }} />,
    {
      dashboard: backend.current(),
      validateSearch: DashboardSearchSchema,
      handleRequest: backend.handleRequest,
    },
  );

  const section = () => screen.getByRole('region', { name: 'Linked work' });

  // The chats the panel lists as linked, by title.
  const listed = () => CHATS.filter((summary) => within(section()).queryByText(summary));

  const link = async (summary: string) => {
    await view.user.click(within(section()).getByRole('button', { name: 'Link a chat' }));
    await view.user.click(
      await screen.findByRole('menuitemcheckbox', { name: new RegExp(`^${summary}`) }),
    );
    await view.user.keyboard('{Escape}');
  };

  const unlink = (summary: string) =>
    view.user.click(within(section()).getByRole('button', { name: `Remove link to ${summary}` }));

  return { ...view, backend, section, listed, link, unlink };
};

it('lists a linked chat at once, marks it linked in the picker, and keeps the controls usable', async () => {
  const f = await renderLinked([]);

  await f.link('Login flow');

  expect(f.listed()).toEqual(['Login flow']);
  expect(f.backend.held.map((entry) => entry.label)).toEqual(['link Login flow']);
  expect(
    within(f.section()).getByRole('button', { name: 'Link a chat' }).hasAttribute('disabled'),
  ).toBe(false);

  await f.user.click(within(f.section()).getByRole('button', { name: 'Link a chat' }));

  const linked = screen.getByRole('menuitemcheckbox', { name: /^Login flow/ });

  expect(linked.getAttribute('aria-checked')).toBe('true');
  expect(linked.textContent).toContain('Linked');
  expect(
    screen.getByRole('menuitemcheckbox', { name: /^Export button/ }).getAttribute('aria-checked'),
  ).toBe('false');
  await f.user.keyboard('{Escape}');

  await f.backend.answer('link Login flow');
  await waitFor(() => expect(f.backend.links).toEqual(new Set(['Login flow'])));
  expect(f.listed()).toEqual(['Login flow']);
});

it('rolls back only the link the backend refused, naming the chat in a toast', async () => {
  const f = await renderLinked(['Export button']);

  await f.unlink('Export button');
  await f.link('Search ranking');
  expect(f.listed()).toEqual(['Search ranking']);

  await f.backend.answer('unlink Export button', 'fail');
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toEqual([
      expect.objectContaining({
        title: "Couldn't remove the link to Export button",
        detail: 'The backend could not save it.',
      }),
    ]),
  );
  expect(f.listed()).toEqual(['Export button', 'Search ranking']);

  await f.backend.answer('link Search ranking');
  await waitFor(() =>
    expect(f.backend.links).toEqual(new Set(['Export button', 'Search ranking'])),
  );
  expect(f.listed()).toEqual(['Export button', 'Search ranking']);
});

it('keeps quick links and unlinks in order, past a read that started before them', async () => {
  const f = await renderLinked([]);

  await f.link('Login flow');
  await f.link('Export button');
  await f.unlink('Login flow');
  expect(f.listed()).toEqual(['Export button']);
  expect(f.backend.held.map((entry) => entry.label)).toEqual(['link Login flow']);

  // A read from before any change lands first, with the backend's old answer.
  f.backend.state.holdReads = true;
  void f.queryClient.refetchQueries({ queryKey: ['dashboard'] });
  await f.backend.answer('read');
  await waitFor(() => expect(f.queryClient.isFetching()).toBe(0));
  expect(f.listed()).toEqual(['Export button']);

  await f.backend.answer('link Login flow');
  expect(f.listed()).toEqual(['Export button']);
  await f.backend.answer('link Export button');
  await f.backend.answer('unlink Login flow');
  await f.backend.answer('read');

  await waitFor(() => expect(f.backend.held).toEqual([]));
  expect(f.backend.links).toEqual(new Set(['Export button']));
  expect(f.listed()).toEqual(['Export button']);
});
