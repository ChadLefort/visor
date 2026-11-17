/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { dashboard } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { LinkPicker } from './LinkPicker';
import type { LinkOffer } from './offer';
import type { LinkChoice } from './useLinkSearch';

const PROJECTS = [
  { path: '/repos/visor', name: 'visor', icon: 'code' as const },
  { path: '/repos/site', name: 'site', icon: 'globe' as const },
];

// A to-do's offer: tickets without pull requests, events, projects, chats and a typed web link.
const TODO_OFFER: LinkOffer = { work: true, pulls: false, events: true, projects: true, web: true };

const openPicker = async (offer: LinkOffer, linked = {}) => {
  const asked: string[] = [];
  const chosen: LinkChoice[] = [];

  const view = await renderWebComponent(
    <LinkPicker
      offer={offer}
      linked={linked}
      onLink={(choice) => chosen.push(choice)}
      className="chip"
      placement="bottom start"
    />,
    {
      dashboard: { ...dashboard, projects: PROJECTS },
      handleRequest: (request) => {
        const { pathname } = new URL(request.url);

        asked.push(pathname);

        if (pathname === '/api/jira/issues/board')
          return Response.json([
            {
              key: 'PROJ-5334',
              summary: 'Settings page update',
              status: 'To Do',
              statusCategory: 'new',
              type: 'Story',
              priority: 'Medium',
              updated: '2026-11-10T10:00:00.000Z',
            },
          ]);

        if (pathname === '/api/calendar/sources') return Response.json({ events: [], home: [] });

        if (pathname === '/api/github/pulls')
          return Response.json({ login: 'owner', authored: [], reviewing: [] });

        if (pathname === '/api/github/pulls/search' || pathname === '/api/jira/issues/search')
          return Response.json([]);

        return undefined;
      },
    },
  );

  return { ...view, asked, chosen };
};

const search = (text: string) =>
  fireEvent.input(screen.getByRole('searchbox'), { target: { value: text } });

const groups = (menu: HTMLElement) =>
  within(menu)
    .queryAllByRole('group')
    .map((group) => group.firstChild?.textContent);

it("offers a to-do's kinds: tickets and projects, but no pull requests or anything from GitHub", async () => {
  const page = await openPicker(TODO_OFFER);

  await page.user.click(
    screen.getByRole('button', { name: 'Link an event, ticket, project or web link' }),
  );

  const menu = await screen.findByRole('menu', {
    name: 'Events, tickets, projects and web links',
  });

  await waitFor(() => expect(groups(menu)).toEqual(['Tickets', 'Projects']));
  expect(page.asked.some((path) => path.startsWith('/api/github'))).toBe(false);

  search('vis');
  await waitFor(() =>
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toContain('visor'),
  );
  expect(within(menu).queryByRole('menuitem', { name: /site/ })).toBeNull();

  await page.user.click(within(menu).getByRole('menuitem', { name: 'visor' }));
  expect(page.chosen).toEqual([{ kind: 'project', path: '/repos/visor', name: 'visor' }]);
  // The searches it waited on reached the board and the calendar, and still not GitHub.
  expect(page.asked).toContain('/api/jira/issues/board');
  expect(page.asked.some((path) => path.startsWith('/api/github'))).toBe(false);
});

it('offers a typed or pasted http or https link, and only one the to-do could keep', async () => {
  const page = await openPicker({ web: true }, { url: ['https://example.com/linked'] });

  await page.user.click(screen.getByRole('button', { name: 'Link a web link' }));

  const menu = await screen.findByRole('menu', { name: 'Web links' });

  for (const refused of [
    'example.com/notes',
    'ftp://example.com/notes',
    'https://user:secret@example.com/',
    'https://example.com/two words',
  ]) {
    search(refused);
    // The menu shows its empty note in a row of its own.
    expect(await within(menu).findByText('Nothing matches.')).toBeTruthy();
    expect(within(menu).queryByRole('menuitem', { name: /^Link / })).toBeNull();
  }

  search('https://example.com/linked');

  const linked = await within(menu).findByRole('menuitem', {
    name: /Link https:\/\/example.com\/linked/,
  });

  expect(linked.getAttribute('aria-disabled')).toBe('true');

  search('  http://example.com/notes?page=2  ');
  await page.user.click(
    await within(menu).findByRole('menuitem', { name: 'Link http://example.com/notes?page=2' }),
  );
  expect(page.chosen).toEqual([{ kind: 'url', url: 'http://example.com/notes?page=2' }]);
});

it('puts a pasted pull request first, before the plain web link to it, where both are offered', async () => {
  const page = await openPicker({ work: true, web: true });
  const url = 'https://github.com/acme/bookshop/pull/1335';

  await page.user.click(
    screen.getByRole('button', { name: 'Link a ticket, pull request or web link' }),
  );

  const menu = await screen.findByRole('menu', { name: 'Tickets, pull requests and web links' });

  search(url);
  await waitFor(() => expect(groups(menu)).toEqual(['Pull requests', 'Web link']));
  expect(within(menu).getAllByRole('menuitem')[0]?.textContent).toContain('bookshop#1335');
  expect(within(menu).getAllByRole('menuitem')[1]?.textContent).toBe(`Link ${url}`);
});
