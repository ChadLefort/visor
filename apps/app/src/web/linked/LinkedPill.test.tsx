/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import type { CalendarEvent } from '@visor/shared/calendar/calendar';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { planningEvent } from '@visor/shared/todos/planning';
import type { LinkedPlanning } from '@visor/shared/todos/planning';
import type { Todo } from '@visor/shared/todos/todo-list';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { displayDay } from '@visor/ui/display-time';
import { toastQueue, toastViews } from '@visor/ui/toasts/toast';

import { useDashboardPart } from '~/web/data/dashboard';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { useLinkedItems } from './linked-items';
import { LinkedPill } from './LinkedPill';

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

const replanned = (current: LinkedPlanning, path: string, body: unknown): LinkedPlanning => {
  const id = path.split('/')[3];

  if (path.startsWith('/api/todos/')) {
    return {
      ...current,
      todos: linksChat(body)
        ? [...current.todos, { id: id ?? '', title: 'Write release notes', completed: false }]
        : current.todos.filter((item) => item.id !== id),
    };
  }

  if (path.startsWith('/api/calendar/')) {
    return {
      ...current,
      events: linksChat(body) ? current.events : current.events.filter((item) => item.id !== id),
    };
  }

  return current;
};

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
  '/api/jira/issues/suggestions': [
    issue('PROJ-5334', 'Settings page update', 'In Review'),
    issue('PROJ-5340', 'Filter settings by section', 'To Do'),
  ],
  '/api/jira/issues/PROJ-5334': issue('PROJ-5334', 'Settings page update', 'In Review'),
  '/api/github/pulls/acme/bookshop/1329': { pull: pull(1329, 'Settings update') },
  '/api/github/pulls': {
    login: 'owner',
    authored: [pull(1329, 'Settings update'), pull(1335, 'Lazy-load thumbnails')],
    reviewing: [],
  },
});

const Pill = ({ ticket }: { ticket: Ticket }) => <LinkedPill items={useLinkedItems(ticket)} />;

const ChatHeader = () => {
  const ticket = useDashboardPart(({ chats }) => chats?.find((item) => item.key === KEY)).data;

  return ticket ? <Pill ticket={ticket} /> : null;
};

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

          if (refuse) {
            return Response.json({ error: 'The backend could not save it.' }, { status: 500 });
          }

          linked = replanned(linked, path, body);

          return Response.json(path.startsWith('/api/todos') ? todo(OTHER_TODO, 'x') : chat);
        }

        if (path === `/api/planning/${KEY}`) return Response.json(linked);

        if (path === '/api/todos/lookup') {
          return Response.json({ items: done ? [doneLongAgo] : [] });
        }

        return path in answers
          ? Response.json(answers[path])
          : Response.json({ error: 'Not in this test.' }, { status: 404 });
      },
    },
  );

  return { ...view, posted };
};

type Page = Awaited<ReturnType<typeof openHeader>>;

const openMenu = async ({ user }: Page) => {
  await user.click(await screen.findByRole('button', { name: 'Everything linked' }));

  return screen.findByRole('dialog', { name: 'Linked' });
};

const rowNames = (group: HTMLElement) =>
  [...group.querySelectorAll('.linked-row-title')].map((title) => title.textContent);

const openPicker = async (page: Page) => {
  const menu = await openMenu(page);

  await page.user.click(within(menu).getByRole('row', { name: 'Link something…' }));
};

it('opens the ticket and pull request from their marks, named with their status', async () => {
  await openHeader();

  const pill = await screen.findByRole('group', { name: 'Linked' });
  const ticket = await within(pill).findByRole('link', { name: 'PROJ-5334, In Review' });
  const pullMark = await within(pill).findByRole('link', { name: /bookshop#1329, / });

  expect(ticket.getAttribute('href')).toBe('/jira/PROJ-5334');
  expect(ticket.dataset.stage).toBeTruthy();
  expect(ticket.textContent).toBe('');
  expect(pullMark.getAttribute('href')).toBe('/github/acme/bookshop/pull/1329');
  expect(within(pill).getByRole('button', { name: '2 linked' }).textContent).toBe('2');
});

const unlinked = {
  ...chat,
  linkedTicket: undefined,
  pullRequest: undefined,
  pullRequests: undefined,
};

const inVm = { workspaceRuntime: 'vm', vm: '/repos/bookshop' } as const;

it('offers only Link while nothing is linked, its VM not counted', async () => {
  const page = await openHeader({ ticket: { ...unlinked, ...inVm } });

  expect(screen.queryByRole('button', { name: /linked$/ })).toBeNull();

  await page.user.click(
    await screen.findByRole('button', { name: 'Link a todo, event, ticket or pull request' }),
  );
  expect(
    await screen.findByRole('searchbox', {
      name: 'Search todos, events, tickets and pull requests',
    }),
  ).toBeTruthy();
});

it('takes its title from the first link, and opens a row at its page', async () => {
  const page = await openHeader({
    ticket: { ...unlinked, ...inVm },
    planning: { todos: [{ id: TODO, title: 'Plan the release', completed: false }], events: [] },
  });

  await screen.findByRole('button', { name: 'Plan the release' });
  expect(screen.getByRole('button', { name: '1 linked' })).toBeTruthy();

  const menu = await openMenu(page);

  expect(within(menu).getByRole('rowgroup', { name: 'Running' })).toBeTruthy();
  await page.user.click(within(menu).getByRole('row', { name: /Plan the release/ }));
  await waitFor(() => expect(page.router.state.location.href).toBe(`/todos?todo=${TODO}`));
  expect(screen.queryByRole('dialog', { name: 'Linked' })).toBeNull();
});

it('lists the ticket staged work runs, then the others it links', async () => {
  const page = await openHeader({
    ticket: {
      ...unlinked,
      kind: 'coding',
      source: 'jira',
      linkedTickets: [{ key: 'PROJ-5340' }, { key: KEY }],
    },
  });

  const tickets = await within(await openMenu(page)).findByRole('rowgroup', { name: 'Tickets' });

  expect(rowNames(tickets)).toEqual([KEY, 'PROJ-5340']);
});

it('links and unlinks anything from Link something, grouped, with what is linked checked', async () => {
  const page = await openHeader({
    planning: { todos: [{ id: TODO, title: 'Plan the release', completed: false }], events: [] },
  });

  await openPicker(page);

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

  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: /bookshop#1335/ }));
  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: /PROJ-5340/ }));
  await page.user.click(within(menu).getByRole('menuitemcheckbox', { name: /PROJ-5334/ }));
  await waitFor(() =>
    expect(page.posted.map(({ body }) => body)).toEqual([
      { pullRequests: [pull(1335, '').url] },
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
    planning: {
      todos: [{ id: OTHER_TODO, title: 'Write release notes', completed: false }],
      events: [],
    },
  });

  const tickets = await within(await openMenu(page)).findByRole('rowgroup', { name: 'Tickets' });

  expect(rowNames(tickets)).toEqual(['PROJ-5334', 'PROJ-5340']);
  await page.user.keyboard('{Escape}');

  await openPicker(page);

  const kept = await screen.findByRole('menuitemcheckbox', { name: /Write release notes/ });

  expect(kept.getAttribute('aria-checked')).toBe('true');
  expect(kept.getAttribute('aria-disabled')).toBe('true');

  await page.user.keyboard('{Escape}');

  const menu = await openMenu(page);

  await page.user.click(
    within(menu).getByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' }),
  );
  expect(within(menu).getAllByRole('row', { name: /PROJ-/ })).toHaveLength(1);
  await waitFor(() =>
    expect(page.posted.map(({ body }) => body)).toEqual([{ unlinkTicket: 'PROJ-5334' }]),
  );
});

it('links a todo to the running chat through the todo, and counts it at once', async () => {
  const page = await openHeader();

  await openPicker(page);
  await page.user.click(
    await screen.findByRole('menuitemcheckbox', { name: /Write release notes/ }),
  );

  expect(await screen.findByRole('button', { name: '3 linked', hidden: true })).toBeTruthy();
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

it("shows the chat's todos and events as rows that open them, and removes a link", async () => {
  const page = await openHeader({
    planning: {
      todos: [{ id: TODO, title: 'Plan the release', completed: false }],
      events: [planningEvent(event)],
    },
  });

  const menu = await openMenu(page);

  expect(await within(menu).findByRole('row', { name: /Plan the release/ })).toBeTruthy();

  await page.user.click(
    await screen.findByRole('button', { name: 'Remove link to event Release review' }),
  );
  await page.user.click(
    screen.getByRole('button', { name: 'Remove link to todo Plan the release' }),
  );

  expect(within(menu).queryByRole('row', { name: /Plan the release|Release review/ })).toBeNull();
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

  await openMenu(page);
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

it('puts a link the backend refuses back, and says so in a toast', async () => {
  const page = await openHeader({ refuse: true });

  const menu = await openMenu(page);

  await page.user.click(
    within(menu).getByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' }),
  );

  await waitFor(() =>
    expect(Object.values(toastViews.getState()).map(({ title }) => title)).toEqual([
      "Couldn't remove the link to PROJ-5334",
    ]),
  );
  expect(await within(menu).findByRole('row', { name: /PROJ-5334/ })).toBeTruthy();
  expect(page.posted).toHaveLength(1);
});
