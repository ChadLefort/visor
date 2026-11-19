/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { dashboard } from '@/web/local-tasks/test-fixtures';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { LinkPicker } from './LinkPicker';
import type { LinkSearchProps } from './LinkSearch';
import type { Linked, LinkOffer } from './offer';
import type { LinkChoice } from './useLinkSearch';

const PROJECTS = [
  { path: '/repos/visor', name: 'visor', icon: 'code' as const },
  { path: '/repos/site', name: 'site', icon: 'globe' as const },
];

// A todo's offer: tickets without pull requests, events, projects, chats and a typed web link.
const TODO_OFFER: LinkOffer = { work: true, pulls: false, events: true, projects: true, web: true };

// A pull request whose branch names PROJ-5011.
const ticketPull = (number: number) => ({
  repository: 'acme/bookshop',
  number,
  title: `Part ${number}`,
  url: `https://github.com/acme/bookshop/pull/${number}`,
  author: 'owner',
  draft: false,
  state: 'open',
  branch: `PROJ-5011-part-${number}`,
  base: 'main',
  additions: 1,
  deletions: 0,
  review: 'none',
  mergeable: 'mergeable',
  checks: 'none',
  labels: [],
  updatedAt: '2026-11-10T10:00:00.000Z',
});

type PickerOptions = Pick<LinkSearchProps, 'single' | 'locked' | 'full'> & { linked?: Linked };

const openPicker = async (offer: LinkOffer, { linked = {}, ...options }: PickerOptions = {}) => {
  const asked: string[] = [];
  const chosen: LinkChoice[] = [];
  const unlinked: LinkChoice[] = [];

  const view = await renderWebComponent(
    <LinkPicker
      offer={offer}
      linked={linked}
      onLink={(choice) => chosen.push(choice)}
      onUnlink={(choice) => unlinked.push(choice)}
      className="chip"
      placement="bottom start"
      {...options}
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

        if (pathname === '/api/github/tickets/PROJ-5011/pulls')
          return Response.json(Array.from({ length: 10 }, (_, index) => ticketPull(1300 + index)));

        if (pathname === '/api/github/pulls/search' || pathname === '/api/jira/issues/search')
          return Response.json([]);

        return undefined;
      },
    },
  );

  return { ...view, asked, chosen, unlinked };
};

const search = (text: string) =>
  fireEvent.input(screen.getByRole('searchbox'), { target: { value: text } });

// Rows of any selection kind, in order: checkboxes, and radios for a kind a place holds one of.
const rowsOf = (menu: HTMLElement) => [...menu.querySelectorAll('[role^="menuitem"]')];

const groups = (menu: HTMLElement) =>
  within(menu)
    .queryAllByRole('group')
    .map((group) => group.firstChild?.textContent);

it("offers a todo's kinds: tickets and projects, but no pull requests or anything from GitHub", async () => {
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
  await waitFor(() => expect(rowsOf(menu).map((item) => item.textContent)).toContain('visor'));
  expect(within(menu).queryByRole('menuitemcheckbox', { name: /site/ })).toBeNull();

  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: 'visor' }));
  expect(page.chosen).toEqual([{ kind: 'project', path: '/repos/visor', name: 'visor' }]);
  // The searches it waited on reached the board and the calendar, and still not GitHub.
  expect(page.asked).toContain('/api/jira/issues/board');
  expect(page.asked.some((path) => path.startsWith('/api/github'))).toBe(false);
});

it('offers a typed or pasted http or https link, and only one the todo could keep', async () => {
  const page = await openPicker({ web: true }, { linked: { url: ['https://example.com/linked'] } });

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
    expect(within(menu).queryByRole('menuitemcheckbox', { name: /^Link / })).toBeNull();
  }

  search('https://example.com/linked');

  // What's linked already is checked, and picking it again takes it off.
  const linked = await within(menu).findByRole('menuitemcheckbox', {
    name: /Link https:\/\/example.com\/linked/,
  });

  expect(linked.getAttribute('aria-checked')).toBe('true');
  await page.user.click(linked);
  expect(page.unlinked).toEqual([{ kind: 'url', url: 'https://example.com/linked' }]);

  search('  http://example.com/notes?page=2  ');
  await page.user.click(
    await within(menu).findByRole('menuitemcheckbox', {
      name: 'Link http://example.com/notes?page=2',
    }),
  );
  expect(page.chosen).toEqual([{ kind: 'url', url: 'http://example.com/notes?page=2' }]);
  // It stays open for the next one.
  expect(screen.getByRole('menu', { name: 'Web links' })).toBe(menu);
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
  expect(rowsOf(menu)[0]?.textContent).toContain('bookshop#1335');
  expect(rowsOf(menu)[1]?.textContent).toBe(`Link ${url}`);
});

it("lists every pull request a typed Jira key names, in any case, from the ticket's own search", async () => {
  const page = await openPicker({ work: true });

  await page.user.click(screen.getByRole('button', { name: 'Link a ticket or pull request' }));

  const menu = await screen.findByRole('menu', { name: 'Tickets and pull requests' });

  search('proj-5011');

  // All ten, past the eight a search shows.
  await waitFor(() =>
    expect(within(menu).getAllByRole('menuitemcheckbox', { name: /bookshop#13/ })).toHaveLength(10),
  );
  expect(page.asked).toContain('/api/github/tickets/PROJ-5011/pulls');
  expect(page.asked).not.toContain('/api/github/pulls/search');

  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: /bookshop#1300/ }));
  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: /bookshop#1309/ }));
  expect(page.chosen.map((choice) => (choice.kind === 'pull' ? choice.number : 0))).toEqual([
    1300, 1309,
  ]);
});

it('picks one of a kind a place holds one of, and keeps locked and full rows as they are', async () => {
  const page = await openPicker(
    { projects: true, web: true },
    {
      linked: { project: ['/repos/site'], url: ['https://example.com/kept'] },
      single: ['project'],
      locked: { project: ['/repos/site'] },
      full: ['url'],
    },
  );

  await page.user.click(screen.getByRole('button', { name: 'Link a project or web link' }));

  const menu = await screen.findByRole('menu', { name: 'Projects and web links' });
  const site = await within(menu).findByRole('menuitemradio', { name: /site/ });

  expect(site.getAttribute('aria-checked')).toBe('true');
  expect(site.getAttribute('aria-disabled')).toBe('true');
  await page.user.click(within(menu).getByRole('menuitemradio', { name: 'visor' }));
  expect(page.chosen).toEqual([{ kind: 'project', path: '/repos/visor', name: 'visor' }]);
  expect(page.unlinked).toEqual([]);

  // A full kind still takes off what it has, and adds nothing more.
  search('https://example.com/kept');
  await page.user.click(await within(menu).findByRole('menuitemcheckbox', { name: /kept/ }));
  expect(page.unlinked).toEqual([{ kind: 'url', url: 'https://example.com/kept' }]);
  search('https://example.com/more');
  expect(
    (await within(menu).findByRole('menuitemcheckbox', { name: /more/ })).getAttribute(
      'aria-disabled',
    ),
  ).toBe('true');
});
