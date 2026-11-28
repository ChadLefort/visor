/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { CalendarEvent } from '@visor/shared/calendar';
import { type LinkedPlanning, planningEvent } from '@visor/shared/planning';
import type { Todo } from '@visor/shared/todo-list';
import type { Ticket } from '@visor/shared/types';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { displayDay } from '@visor/ui/display-time';
import { toastQueue, toastViews } from '@visor/ui/toast';

import { useDashboardPart } from '~/web/data/dashboard';
import { dashboard, generalTicket } from '~/web/local-tasks/test-fixtures';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { TicketLinks } from './TicketLinks';

afterEach(() => toastQueue.clear());

const KEY = 'chat-12345678-1234-4234-8234-123456789abc';
const PULL = 'https://github.com/acme/bookshop/pull/1329';
const TODO = 'todo-12345678-1234-4234-8234-123456789abc';
const OTHER_TODO = 'todo-22345678-1234-4234-8234-123456789abc';
const EVENT = 'event-11111111-1111-4111-8111-111111111111';

const chat: Ticket = {
  ...generalTicket,
  key: KEY,
  kind: 'chat',
  repository: '/repos/bookshop',
  linkedTicket: { key: 'PROJ-5334' },
  pullRequest: { number: 1329, url: PULL },
  pullRequests: [{ number: 1329, url: PULL }],
};

const todo = (id: string, title: string, keys: string[] = []): Todo => ({
  id,
  revision: 3,
  title,
  notes: 'Some notes.',
  ...(keys.length ? { conversationKeys: keys } : {}),
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
});

// Tomorrow at this hour, so it's among the events the picker offers whatever day the test runs.
const soon = new Date(Date.now() + 86_400_000);

const event: CalendarEvent = {
  id: EVENT,
  title: 'Release review',
  body: '',
  time: {
    kind: 'timed',
    start: new Date(soon.setUTCMinutes(0, 0, 0)).toISOString(),
    end: new Date(soon.getTime() + 3_600_000).toISOString(),
    timeZone: 'UTC',
  },
  links: { conversationKeys: [KEY] },
  revision: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

// An all-day event the day after tomorrow, which the picker dates as it dates timed ones.
const offsiteDay = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);

const offsite: CalendarEvent = {
  ...event,
  id: 'event-22222222-2222-4222-8222-222222222222',
  title: 'Team offsite',
  time: {
    kind: 'all-day',
    startDate: offsiteDay,
    endDate: new Date(Date.parse(offsiteDay) + 86_400_000).toISOString().slice(0, 10),
  },
  links: {},
};

const issue = (key: string, summary: string, status: string) => ({
  key,
  summary,
  status,
  statusCategory: 'indeterminate',
  type: 'Story',
  priority: 'Medium',
  updated: '2026-11-10T10:00:00.000Z',
});

const pull = (number: number, title: string) => ({
  repository: 'acme/bookshop',
  number,
  title,
  url: `https://github.com/acme/bookshop/pull/${number}`,
  author: 'owner',
  draft: false,
  state: 'open',
  branch: `PROJ-${number}`,
  base: 'main',
  additions: 1,
  deletions: 1,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-11-10T10:00:00.000Z',
});

type Posted = { path: string; body: unknown };

const linksChat = (body: unknown) => JSON.stringify(body).includes(`"conversationKeys":["${KEY}"]`);

// The chat's todos and events once a todo or event edit has linked it or taken it off.
const replanned = (current: LinkedPlanning, path: string, body: unknown): LinkedPlanning => {
  const id = path.split('/')[3];

  if (path.startsWith('/api/todos/'))
    return {
      ...current,
      todos: linksChat(body)
        ? [...current.todos, { id: id ?? '', title: 'Write release notes', completed: false }]
        : current.todos.filter((item) => item.id !== id),
    };

  if (path.startsWith('/api/calendar/'))
    return {
      ...current,
      events: linksChat(body) ? current.events : current.events.filter((item) => item.id !== id),
    };

  return current;
};

// What the chat's header reads besides its todos and events, which follow what's written.
const routes = () => ({
  [`/api/tickets/${KEY}/links`]: {
    ticketId: KEY,
    identity: null,
    jira: { state: 'available', url: 'https://jira.example/browse/PROJ-5334' },
    github: { state: 'unavailable', reason: 'Fixture' },
    repository: { state: 'unavailable', reason: 'Fixture' },
  },
  [`/api/calendar/${EVENT}`]: event,
  '/api/calendar/sources': { events: [event, offsite], home: [] },
  '/api/jira/issues/board': [
    issue('PROJ-5334', 'Settings page update', 'In Review'),
    issue('PROJ-5340', 'Filter settings by section', 'To Do'),
  ],
  '/api/github/pulls': {
    login: 'owner',
    authored: [pull(1329, 'Settings update'), pull(1335, 'Lazy-load thumbnails')],
    reviewing: [],
  },
});

// The header over the chat as the dashboard holds it, as the page shows it from its snapshot.
const ChatHeader = () => {
  const ticket = useDashboardPart(({ chats }) => chats?.find((item) => item.key === KEY)).data;

  return ticket ? <TicketLinks ticket={ticket} /> : null;
};

// The linked todo, completed long ago, which the dashboard no longer carries.
const doneLongAgo = {
  ...todo(TODO, 'Plan the release', [KEY]),
  completedAt: '2026-01-02T00:00:00.000Z',
};

const openHeader = async ({
  planning = { todos: [], events: [] },
  refuse = false,
  done = false,
  ticket = chat,
}: { planning?: LinkedPlanning; refuse?: boolean; done?: boolean; ticket?: Ticket } = {}) => {
  const posted: Posted[] = [];
  const answers: Record<string, unknown> = routes();
  let linked = planning;

  const view = await renderWebComponent(
    <ContextMenuProvider>
      <ChatHeader />
    </ContextMenuProvider>,
    {
      dashboard: {
        ...dashboard,
        chats: [ticket],
        todos: [
          ...(done ? [] : [todo(TODO, 'Plan the release', [KEY])]),
          todo(OTHER_TODO, 'Write release notes'),
        ],
      },
      handleRequest: async (request) => {
        const path = new URL(request.url).pathname;

        if (request.method === 'POST') {
          const body = await request.json();

          posted.push({ path, body });

          if (refuse)
            return Response.json({ error: 'The backend could not save it.' }, { status: 500 });

          linked = replanned(linked, path, body);

          return Response.json(path.startsWith('/api/todos') ? todo(OTHER_TODO, 'x') : chat);
        }

        if (path === `/api/planning/${KEY}`) return Response.json(linked);

        if (path === '/api/todos/lookup')
          return Response.json({ items: done ? [doneLongAgo] : [] });

        return path in answers
          ? Response.json(answers[path])
          : Response.json({ error: 'Not in this test.' }, { status: 404 });
      },
    },
  );

  return { ...view, posted };
};

const header = () => screen.getByRole('navigation', { name: 'Chat links' });

it('links and unlinks anything from + Link, grouped, with what is linked checked', async () => {
  const page = await openHeader({
    planning: { todos: [{ id: TODO, title: 'Plan the release', completed: false }], events: [] },
  });

  await page.user.click(
    await screen.findByRole('button', { name: 'Link a todo, event, ticket or pull request' }),
  );

  // Four kinds don't fit a phone's prompt, so it says only Search; the title names them.
  expect(
    (
      await screen.findByRole('searchbox', {
        name: 'Search todos, events, tickets and pull requests',
      })
    ).getAttribute('placeholder'),
  ).toBe('Search');

  const menu = await screen.findByRole('menu', {
    name: 'Todos, events, tickets and pull requests',
  });

  await waitFor(() =>
    expect(
      within(menu)
        .getAllByRole('group')
        .map((group) => group.firstChild?.textContent),
    ).toEqual(['Todos', 'Events', 'Tickets', 'Pull requests']),
  );

  expect(
    within(menu).getByRole('menuitemcheckbox', { name: /Team offsite/ }).textContent,
  ).toContain(`${displayDay(offsiteDay)}, all day`);
  expect(displayDay(offsiteDay)).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);

  for (const name of [/Plan the release/, /PROJ-5334/, /bookshop#1329/]) {
    const linked = within(menu).getByRole('menuitemcheckbox', { name });

    expect(linked.getAttribute('aria-checked')).toBe('true');
    expect(linked.getAttribute('aria-disabled')).toBeNull();
    expect(linked.textContent).toContain('Linked');
  }

  // Each pick links or unlinks in place, and the menu stays open for the next.
  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: /bookshop#1335/ }));
  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: /PROJ-5340/ }));
  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: /PROJ-5334/ }));
  await waitFor(() =>
    expect(page.posted.map(({ body }) => body)).toEqual([
      { pullRequest: pull(1335, '').url },
      { linkedTickets: [{ key: 'PROJ-5340', summary: 'Filter settings by section' }] },
      { unlinkTicket: 'PROJ-5334' },
    ]),
  );
  expect(
    within(menu)
      .getByRole('menuitemcheckbox', { name: /bookshop#1335/ })
      .getAttribute('aria-checked'),
  ).toBe('true');
});

it('shows every ticket the chat links, its primary first, and keeps a todo linked elsewhere', async () => {
  const page = await openHeader({
    ticket: { ...chat, linkedTickets: [{ key: 'PROJ-5340' }] },
    // Linked through an event rather than naming this chat, so it can't come off here.
    planning: {
      todos: [{ id: OTHER_TODO, title: 'Write release notes', completed: false }],
      events: [],
    },
  });

  await waitFor(() =>
    expect(
      within(header())
        .getAllByRole('link', { name: /PROJ-/ })
        .map((chip) => chip.textContent?.slice(0, 9)),
    ).toEqual(['PROJ-5334', 'PROJ-5340']),
  );

  await page.user.click(
    await screen.findByRole('button', { name: 'Link a todo, event, ticket or pull request' }),
  );

  const kept = await screen.findByRole('menuitemcheckbox', { name: /Write release notes/ });

  expect(kept.getAttribute('aria-checked')).toBe('true');
  expect(kept.getAttribute('aria-disabled')).toBe('true');

  // Taking the primary off makes the next one the primary at once.
  await page.user.keyboard('{Escape}');
  await page.user.click(
    screen.getByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' }),
  );
  expect(within(header()).getAllByRole('link', { name: /PROJ-/ })).toHaveLength(1);
  await waitFor(() =>
    expect(page.posted.map(({ body }) => body)).toEqual([{ unlinkTicket: 'PROJ-5334' }]),
  );
});

it('links a todo to the running chat through the todo, and shows its chip at once', async () => {
  const page = await openHeader();

  await page.user.click(
    await screen.findByRole('button', { name: 'Link a todo, event, ticket or pull request' }),
  );
  await page.user.click(
    await screen.findByRole('menuitemcheckbox', { name: /Write release notes/ }),
  );

  expect(await within(header()).findByRole('link', { name: /Write release notes/ })).toBeTruthy();
  await waitFor(() =>
    expect(page.posted).toEqual([
      {
        path: `/api/todos/${OTHER_TODO}/edit`,
        body: {
          title: 'Write release notes',
          notes: 'Some notes.',
          conversationKeys: [KEY],
          revision: 3,
        },
      },
    ]),
  );
});

it("shows the chat's todos and events as chips that open them, and removes a link", async () => {
  const page = await openHeader({
    planning: {
      todos: [{ id: TODO, title: 'Plan the release', completed: false }],
      events: [planningEvent(event)],
    },
  });

  const todoChip = await within(header()).findByRole('link', { name: /Plan the release/ });

  expect(todoChip.getAttribute('href')).toBe(`/todos?todo=${TODO}`);
  expect(
    within(header())
      .getByRole('link', { name: /Release review/ })
      .getAttribute('href'),
  ).toStartWith(`/calendar?event=${EVENT}`);

  await page.user.click(
    await screen.findByRole('button', { name: 'Remove link to event Release review' }),
  );
  await page.user.click(
    screen.getByRole('button', { name: 'Remove link to todo Plan the release' }),
  );

  expect(
    within(header()).queryByRole('link', { name: /Plan the release|Release review/ }),
  ).toBeNull();
  await waitFor(() =>
    expect(page.posted.map(({ path }) => path)).toEqual([
      `/api/calendar/${EVENT}/edit`,
      `/api/todos/${TODO}/edit`,
    ]),
  );
  expect(page.posted[0]?.body).toMatchObject({ links: { conversationKeys: [] }, revision: 1 });
  expect(page.posted[1]?.body).toMatchObject({ conversationKeys: [], revision: 3 });
});

it('removes the link to a todo done long ago, which the dashboard no longer carries', async () => {
  const page = await openHeader({
    done: true,
    planning: { todos: [{ id: TODO, title: 'Plan the release', completed: true }], events: [] },
  });

  await page.user.click(
    await screen.findByRole('button', { name: 'Remove link to todo Plan the release' }),
  );
  await waitFor(() =>
    expect(page.posted).toEqual([
      {
        path: `/api/todos/${TODO}/edit`,
        body: expect.objectContaining({ conversationKeys: [], revision: 3 }),
      },
    ]),
  );
  expect(Object.values(toastViews.getState())).toEqual([]);
});

it('removes the ticket and the pull request from their ×, at once', async () => {
  const page = await openHeader();

  await page.user.click(
    await screen.findByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' }),
  );
  await page.user.click(
    screen.getByRole('button', { name: 'Remove link to pull request bookshop#1329' }),
  );

  expect(within(header()).queryByRole('link', { name: /PROJ-5334|bookshop#1329/ })).toBeNull();
  await waitFor(() =>
    expect(page.posted.map(({ body }) => body)).toEqual([
      { unlinkTicket: 'PROJ-5334' },
      { unlinkPullRequest: PULL },
    ]),
  );
});

it('puts a link the backend refuses back, and says so in a toast', async () => {
  const page = await openHeader({ refuse: true });

  await page.user.click(
    await screen.findByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' }),
  );

  await waitFor(() =>
    expect(Object.values(toastViews.getState()).map(({ title }) => title)).toEqual([
      "Couldn't remove the link to PROJ-5334",
    ]),
  );
  expect(await within(header()).findByRole('link', { name: /PROJ-5334/ })).toBeTruthy();
  expect(page.posted).toHaveLength(1);
});

it("offers Open, Open in Jira and Remove link from a chip's right-click menu", async () => {
  const page = await openHeader();
  const chip = await screen.findByRole('link', { name: /PROJ-5334/ });

  await waitFor(() => expect(page.queryClient.isFetching()).toBe(0));
  await page.user.pointer({ keys: '[MouseRight]', target: chip });

  const menu = await screen.findByRole('menu', { name: 'Actions' });

  expect(
    within(menu)
      .getAllByRole('menuitem')
      .map((item) => item.textContent),
  ).toEqual(['Open PROJ-5334', 'Open in Jira', 'Remove link']);

  await page.user.click(within(menu).getByRole('menuitem', { name: 'Remove link' }));
  await waitFor(() =>
    expect(page.posted.map(({ body }) => body)).toEqual([{ unlinkTicket: 'PROJ-5334' }]),
  );
});
