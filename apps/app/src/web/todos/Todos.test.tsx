/** @jest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { type AnyRootRoute, createRoute } from '@tanstack/react-router';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { Todo } from '@visor/shared/todo-list';
import { toastViews } from '@visor/ui/toast';

import { NewChat } from '@/web/chats/NewChat';
import { cronFixture } from '@/web/crons/sidebar-conversations.fixture';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { DashboardSearchSchema } from '@/web/router/search';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { todo } from './todo.fixture';
import { todosBackend, type TodosSeed } from './todos-backend.fixture';
import { todosRoutes, TodosShell } from './Todos.fixture';

const open = async (search = '', seed: TodosSeed = {}) => {
  const backend = todosBackend(seed);

  const view = await renderWebComponent(<TodosShell />, {
    dashboard: backend.current(),
    route: `/todos${search}`,
    routes: todosRoutes,
    handleRequest: backend.handleRequest,
    // The days fall in UTC, as the Chrome test's page pinned them.
    timeZone: 'UTC',
  });

  await screen.findByRole('textbox', { name: 'Add a to-do' });
  await waitFor(() => expect(document.querySelector('.todo-row')).not.toBeNull());

  const location = () => document.querySelector<HTMLElement>('.app-shell')?.dataset.location ?? '';

  const query = <T extends Element = HTMLElement>(selector: string) => {
    const found = document.querySelector<T & Element>(selector);

    if (!found) throw new Error(`Nothing matches ${selector}.`);

    return found;
  };

  // A button or link by its text or label, as the person reading the page finds it.
  const control = (text: string) => {
    const found = [...document.querySelectorAll<HTMLElement>('button, a')].find(
      (element) =>
        element.textContent?.trim() === text || element.getAttribute('aria-label') === text,
    );

    if (!found) throw new Error(`No button or link reads ${text}.`);

    return found;
  };

  const click = (target: string | Element) =>
    view.user.click(typeof target === 'string' ? control(target) : target);

  const menuItem = (text: string) =>
    screen.findAllByRole('menuitem').then((items) => {
      const found = items.find((item) => item.textContent?.includes(text));

      if (!found) throw new Error(`No menu item reads ${text}.`);

      return found;
    });

  return { ...view, ...backend, location, query, control, click, menuItem };
};

const capture = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Add a to-do' });

it('quick capture keeps a failed draft, then adds the to-do without starting work', async () => {
  const page = await open();

  page.state.fail = true;
  await page.user.type(capture(), 'Water the plants');
  await page.click('Add to-do');
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't add the to-do",
        detail: expect.stringContaining('Fixture save failed'),
      }),
    ),
  );
  expect(capture().value).toBe('Water the plants');
  page.state.fail = false;
  await page.click('Add to-do');
  await waitFor(() => expect(capture().value).toBe(''));
  await waitFor(() =>
    expect(screen.getByRole('grid', { name: 'Someday' }).textContent).toContain('Water the plants'),
  );
  expect(page.requests.map((request) => request.path)).toEqual(['/api/todos', '/api/todos']);
  expect(page.requests[1]?.body).toEqual({ title: 'Water the plants', notes: '' });
});

it('complete and reopen are revision-checked and move the row between groups', async () => {
  const page = await open();

  await page.click(page.query('[aria-label^="Complete "]'));
  // Completed to-dos fold away under a count until the owner opens them.
  await waitFor(() => page.query('[aria-controls="todos-completed"]'));

  // The row has folded away, so the page says what happened.
  const status = () => page.query('.todos-list [role="status"]').textContent;

  await waitFor(() => expect(status()).toBe('To-do completed.'));
  expect(document.querySelector('[aria-label^="Reopen "]')).toBeNull();
  expect(page.query('[aria-controls="todos-completed"]').textContent).toBe('Completed1');
  await page.click(page.query('[aria-controls="todos-completed"]'));
  await waitFor(() => page.query('[role="grid"][aria-label="Completed"] [aria-label^="Reopen "]'));
  await page.click(page.query('[aria-label^="Reopen "]'));
  await waitFor(() =>
    expect(document.querySelector('[aria-controls="todos-completed"]')).toBeNull(),
  );
  await waitFor(() =>
    page.query('[role="grid"]:not([aria-label="Completed"]) [aria-label^="Complete "]'),
  );
  await waitFor(() => expect(status()).toBe('To-do reopened.'));
  expect(
    page.requests.map(({ path, body }) => ({
      action: path.split('/').at(-1),
      revision: (body as { revision: number }).revision,
    })),
  ).toEqual([
    { action: 'complete', revision: 0 },
    { action: 'reopen', revision: 1 },
  ]);
});

it('the row opens the editor, and repeat and link edits save without starting work', async () => {
  const page = await open();

  await page.click(page.query('.todo-row'));
  await waitFor(() => expect(page.location()).toContain(`todo=${todo.id}`));
  // Each property is a chip that opens its own small editor.
  await page.click(await screen.findByRole('button', { name: 'Add repeat' }));
  await waitFor(() => page.query('.todo-recurrence'));

  const daily = [...document.querySelectorAll('.todo-recurrence .segment')].find(
    (element) => element.textContent === 'Daily',
  );

  if (!daily) throw new Error('The daily repeat is missing.');

  await page.click(daily);
  await waitFor(() => page.query('[aria-label="Repeat: Repeats daily"]'));
  await page.user.keyboard('{Escape}');
  await waitFor(() => expect(document.querySelector('.property-editor')).toBeNull());
  await page.click(page.query('[aria-label="Add web link"]'));
  await waitFor(() => page.query('.property-editor input'));
  await page.user.type(
    page.query('.property-editor input'),
    'https://github.com/example/repo/pull/42',
  );
  // Enter adds it, without saving the to-do, and closes the popover onto its chip.
  await page.user.keyboard('{Enter}');
  await waitFor(() => expect(document.querySelector('.property-editor')).toBeNull());
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Add web link');
  expect(page.requests).toEqual([]);
  await page.click('Save');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  expect(page.requests.map((request) => request.path.split('/').at(-1))).toEqual(['edit']);
  expect(page.requests[0]?.body).toMatchObject({
    title: todo.title,
    notes: todo.notes,
    dueAt: '2099-07-14T09:00:00.000Z',
    timeZone: 'UTC',
    repeat: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], times: ['09:00'] },
    urls: ['https://github.com/example/repo/pull/42'],
    revision: 0,
  });
});

it('the editor links a chat from the shared + Link, removes it from its ×, and saves the rest', async () => {
  const chat = (key: string, summary: string) => ({
    ...generalTicket,
    key,
    kind: 'chat' as const,
    summary,
  });

  const notes = 'chat-11111111-1234-4234-8234-123456789abc';
  const plan = 'chat-22222222-1234-4234-8234-123456789abc';

  const page = await open(`?todo=${todo.id}`, {
    todos: [{ ...todo, conversationKeys: [notes] }],
    dashboard: { chats: [chat(notes, 'Drafting notes'), chat(plan, 'Release plan')] },
  });

  await page.click(await screen.findByRole('button', { name: 'Link a chat' }));

  const linked = await page.menuItem('Drafting notes');

  expect(linked.textContent).toContain('Linked');
  expect(linked.getAttribute('aria-disabled')).toBe('true');
  await page.click(await page.menuItem('Release plan'));
  await page.click(screen.getByRole('button', { name: 'Remove link to Drafting notes' }));
  expect(screen.queryByRole('button', { name: 'Remove link to Drafting notes' })).toBeNull();
  expect(page.requests).toEqual([]);

  await page.click('Save');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]?.body).toMatchObject({ conversationKeys: [plan] });
});

it('agent work starts only from an explicit action, each through what Visor already has', async () => {
  const page = await open(`?todo=${todo.id}`);
  const due = new URL(page.query<HTMLAnchorElement>('.todo-due').href);

  expect(due.pathname).toBe('/calendar');
  expect(due.searchParams.get('date')).toBe('2099-07-14');
  await waitFor(() => page.query('.item-agent'));
  await page.click('More ways to do it');
  await page.click(await page.menuItem('Do on a schedule'));
  await waitFor(() =>
    expect(page.query('.cron-context').textContent).toContain('Context for each run'),
  );

  const schedule = [...document.querySelectorAll('label.switch')].find((label) =>
    label.textContent?.includes('Run on this schedule'),
  );

  expect(schedule?.querySelector('input')?.checked).toBe(false);

  // The schedule's own Close, the last one on the page, leaves the to-do open.
  const close = [...document.querySelectorAll('button[aria-label="Close"]')].at(-1);

  if (!close) throw new Error('The schedule has no Close.');

  await page.click(close);
  await waitFor(() => expect(document.querySelector('.cron-context')).toBeNull());
  expect(page.requests).toEqual([]);

  await page.click('More ways to do it');
  await page.click(await page.menuItem('Start as workflow'));
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests).toEqual([
    { path: `/api/todos/${todo.id}/start`, body: { revision: 0, action: 'board' } },
  ]);
  await page.click('Do with an agent');
  await page.click(await page.menuItem('General chat'));
  await waitFor(() => expect(page.location()).toStartWith('/chat?'));
  expect(new URL(page.location(), 'http://fixture').searchParams.get('link')).toBe(todo.id);
  expect(page.requests).toHaveLength(1);
});

// The to-dos page beside the real new chat, which "Do with an agent" opens.
const withNewChat = (root: AnyRootRoute) => [
  ...todosRoutes(root),
  createRoute({
    getParentRoute: () => root,
    path: '/chat',
    validateSearch: DashboardSearchSchema,
    component: () => <NewChat onCreated={() => undefined} />,
  }),
];

// What the chat starts with from that chip is NewChat.test.tsx's.
it("Do with an agent opens the new chat with the to-do in the composer's Link row", async () => {
  const backend = todosBackend({ todos: [{ ...todo, title: 'Plan the release' }] });

  const view = await renderWebComponent(<TodosShell />, {
    dashboard: backend.current(),
    route: `/todos?todo=${todo.id}`,
    routes: withNewChat,
    timeZone: 'UTC',
    handleRequest: async (request) => {
      const path = new URL(request.url).pathname;

      if (path === '/api/session')
        return Response.json({ authenticated: true, requiresAuth: true });

      return backend.handleRequest(request);
    },
  });

  const start = await screen.findByRole('button', { name: 'Do with an agent' });

  await view.user.click(start);

  const items = await screen.findAllByRole('menuitem');
  const general = items.find((item) => item.textContent?.includes('General chat'));

  if (!general) throw new Error('No General chat to start in.');

  // The new chat's composer loads as it opens.
  await act(() => view.user.click(general));

  const links = await screen.findByRole('group', { name: 'Where and links' });
  const name = 'Remove link to Plan the release';

  expect(await within(links).findByRole('button', { name })).toBeTruthy();
  // It's the only place the link shows, nothing under the greeting.
  expect(screen.getAllByRole('button', { name })).toHaveLength(1);
});

it('a to-do started as a workflow on another instance names it and opens its Board there', async () => {
  const glados = 'https://pi-glados.example.com';

  const page = await open('', {
    todos: [
      {
        ...todo,
        workflow: 'task-77777777-1234-4234-8234-123456789abc',
        workflowOn: glados,
      },
    ],
    instances: [{ url: glados, name: 'GLaDOS' }],
  });

  const chip = await screen.findByRole('button', { name: 'Open the Board on GLaDOS' });

  expect(chip.textContent).toBe('Board on GLaDOS');
  expect(document.querySelector('a[href="/board"]')).toBeNull();
  await page.click(chip);
  await waitFor(() =>
    expect(page.requests).toEqual([
      { path: '/api/link/sign-in', body: { url: glados, next: '/board' } },
    ]),
  );
});

it('a remote Board that does not answer says so in the warning tone, and an unlisted one goes by its host', async () => {
  const page = await open('', {
    todos: [
      {
        ...todo,
        workflow: 'task-77777777-1234-4234-8234-123456789abc',
        workflowOn: 'https://pi-portal.example.com',
      },
    ],
    unanswered: true,
  });

  // The instance's name comes last, so it's what a narrow row cuts short.
  const chip = await screen.findByRole('button', {
    name: 'Open the Board on pi-portal.example.com',
  });

  expect(chip.textContent).toBe('Board on pi-portal.example.com');
  await page.click(chip);

  const status = await waitFor(() => page.query('.todo-row .instance-unanswered'));

  expect(status.getAttribute('role')).toBe('status');
  expect(status.textContent).toBe("pi-portal.example.com isn't answering.");
});

const item = (letter: string, extra: Partial<Todo> = {}): Todo => ({
  ...todo,
  id: `todo-${letter.repeat(8)}-1234-4234-8234-123456789abc`,
  title: `To-do ${letter}`,
  notes: '',
  ...extra,
});

const rowTitles = (group: string) =>
  [...screen.getByRole('grid', { name: group }).querySelectorAll('.todo-row-title')].map(
    (title) => title.textContent,
  );

it('groups open to-dos by when they are due, with overdue ones in Today', async () => {
  const page = await open('', {
    todos: [
      item('d'),
      item('b', { dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }),
      item('a', { dueAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), timeZone: 'UTC' }),
      item('c'),
    ].toSorted((first, second) => first.title.localeCompare(second.title)),
  });

  expect(rowTitles('Today')).toEqual(['To-do a']);
  expect(
    screen.getByRole('grid', { name: 'Today' }).querySelector<HTMLElement>('.todo-row')?.dataset
      .overdue,
  ).toBe('true');
  expect(rowTitles('Tue, Jul 14, 2099')).toEqual(['To-do b']);
  expect(rowTitles('Someday')).toEqual(['To-do c', 'To-do d']);
  expect(
    [...document.querySelectorAll('.todo-group h2')].map((heading) => heading.textContent),
  ).toEqual(['Today', 'Upcoming', 'Someday']);
  expect(page.requests).toEqual([]);
});

it('a keyboard drag reorders rows within their group', async () => {
  const page = await open('', { todos: [item('a'), item('b'), item('c')] });
  const focused = () => document.activeElement;

  // Down the rows to the last one, then left to its drag handle, as a keyboard user would.
  act(() => page.query('.todo-row').focus());
  await page.user.keyboard('{ArrowDown}{ArrowDown}');
  await waitFor(() => expect(focused()?.textContent).toContain('To-do c'));
  await page.user.keyboard('{ArrowLeft}');
  await waitFor(() => expect(focused()?.getAttribute('aria-label')).toBe('Drag To-do c'));
  await page.user.keyboard('{Enter}');
  await waitFor(() => expect(focused()?.closest('.todo-drop-indicator')).not.toBeNull());

  for (let step = 0; step < 4; step += 1) {
    if (focused()?.getAttribute('aria-label')?.startsWith('Insert before')) break;

    await page.user.keyboard('{ArrowUp}');
  }

  await page.user.keyboard('{Enter}');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]).toEqual({
    path: `/api/todos/${item('c').id}/move`,
    body: { beforeId: item('a').id },
  });
  await waitFor(() => expect(rowTitles('Someday')).toEqual(['To-do c', 'To-do a', 'To-do b']));
});

it('rows show their chats live, offer to check off once they finish, and show the next run', async () => {
  const page = await open('', {
    todos: [
      item('a', { conversationKeys: ['chat-run'] }),
      item('b', { conversationKeys: ['chat-done'] }),
    ],
    dashboard: {
      chats: [
        {
          ...generalTicket,
          key: 'chat-run',
          kind: 'chat',
          summary: 'Drafting notes',
          status: 'running',
        },
        {
          ...generalTicket,
          key: 'chat-done',
          kind: 'chat',
          summary: 'Drafted notes',
          status: 'waiting',
        },
      ],
      crons: [
        {
          ...cronFixture,
          runs: [],
          nextRunAt: '2099-07-15T09:00:00.000Z',
          context: { todoIds: [item('b').id] },
        },
      ],
    },
  });

  const chat = await waitFor(() => page.query('[aria-label="Open Drafting notes"]'));

  expect(within(chat).getByRole('img').getAttribute('aria-label')).toBe('Running');

  // The running chat's to-do waits; the finished one's offers, and neither completes itself.
  const offers = document.querySelectorAll('.todo-chip[data-tone="accent"]');

  expect(offers).toHaveLength(1);
  expect(offers[0]?.closest('.todo-row')?.textContent).toContain('To-do b');
  expect(
    [...document.querySelectorAll('.todo-row')].find((row) => row.textContent?.includes('To-do b'))
      ?.textContent,
  ).toContain('Next ');
  expect(page.requests).toEqual([]);

  await page.click('Done? Check it off');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]).toEqual({
    path: `/api/todos/${item('b').id}/complete`,
    body: { revision: 0 },
  });

  await page.click('Open Drafting notes');
  await waitFor(() => expect(page.location()).toContain('chat-run'));
});

it('a row redraws its chat when only the chat changes', async () => {
  const running = { ...generalTicket, key: 'chat-run', kind: 'chat' as const, summary: 'Drafting' };

  const seed: TodosSeed = {
    todos: [item('a', { conversationKeys: ['chat-run'] })],
    dashboard: { chats: [{ ...running, status: 'running' }] },
  };

  const page = await open('', seed);

  await waitFor(() => page.query('[aria-label="Open Drafting"]'));
  expect(document.querySelector('.todo-chip[data-tone="accent"]')).toBeNull();

  // The to-dos stay as they were, so only the chat's own change can redraw the row.
  seed.dashboard = { chats: [{ ...running, summary: 'Drafted', status: 'waiting' }] };
  act(() => page.queryClient.setQueryData(DASHBOARD_KEY, page.current()));

  await waitFor(() => page.query('[aria-label="Open Drafted"]'));
  expect(document.querySelector('.todo-chip[data-tone="accent"]')).not.toBeNull();
});

let rejected = 0;
const countRejection = () => (rejected += 1);

afterEach(() => {
  process.off('unhandledRejection', countRejection);
});

it('a failed completion stays visible and can be retried without a rejected event promise', async () => {
  const page = await open();

  rejected = 0;
  process.on('unhandledRejection', countRejection);
  page.state.fail = true;
  await page.click(page.query('[aria-label^="Complete "]'));
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: expect.stringMatching(/^Couldn't complete /),
        detail: expect.stringContaining('Fixture save failed'),
      }),
    ),
  );
  expect(document.querySelector('[aria-label^="Complete "]')).not.toBeNull();
  expect(rejected).toBe(0);

  page.state.fail = false;
  await page.click(page.query('[aria-label^="Complete "]'));
  await waitFor(() => page.query('[aria-controls="todos-completed"]'));
  expect(rejected).toBe(0);
});

it('a schedule made from a repeating to-do shows on its next occurrence, its first one gone', async () => {
  const first = item('a');
  const repeat = { kind: 'interval' as const, every: 24, unit: 'hours' as const };

  const next = item('b', {
    title: 'Take the vitamins',
    series: first.id,
    dueAt: '2099-07-14T09:00:00.000Z',
    timeZone: 'UTC',
    repeat,
  });

  const page = await open(`?todo=${next.id}`, {
    todos: [next],
    dashboard: {
      crons: [
        {
          ...cronFixture,
          runs: [],
          nextRunAt: '2099-07-14T09:00:00.000Z',
          context: { todoIds: [first.id] },
        },
      ],
    },
  });

  const row = await waitFor(() => {
    const found = [...document.querySelectorAll('.todo-row')].find((element) =>
      element.textContent?.includes('Take the vitamins'),
    );

    if (!found) throw new Error('The occurrence has no row.');

    return found;
  });

  expect(row.textContent).toContain('Next ');
  await waitFor(() =>
    expect(document.querySelector('.item-agent')?.textContent).toContain('Morning briefing'),
  );

  // A new schedule names the series, and its context reads as the occurrence open now.
  await page.click('More ways to do it');
  await page.click(await page.menuItem('Do on a schedule'));
  await waitFor(() =>
    expect(page.query('.cron-context').textContent).toContain('Take the vitamins'),
  );
  expect(page.query('.cron-context').textContent).not.toContain('unavailable');
});

// Completed more than a week ago, the latest first, which the dashboard counts but doesn't carry.
const olderDone = (count: number): Todo[] =>
  Array.from({ length: count }, (_, index) => ({
    ...todo,
    id: `todo-${crypto.randomUUID()}`,
    title: `Done long ago ${index + 1}`,
    completedAt: new Date(Date.UTC(2026, 0, 31) - index * 60_000).toISOString(),
  }));

const completedRows = () => document.querySelectorAll('#todos-completed .todo-row').length;

it('Completed counts the older ones, reads them 50 at a time, and keeps its rows if Show more fails', async () => {
  let fails = true;

  const page = await open('', {
    todos: [{ ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }],
    olderDone: olderDone(60),
    moreFails: () => fails,
  });

  const toggle = () => page.query('[aria-controls="todos-completed"]');

  await waitFor(() => expect(toggle().textContent).toBe('Completed60'));
  await page.click(toggle());
  await waitFor(() => expect(completedRows()).toBe(50));
  await page.click('Show more');

  const failed = await waitFor(() => {
    const shown = Object.values(toastViews.getState()).find(
      (view) => view.title === "Couldn't show more completed to-dos",
    );

    if (shown?.action?.label !== 'Try again') throw new Error('No toast offers Try again.');

    return shown;
  });

  expect(completedRows()).toBe(50);
  fails = false;
  act(() => failed.action?.onPress());
  await waitFor(() => expect(completedRows()).toBe(60));
  expect(document.querySelector('.todos-more')).toBeNull();
});

it('opens a to-do done long ago by its address, and reopening it brings it back to the list', async () => {
  const [old] = olderDone(1);

  if (!old) throw new Error('No older to-do.');

  const page = await open(`?todo=${old.id}`, {
    todos: [{ ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }],
    olderDone: [old],
  });

  // The editor opens on it, its title in the title field.
  await waitFor(() =>
    expect(
      [...page.query('.form-modal').querySelectorAll<HTMLInputElement>('input, textarea')].map(
        (field) => field.value,
      ),
    ).toContain(old.title),
  );
  await page.user.keyboard('{Escape}');
  await page.click(page.query('[aria-controls="todos-completed"]'));
  await waitFor(() => page.query('[role="grid"][aria-label="Completed"] [aria-label^="Reopen "]'));
  await page.click(page.query('[aria-label^="Reopen "]'));
  await waitFor(() =>
    expect(document.querySelector('[aria-controls="todos-completed"]')).toBeNull(),
  );
  expect(
    [...document.querySelectorAll('.todo-row')].some((row) => row.textContent?.includes(old.title)),
  ).toBe(true);
});

// The editor's title field, by what it holds.
const titleField = (page: Awaited<ReturnType<typeof open>>, title: string) => {
  const field = [
    ...page.query('.form-modal').querySelectorAll<HTMLInputElement>('input, textarea'),
  ].find((item) => item.value === title);

  if (!field) throw new Error(`No field holds ${title}.`);

  return field;
};

const renameInEditor = async (page: Awaited<ReturnType<typeof open>>, from: string, to: string) => {
  const field = await waitFor(() => titleField(page, from));

  await page.user.clear(field);
  await page.user.type(field, to);
  await page.click('Save');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
};

const completedTitles = () =>
  [...document.querySelectorAll('#todos-completed .todo-row')].map((row) => row.textContent ?? '');

it('edits and deletes a to-do that only a later completed page holds, listing it once', async () => {
  const older = olderDone(60);
  const later = older[55];

  if (!later) throw new Error('No to-do on the second page.');

  const page = await open('', {
    todos: [{ ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }],
    olderDone: older,
  });

  await page.click(page.query('[aria-controls="todos-completed"]'));
  await waitFor(() => expect(completedRows()).toBe(50));
  await page.click('Show more');
  await waitFor(() => expect(completedRows()).toBe(60));

  const row = [...document.querySelectorAll<HTMLElement>('#todos-completed .todo-row')].find(
    (item) => item.textContent?.includes(later.title),
  );

  if (!row) throw new Error('The later to-do is missing.');

  await page.click(row);
  await renameInEditor(page, later.title, 'Renewed the passport');
  await waitFor(() =>
    expect(
      completedTitles().filter((title) => title.includes('Renewed the passport')),
    ).toHaveLength(1),
  );
  expect(completedRows()).toBe(60);

  await page.click(
    [...document.querySelectorAll<HTMLElement>('#todos-completed .todo-row')].find((item) =>
      item.textContent?.includes('Renewed the passport'),
    ) ?? row,
  );
  await page.click(await screen.findByRole('button', { name: 'Delete to-do' }));
  await page.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete to-do' }),
  );
  await waitFor(() => expect(completedRows()).toBe(59));
  expect(page.query('[aria-controls="todos-completed"]').textContent).toBe('Completed59');
});

it('opens a to-do done long ago by its address again after editing it, at its new revision', async () => {
  const [old] = olderDone(1);

  if (!old) throw new Error('No older to-do.');

  const page = await open(`?todo=${old.id}`, {
    todos: [{ ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }],
    olderDone: [old],
  });

  await renameInEditor(page, old.title, 'Passport renewed');
  await act(() => page.router.navigate({ to: '/todos', search: { todo: old.id } }));
  await renameInEditor(page, 'Passport renewed', 'Passport renewed in March');

  expect(
    page.requests.map(({ body }) => (body as { title: string; revision: number }).revision),
  ).toEqual([0, 1]);
});
