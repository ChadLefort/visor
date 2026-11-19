/** @vitest-environment happy-dom */
import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { QueryObserver } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira-panel';
import type { LinkView } from '@visor/shared/link';
import type { Todo, TodoProgress } from '@visor/shared/todo-list';
import { isMac } from '@visor/ui/keys/keymap';
import { toastViews } from '@visor/ui/toast';

import { cronFixture } from '@/web/crons/sidebar-conversations.fixture';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { planningOptions } from '@/web/planning/queries';
import { filters } from '@/web/router/filter-preferences';
import { renderWebComponent } from '@/web/testing/render.fixture';

import { PROGRESS_KEY } from './progress-cache';
import { isHeld, releaseStarts, SETTLE_MS, startHolder } from './start-hold';
import { todo } from './todo.fixture';
import { todosBackend, type TodosSeed } from './todos-backend.fixture';
import { todosRoutes, TodosShell } from './Todos.fixture';

// Rows, or a line saying why there are none: nothing due, the filters, or no answer for states.
const SHOWN = '.todo-row, .todos-filtered-empty, .todo-group-empty, .todos-states-failed';

const open = async (search = '', seed: TodosSeed = {}, shown = SHOWN) => {
  const backend = todosBackend(seed);

  const view = await renderWebComponent(<TodosShell />, {
    dashboard: backend.current(),
    route: `/todos${search}`,
    routes: todosRoutes,
    handleRequest: backend.handleRequest,
    // The days fall in UTC, as the Chrome test's page pinned them.
    timeZone: 'UTC',
  });

  await screen.findByRole('textbox', { name: 'Add a todo' });
  await waitFor(() => expect(document.querySelector(shown)).not.toBeNull());
  // Rows that just appeared hold every Start for a moment, as any move of the rows does.
  await waitFor(() => expect(isHeld()).toBe(false));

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

  // A plain menu's item, or a link picker's row, which checks what it links.
  const menuItem = (text: string) =>
    waitFor(() => {
      const found = [...document.querySelectorAll('[role^="menuitem"]')].find((item) =>
        item.textContent?.includes(text),
      );

      if (!found) throw new Error(`No menu item reads ${text}.`);

      return found;
    });

  return { ...view, ...backend, location, query, control, click, menuItem };
};

const capture = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Add a todo' });

it('quick capture keeps a failed draft, then adds the todo without starting work', async () => {
  const page = await open();

  page.state.fail = true;
  await page.user.type(capture(), 'Water the plants');
  await page.click('Add todo');
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't add the todo",
        detail: expect.stringContaining('Fixture save failed'),
      }),
    ),
  );
  expect(capture().value).toBe('Water the plants');
  page.state.fail = false;
  await page.click('Add todo');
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
  // Completed todos fold away under a count until the owner opens them.
  await waitFor(() => page.query('[aria-controls="todos-completed"]'));

  // The row has folded away, so the page says what happened.
  const status = () => page.query('.todos-list [role="status"]').textContent;

  await waitFor(() => expect(status()).toBe('Todo completed.'));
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
  await waitFor(() => expect(status()).toBe('Todo reopened.'));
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
  await page.click(screen.getByRole('button', { name: /^Link an event/ }));
  fireEvent.input(await screen.findByRole('searchbox', { name: /^Search events/ }), {
    target: { value: 'https://github.com/example/repo/pull/42' },
  });
  // Picking it adds it, without saving the todo.
  await page.click(await page.menuItem('Link https://github.com/example/repo/pull/42'));
  await screen.findByRole('button', { name: 'Remove link to github.com' });
  // Esc closes the picker, which stays open while it links, once its search is empty.
  fireEvent.input(screen.getByRole('searchbox', { name: /^Search events/ }), {
    target: { value: '' },
  });
  await page.user.keyboard('{Escape}');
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

  await page.click(await screen.findByRole('button', { name: /^Link an event/ }));

  const linked = await page.menuItem('Drafting notes');

  expect(linked.textContent).toContain('Linked');
  expect(linked.getAttribute('aria-checked')).toBe('true');
  await page.click(await page.menuItem('Release plan'));
  await page.user.keyboard('{Escape}');
  await page.click(screen.getByRole('button', { name: 'Remove link to Drafting notes' }));
  expect(screen.queryByRole('button', { name: 'Remove link to Drafting notes' })).toBeNull();
  expect(page.requests).toEqual([]);

  await page.click('Save');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]?.body).toMatchObject({ conversationKeys: [plan] });
});

it('agent work starts only from Start or a schedule, the schedule starting off', async () => {
  const page = await open(`?todo=${todo.id}`);
  const due = new URL(page.query<HTMLAnchorElement>('.todo-due').href);

  expect(due.pathname).toBe('/calendar');
  expect(due.searchParams.get('date')).toBe('2099-07-14');
  await waitFor(() => page.query('.item-agent'));
  // Start, beside the text, is how a todo starts work: no chat or task item besides it.
  expect(screen.queryByRole('button', { name: 'Do with an agent' })).toBeNull();
  await page.click('More ways to do it');
  expect((await screen.findAllByRole('menuitem')).map((item) => item.textContent)).toEqual([
    'Do on a schedule',
  ]);
  await page.click(await page.menuItem('Do on a schedule'));
  await waitFor(() =>
    expect(page.query('.cron-context').textContent).toContain('Context for each run'),
  );

  const schedule = [...document.querySelectorAll('label.switch')].find((label) =>
    label.textContent?.includes('Run on this schedule'),
  );

  expect(schedule?.querySelector('input')?.checked).toBe(false);
  expect(page.requests).toEqual([]);
});

it('a todo started as a workflow on another instance names it and opens Todos there', async () => {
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

  const chip = await screen.findByRole('button', { name: 'Open Todos on GLaDOS' });

  expect(chip.textContent).toBe('Task on GLaDOS');
  // Its Start here is refused, with the reason beside it, so a press never asks the server.
  expect(
    (await screen.findByRole('button', { name: 'Start task' })).getAttribute('aria-disabled'),
  ).toBe('true');
  expect(
    screen.getByText("This todo's staged work is on another linked instance. Start it there."),
  ).toBeTruthy();
  await page.click(chip);
  await waitFor(() =>
    expect(page.requests).toEqual([
      { path: '/api/link/sign-in', body: { url: glados, next: '/todos' } },
    ]),
  );
});

it('a remote instance that does not answer says so in the warning tone, and an unlisted one goes by its host', async () => {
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
    name: 'Open Todos on pi-portal.example.com',
  });

  expect(chip.textContent).toBe('Task on pi-portal.example.com');
  await page.click(chip);

  const status = await waitFor(() => page.query('.todo-row .instance-unanswered'));

  expect(status.getAttribute('role')).toBe('status');
  expect(status.textContent).toBe("pi-portal.example.com isn't answering.");
});

const item = (letter: string, extra: Partial<Todo> = {}): Todo => ({
  ...todo,
  id: `todo-${letter.repeat(8)}-1234-4234-8234-123456789abc`,
  title: `Todo ${letter}`,
  notes: '',
  ...extra,
});

const rowTitles = (group: string) =>
  [...screen.getByRole('grid', { name: group }).querySelectorAll('.todo-row-title')].map(
    (title) => title.textContent,
  );

it('groups open todos by when they are due, with overdue ones in Today', async () => {
  const page = await open('', {
    todos: [
      item('d'),
      item('b', { dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }),
      item('a', { dueAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), timeZone: 'UTC' }),
      item('c'),
    ].toSorted((first, second) => first.title.localeCompare(second.title)),
  });

  expect(rowTitles('Today')).toEqual(['Todo a']);
  expect(
    screen.getByRole('grid', { name: 'Today' }).querySelector<HTMLElement>('.todo-row')?.dataset
      .overdue,
  ).toBe('true');
  expect(rowTitles('Tue, Jul 14, 2099')).toEqual(['Todo b']);
  expect(rowTitles('Someday')).toEqual(['Todo c', 'Todo d']);
  expect(
    [...document.querySelectorAll('.todo-group h2 .todo-group-name')].map(
      (heading) => heading.textContent,
    ),
  ).toEqual(['Today', 'Upcoming', 'Someday']);
  expect(page.requests).toEqual([]);
});

it('a keyboard drag reorders rows within their group', async () => {
  const page = await open('', { todos: [item('a'), item('b'), item('c')] });
  const focused = () => document.activeElement;

  // Down the rows to the last one, then left to its drag handle, as a keyboard user would.
  act(() => page.query('.todo-row').focus());
  await page.user.keyboard('{ArrowDown}{ArrowDown}');
  await waitFor(() => expect(focused()?.textContent).toContain('Todo c'));
  await page.user.keyboard('{ArrowLeft}');
  await waitFor(() => expect(focused()?.getAttribute('aria-label')).toBe('Drag Todo c'));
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
  await waitFor(() => expect(rowTitles('Someday')).toEqual(['Todo c', 'Todo a', 'Todo b']));
});

it('a keyboard drag dropped where the row already is sends nothing and says nothing', async () => {
  const page = await open('', { todos: [item('a'), item('b'), item('c')] });
  const focused = () => document.activeElement;

  act(() => page.query('.todo-row').focus());
  await page.user.keyboard('{ArrowDown}');
  await waitFor(() => expect(focused()?.textContent).toContain('Todo b'));
  await page.user.keyboard('{ArrowLeft}');
  await waitFor(() => expect(focused()?.getAttribute('aria-label')).toBe('Drag Todo b'));
  await page.user.keyboard('{Enter}');
  await waitFor(() => expect(focused()?.closest('.todo-drop-indicator')).not.toBeNull());

  // A keyboard drag starts on the gap the row already fills.
  expect(focused()?.getAttribute('aria-label')).toBe('Insert between Todo b and Todo c');
  await page.user.keyboard('{Enter}');
  await waitFor(() => expect(focused()?.closest('.todo-drop-indicator')).toBeNull());
  expect(page.requests).toEqual([]);
  expect(JSON.stringify(Object.values(toastViews.getState()))).not.toContain("Couldn't move");
  expect(rowTitles('Someday')).toEqual(['Todo a', 'Todo b', 'Todo c']);
});

it('Focus fills the window from the details header and back, Esc closes from it, and it opens at the default size', async () => {
  const page = await open();
  const dialog = () => document.querySelector('.form-modal.todo-modal');

  await page.click(page.query('.todo-row'));
  await page.click(await screen.findByRole('button', { name: 'Focus todo' }));
  expect(dialog()?.classList.contains('todo-modal-focus')).toBe(true);

  const exit = screen.getByRole('button', { name: 'Exit focus todo' });

  expect(exit.getAttribute('aria-pressed')).toBe('true');
  await page.click(exit);
  expect(dialog()?.classList.contains('todo-modal-focus')).toBe(false);
  expect(screen.getByRole('button', { name: 'Focus todo' }).getAttribute('aria-pressed')).toBe(
    'false',
  );

  await page.click('Focus todo');
  // The first Esc closes the button's tooltip, as on any icon button.
  await page.user.keyboard('{Escape}');
  await page.user.keyboard('{Escape}');
  await waitFor(() => expect(dialog()).toBeNull());
  expect(page.requests).toEqual([]);

  await page.click(page.query('.todo-row'));
  await screen.findByRole('button', { name: 'Focus todo' });
  expect(dialog()?.classList.contains('todo-modal-focus')).toBe(false);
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

  // The running chat's todo waits; the finished one's offers, and neither completes itself.
  const offers = document.querySelectorAll('.todo-chip[data-tone="accent"]');

  expect(offers).toHaveLength(1);
  expect(offers[0]?.closest('.todo-row')?.textContent).toContain('Todo b');
  expect(
    [...document.querySelectorAll('.todo-row')].find((row) => row.textContent?.includes('Todo b'))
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

  // The todos stay as they were, so only the chat's own change can redraw the row.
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

it('a schedule made from a repeating todo shows on its next occurrence, its first one gone', async () => {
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
      (view) => view.title === "Couldn't show more completed todos",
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

it('opens a todo done long ago by its address, and reopening it brings it back to the list', async () => {
  const [old] = olderDone(1);

  if (!old) throw new Error('No older todo.');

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

it('the save key in the notes saves the todo as Save does, and Save Page stays shut', async () => {
  const mine = item('s', { title: 'Plan it', notes: 'Some notes' });
  const page = await open(`?todo=${mine.id}`, { todos: [mine] });
  const field = await waitFor(() => titleField(page, 'Plan it'));

  await page.user.clear(field);
  await page.user.type(field, 'Plan it all');

  const notes = await screen.findByRole('tab', { name: 'Preview' });
  const key = isMac() ? { metaKey: true } : { ctrlKey: true };

  // A key the editor didn't take would reach the browser, which opens Save Page.
  expect(fireEvent.keyDown(notes, { key: 's', code: 'KeyS', ...key })).toBe(false);
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  expect(page.requests.map(({ body }) => body)).toMatchObject([{ title: 'Plan it all' }]);
});

const completedTitles = () =>
  [...document.querySelectorAll('#todos-completed .todo-row')].map((row) => row.textContent ?? '');

it('edits and deletes a todo that only a later completed page holds, listing it once', async () => {
  const older = olderDone(60);
  const later = older[55];

  if (!later) throw new Error('No todo on the second page.');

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

  if (!row) throw new Error('The later todo is missing.');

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
  await page.click(await screen.findByRole('button', { name: 'Delete todo' }));
  await page.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete todo' }),
  );
  await waitFor(() => expect(completedRows()).toBe(59));
  expect(page.query('[aria-controls="todos-completed"]').textContent).toBe('Completed59');
});

it('opens a todo done long ago by its address again after editing it, at its new revision', async () => {
  const [old] = olderDone(1);

  if (!old) throw new Error('No older todo.');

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

// The refusal comes from the shared Start rules, whose spelling the repository-wide rename brings.
const GONE_PROJECT =
  /^This (todo|to-do)'s project isn't a project here\. Choose another project\.$/;

const ticketTodo = item('t', { title: 'Fix the login loop', ticket: 'TEST-5394' });
const projectTodo = item('p', { title: 'Split the bundle', project: '/repos/visor' });
const chatTodo = item('c', { title: 'Find a backup schedule' });
const projects = [{ path: '/repos/visor', name: 'visor' }];

it('Start names what it starts, and one press sends one Start and opens the chat', async () => {
  const page = await open('', {
    todos: [ticketTodo, projectTodo, chatTodo],
    dashboard: { projects },
  });

  expect(await screen.findByRole('button', { name: 'Start TEST-5394' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Start in visor' })).toBeTruthy();
  await page.click(screen.getByRole('button', { name: 'Start chat' }));
  await waitFor(() =>
    expect(page.location()).toBe('/chat/chat-77777777-1234-4234-8234-123456789abc'),
  );
  expect(page.requests).toEqual([
    { path: `/api/todos/${chatTodo.id}/start`, body: { revision: 0, action: 'run' } },
  ]);
});

it('a started todo shows where its work stands and leads to it', async () => {
  const key = 'task-88888888-1234-4234-8234-123456789abc';

  const page = await open('', {
    todos: [item('w', { started: [{ key, at: '2099-07-14T10:00:00.000Z' }] })],
    dashboard: {
      tickets: [
        {
          ...generalTicket,
          key,
          status: 'running',
          stage: 'research',
          stages: [{ id: 'research', name: 'Research' }],
        },
      ],
    },
    work: { [item('w').id]: { state: 'in-progress', key } },
  });

  const working = await screen.findByRole('button', { name: /^Working, Research/ });

  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
  await page.click(working);
  await waitFor(() => expect(page.location()).toContain(key));
  expect(page.requests).toEqual([]);
});

it('Start is disabled with its reason shown, and a refused press shows the reason', async () => {
  const page = await open('', {
    todos: [item('x', { project: '/repos/gone' }), chatTodo],
    dashboard: { projects },
    refuse: 'Jira says no.',
  });

  const gone = await screen.findByRole('button', { name: 'Start in gone' });

  expect(gone.hasAttribute('disabled') || gone.getAttribute('aria-disabled') === 'true').toBe(true);
  expect(screen.getByText(GONE_PROJECT)).toBeTruthy();
  await page.click(screen.getByRole('button', { name: 'Start chat' }));
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: "Couldn't start the todo",
        detail: expect.stringContaining('Jira says no.'),
      }),
    ),
  );
  expect(page.location()).toStartWith('/todos');
});

it('choices beside Start save on the todo and start nothing', async () => {
  const page = await open(`?todo=${projectTodo.id}`, {
    todos: [projectTodo],
    dashboard: { projects },
  });

  const trigger = await screen.findByRole('button', { name: /Workflow/ });
  const select = page.aria.createTester('Select', { root: trigger });

  await select.open();

  const chat = select.getOptions().find((option) => option.textContent === 'Chat');

  if (!chat) throw new Error('Chat is missing.');

  await page.click(chat);
  // The details' Start says so at once; the row's waits for the save.
  expect(await screen.findAllByRole('button', { name: 'Start chat' })).toHaveLength(1);
  expect(page.requests).toEqual([]);
  await page.click('Save');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]?.path).toEndWith('/edit');
  expect(page.requests[0]?.body).toMatchObject({ start: { chat: true } });
});

it('a Jira key typed into capture links its ticket', async () => {
  const page = await open('', {
    settings: { jiraEnabled: true, jiraBoard: { ...DEFAULT_JIRA_BOARD, projectKeys: ['TEST'] } },
  });

  await page.user.type(capture(), 'Fix TEST-5394 login, not UTF-8');

  const links = await screen.findByRole('group', { name: 'Links for the new todo' });

  await waitFor(() => expect(within(links).getByText('TEST-5394')).toBeTruthy());
  await page.click('Add todo');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]?.body).toEqual({
    title: 'Fix TEST-5394 login, not UTF-8',
    notes: '',
    ticket: 'TEST-5394',
  });
});

it("says text an agent wrote goes as written while an edit keeps its words, and not once it's the owner's", async () => {
  const agents = item('a', { title: 'Plan it', notes: 'Use @workflow:research-only' });
  const page = await open(`?todo=${agents.id}`, { todos: [agents] });
  const literal = () => screen.queryByText('Sent as written');

  expect(await screen.findByText('Sent as written')).toBeTruthy();

  // Spacing alone keeps the agent's words, so the server still sends them as written.
  const field = await waitFor(() => titleField(page, 'Plan it'));

  await page.user.clear(field);
  await page.user.type(field, 'Plan  it');
  expect(literal()).toBeTruthy();
  await page.click('Save');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  await act(() => page.router.navigate({ to: '/todos', search: { todo: agents.id } }));
  expect(await screen.findByText('Sent as written')).toBeTruthy();

  // New words are the owner's: the line goes at once, and stays gone once the server says so.
  const again = await waitFor(() => titleField(page, 'Plan  it'));

  await page.user.clear(again);
  await page.user.type(again, 'Plan it all');
  expect(literal()).toBeNull();
  await page.click('Save');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  await act(() => page.router.navigate({ to: '/todos', search: { todo: agents.id } }));
  await screen.findAllByRole('button', { name: 'Start chat' });
  expect(literal()).toBeNull();
  expect(page.requests.map(({ body }) => body)).toMatchObject([
    { title: 'Plan  it', revision: 0 },
    { title: 'Plan it all', revision: 1 },
  ]);
});

it('says nothing of the kind for text the owner wrote', async () => {
  const mine = item('m', {
    title: 'Plan it',
    notes: 'Use @workflow:research-only',
    ownerWrote: true,
  });

  await open(`?todo=${mine.id}`, { todos: [mine] });
  await screen.findAllByRole('button', { name: 'Start chat' });
  expect(screen.queryByText('Sent as written')).toBeNull();
});

it('once its work has finished, Start says what a press does now, as the server tells it', async () => {
  const at = '2099-07-14T10:00:00.000Z';
  const task = 'task-77777777-1234-4234-8234-123456789abc';

  await open('', {
    todos: [
      item('f', { started: [{ key: 'chat-done', at }] }),
      item('g', { ticket: 'TEST-1', started: [{ key: 'TEST-1', at }] }),
      // A run recorded that the board no longer has: a press starts afresh.
      item('h', { ticket: 'TEST-2', started: [{ key: 'TEST-2', at }] }),
      // A chat that finished before the ticket was linked: a press starts the ticket.
      item('i', { ticket: 'TEST-3', started: [{ key: 'chat-old', at }] }),
      // A local task made before runs as it says, whatever project the todo links.
      item('j', { project: '/repos/visor', workflow: task }),
    ],
    dashboard: { projects },
    work: {
      [item('f').id]: { state: 'finished', key: 'chat-done' },
      [item('g').id]: { state: 'finished', key: 'TEST-1' },
      [item('i').id]: { state: 'finished', key: 'chat-old' },
    },
  });
  expect(await screen.findByRole('button', { name: 'Start another chat' })).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Open the finished run' })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Start TEST-2' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Start TEST-3' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Start task' })).toBeTruthy();
});

it("a press shows its work going at once, from Start's answer, before the list is read again", async () => {
  const held = Promise.withResolvers<void>();
  let reads = 0;

  const page = await open('', {
    todos: [chatTodo],
    progressHeld: () => (reads++ ? held.promise : undefined),
  });

  await page.click(await screen.findByRole('button', { name: 'Start chat' }));
  await waitFor(() => expect(page.location()).toStartWith('/chat/'));
  expect(page.queryClient.getQueryData(PROGRESS_KEY)).toEqual({
    items: {
      [chatTodo.id]: { state: 'in-progress', key: 'chat-77777777-1234-4234-8234-123456789abc' },
    },
  });
  held.resolve();
});

const startPaths = (page: Awaited<ReturnType<typeof open>>) =>
  page.requests.map(({ path }) => path.replace(/^\/api\/todos\/[^/]+/, ''));

it('a double press, and a press while Start is going, send one Start from a row', async () => {
  const held = Promise.withResolvers<void>();
  const page = await open('', { todos: [chatTodo], startHeld: held.promise });
  const start = await screen.findByRole('button', { name: 'Start chat' });

  // Two presses before the page draws again: only the first one counts.
  act(() => {
    fireEvent.click(start);
    fireEvent.click(start);
  });
  await waitFor(() => expect(start.getAttribute('aria-disabled')).toBe('true'));
  await page.click(start);
  held.resolve();
  await waitFor(() => expect(page.location()).toStartWith('/chat/'));
  expect(startPaths(page)).toEqual(['/start']);
});

it("the details' Start saves unsaved edits once, then starts once from the saved revision", async () => {
  const held = Promise.withResolvers<void>();
  const page = await open(`?todo=${chatTodo.id}`, { todos: [chatTodo], startHeld: held.promise });
  const field = await waitFor(() => titleField(page, chatTodo.title));

  await page.user.type(field, ' tonight');

  const start = within(page.query('.form-modal')).getByRole('button', { name: 'Start chat' });

  act(() => {
    fireEvent.click(start);
    fireEvent.click(start);
  });
  await waitFor(() => expect(startPaths(page)).toEqual(['/edit', '/start']));
  await page.click(start);
  held.resolve();
  await waitFor(() => expect(page.location()).toStartWith('/chat/'));
  expect(page.requests.map(({ path, body }) => [path.split('/').at(-1), body])).toEqual([
    ['edit', expect.objectContaining({ title: `${chatTodo.title} tonight`, revision: 0 })],
    ['start', { revision: 1, action: 'run' }],
  ]);
});

it("the details' Start sends the revision its label was read at, so a todo changed meanwhile is refused", async () => {
  const page = await open(`?todo=${chatTodo.id}`, { todos: [chatTodo], dashboard: { projects } });
  const bar = await waitFor(() => page.query('.form-modal'));

  // A sync links a project while the details are open; the draft still shows the chat.
  page.changeBehind({ ...chatTodo, project: '/repos/visor', revision: 1 });
  await act(() => page.queryClient.setQueryData(DASHBOARD_KEY, page.current()));
  await page.click(within(bar).getByRole('button', { name: 'Start chat' }));
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({ title: "Couldn't start the todo", detail: 'Stale' }),
    ),
  );
  expect(page.requests).toEqual([
    { path: `/api/todos/${chatTodo.id}/start`, body: { revision: 0, action: 'run' } },
  ]);
  expect(page.location()).toStartWith('/todos');
});

it('shows no Start until where the work stands is answered, and the details show the work in its place', async () => {
  const held = Promise.withResolvers<void>();
  const key = 'chat-12121212-1234-4234-8234-123456789abc';

  const page = await open(`?todo=${chatTodo.id}`, {
    todos: [chatTodo, item('u')],
    work: {
      [chatTodo.id]: { state: 'in-progress', key },
      [item('u').id]: { state: 'not-started' },
    },
    progressHeld: () => held.promise,
  });

  await waitFor(() => page.query('.todo-start-go .todo-start-waiting'));
  expect(screen.queryAllByRole('button', { name: /^Start/ })).toEqual([]);
  expect(document.querySelectorAll('.todo-row .todo-start-waiting')).toHaveLength(2);
  held.resolve();

  const bar = page.query('.form-modal');

  expect(await within(bar).findByRole('button', { name: /^Working: open/ })).toBeTruthy();
  expect(within(bar).queryByRole('button', { name: /^Start/ })).toBeNull();
  expect(screen.getByRole('button', { name: 'Start chat' })).toBeTruthy();
  await page.click(within(bar).getByRole('button', { name: /^Working: open/ }));
  await waitFor(() => expect(page.location()).toBe(`/chat/${key}`));
  expect(page.requests).toEqual([]);
});

it('a todo just captured offers Start at once, and where its work stands is read again', async () => {
  const reads: { count: number; hold?: Promise<void> } = { count: 0 };

  const page = await open('', {
    progressHeld: () => {
      reads.count += 1;

      return reads.hold;
    },
  });

  await waitFor(() => expect(reads.count).toBe(1));

  const later = Promise.withResolvers<void>();

  reads.hold = later.promise;
  await page.user.type(capture(), 'Water the plants');
  await page.click('Add todo');
  // The todo already there has its Start, and the new one has its own before the answer.
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: 'Start chat' })).toHaveLength(2),
  );
  await waitFor(() => expect(reads.count).toBe(2));
  later.resolve();
});

it('a refused Start stays in the tab order, described by its reason, and a press sends nothing', async () => {
  const page = await open('', {
    todos: [item('x', { project: '/repos/gone' })],
    dashboard: { projects },
  });

  const gone = await screen.findByRole('button', { name: 'Start in gone' });

  expect(gone.hasAttribute('disabled')).toBe(false);
  expect(gone.getAttribute('aria-disabled')).toBe('true');
  expect(document.getElementById(gone.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(
    GONE_PROJECT,
  );
  expect(gone.getAttribute('tabindex')).toBe('0');
  await page.click(gone);
  act(() => gone.focus());
  await page.user.keyboard('{Enter}');
  expect(page.requests).toEqual([]);
});

// The filters each page remembers, and the hold after a Start, outlast a render, so each test
// starts without them.
afterEach(() => {
  filters.setState({ lists: {} });
  // No press may still hold the Starts once a test is done; the moment after one is let go.
  expect(startHolder()).toBeUndefined();
  releaseStarts();
});

const SITE = '/repos/site';

// A todo on visor, one on site, a ticket whose Jira project starts in visor, and general ones.
const backlog = {
  todos: [
    item('a', { title: 'Split the bundle', project: '/repos/visor' }),
    item('b', { title: 'Write the launch post', project: SITE }),
    item('c', { title: 'Fix the login loop', ticket: 'TEST-5394' }),
    item('d', { title: 'Water the plants', notes: 'The fern too' }),
    item('e', { title: 'Find a backup schedule' }),
  ],
  dashboard: { projects: [...projects, { path: SITE, name: 'site' }] },
  settings: { jiraProjects: { TEST: ['/repos/visor'] } },
  work: {
    [item('a').id]: { state: 'in-progress', key: 'chat-1' },
    [item('c').id]: { state: 'needs-you', key: 'TEST-5394' },
    [item('e').id]: { state: 'finished', key: 'chat-2' },
  },
} satisfies TodosSeed;

const titles = () =>
  [...document.querySelectorAll('.todos-list .todo-row-title')].map((title) => title.textContent);

const headings = () =>
  [...document.querySelectorAll('.todos-list .todo-group h2 .todo-group-name')].map(
    (heading) => heading.textContent,
  );

// The menu's options: the states, the projects and General, picked with the menu left open.
const pick = async (name: string) => {
  const found = (await screen.findAllByRole('menuitemcheckbox')).find(
    (option) => option.querySelector('[slot=label]')?.textContent === name,
  );

  if (!found) throw new Error(`No filter reads ${name}.`);

  return found;
};

const optionCount = async (name: string) =>
  (await pick(name)).querySelector('.filter-chip-count')?.textContent;

const filterButton = () => screen.getByRole('button', { name: /^Filter todos/ });

// The search opens from its button, as the sidebar's does.
const openSearch = async (page: Awaited<ReturnType<typeof open>>) => {
  await page.click(screen.getByRole('button', { name: 'Search todos' }));

  return screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search todos' });
};

const searchOf = (page: Awaited<ReturnType<typeof open>>) => page.router.state.location.search;

it('the filter menu counts each state, narrows to one, and says how many open todos it hides', async () => {
  const page = await open('', backlog);

  await waitFor(() => expect(titles()).toHaveLength(5));
  await page.click(filterButton());
  await waitFor(async () => expect(await optionCount('Finished')).toBe('1'));
  expect(await optionCount('Not started')).toBe('2');
  await page.click(await pick('In progress'));
  await page.click(await pick('Needs you'));
  await waitFor(() => expect(titles()).toEqual(['Fix the login loop']));
  expect((await pick('Needs you')).getAttribute('aria-checked')).toBe('true');
  expect((await pick('In progress')).getAttribute('aria-checked')).toBe('false');
  expect(searchOf(page)).toMatchObject({ state: 'needs-you' });
  await page.user.keyboard('{Escape}');
  // The button says a filter is on without opening the menu.
  expect(filterButton().getAttribute('aria-label')).toBe('Filter todos: Needs you');
  expect(filterButton().textContent).toBe('1');
  expect(page.query('.todos-hidden').textContent).toBe('4 open todos hidden by filters.Clear');
  await page.click(within(page.query('.todos-hidden')).getByRole('button', { name: 'Clear' }));
  await waitFor(() => expect(titles()).toHaveLength(5));
  expect(document.querySelector('.todos-hidden')).toBeNull();
  expect(page.requests).toEqual([]);
});

it('offers Finished only once an open todo has finished work', async () => {
  const page = await open('', { ...backlog, work: {} });

  await waitFor(() => expect(titles()).toHaveLength(5));
  await page.click(filterButton());
  await waitFor(async () => expect(await optionCount('Not started')).toBe('5'));
  await expect(pick('Finished')).rejects.toThrow();
});

it("groups by project by name, a ticket under its ticket's project, No project last", async () => {
  const page = await open('', backlog);

  await page.click(screen.getByRole('radio', { name: 'Project' }));
  await waitFor(() => expect(headings()).toEqual(['site', 'visor', 'No project']));
  expect(rowTitles('visor')).toEqual(['Split the bundle', 'Fix the login loop']);
  expect(rowTitles('No project')).toEqual(['Water the plants', 'Find a backup schedule']);
  expect(searchOf(page)).toMatchObject({ group: 'project' });
  // Rows still drag, each placing its todo in the one order every view reads.
  expect(screen.getByRole('button', { name: 'Drag Fix the login loop' })).toBeTruthy();
});

it("with where the work stands unread, a todo's project and its ticket's still list, group and filter", async () => {
  const page = await open('', { ...backlog, progressFails: () => true });

  await screen.findByText("Couldn't read where your todos' work stands.", { exact: false });
  await page.click(filterButton());
  expect(await optionCount('visor')).toBe('2');
  expect(await optionCount('site')).toBe('1');
  await page.click(await pick('visor'));
  await waitFor(() => expect(titles()).toEqual(['Split the bundle', 'Fix the login loop']));
  await page.user.keyboard('{Escape}');
  await page.click(screen.getByRole('radio', { name: 'Project' }));
  await waitFor(() => expect(headings()).toEqual(['visor']));
  expect(rowTitles('visor')).toEqual(['Split the bundle', 'Fix the login loop']);
});

it('General and project picks are alternatives, each letting the other go', async () => {
  const page = await open('', backlog);

  await page.click(filterButton());
  await page.click(await pick('visor'));
  await page.click(await pick('site'));
  await waitFor(() =>
    expect(titles()).toEqual(['Split the bundle', 'Write the launch post', 'Fix the login loop']),
  );
  expect(searchOf(page)).toMatchObject({ projects: [SITE, '/repos/visor'] });
  await page.click(await pick('General'));
  await waitFor(() => expect(titles()).toEqual(['Water the plants', 'Find a backup schedule']));
  expect(searchOf(page).projects).toBeUndefined();
  expect(searchOf(page)).toMatchObject({ show: 'general' });
  expect((await pick('visor')).getAttribute('aria-checked')).toBe('false');
  expect((await pick('General')).getAttribute('aria-checked')).toBe('true');
});

it('search matches the title, notes and a ticket key as it is typed, with no request', async () => {
  const page = await open('', backlog);
  const search = await openSearch(page);

  await page.user.type(search, 'FERN');
  await waitFor(() => expect(titles()).toEqual(['Water the plants']));
  await page.user.clear(search);
  await page.user.type(search, 'test-5394');
  await waitFor(() => expect(titles()).toEqual(['Fix the login loop']));
  await waitFor(() => expect(searchOf(page)).toMatchObject({ q: 'test-5394' }));
  expect(page.requests).toEqual([]);
});

it('says when filters leave nothing, and Clear resets the filters but not the grouping', async () => {
  const page = await open('?group=project&state=finished&projects=%22%2Frepos%2Fsite%22', backlog);

  await waitFor(() => page.query('.todos-filtered-empty'));
  expect(page.query('.todos-filtered-empty').textContent).toBe(
    'No open todos match these filters.Clear',
  );
  expect(titles()).toEqual([]);
  await page.click(
    within(page.query('.todos-filtered-empty')).getByRole('button', { name: 'Clear' }),
  );
  await waitFor(() => expect(headings()).toEqual(['site', 'visor', 'No project']));
  expect(searchOf(page)).toEqual({ group: 'project' });
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Search todos' }));
});

it('a linked view opens as the address says, and the last one comes back without the open todo', async () => {
  const page = await open(
    `?group=project&state=needs-you&projects=%22%2Frepos%2Fvisor%22&q=loop&todo=${item('c').id}`,
    backlog,
  );

  await waitFor(() => expect(titles()).toEqual(['Fix the login loop']));
  expect(headings()).toEqual(['visor']);
  expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search todos' }).value).toBe(
    'loop',
  );
  await act(() => page.router.navigate({ to: '/development' }));
  await act(() => page.router.navigate({ to: '/todos' }));
  await waitFor(() => expect(titles()).toEqual(['Fix the login loop']));
  expect(searchOf(page)).toEqual({
    group: 'project',
    state: 'needs-you',
    projects: '/repos/visor',
    q: 'loop',
  });
});

it('Completed follows the search and project picks, without a count it cannot know', async () => {
  const page = await open('', {
    ...backlog,
    todos: [
      ...backlog.todos,
      item('1', { title: 'Water the lawn', completedAt: '2099-07-13T10:00:00.000Z' }),
      item('2', { title: 'Renew the passport', completedAt: '2099-07-13T11:00:00.000Z' }),
    ],
  });

  const toggle = () => page.query('[aria-controls="todos-completed"]');

  await page.user.type(await openSearch(page), 'water');
  await waitFor(() => expect(toggle().textContent).toBe('Completed'));
  await page.click(toggle());
  await waitFor(() => expect(rowTitles('Completed')).toEqual(['Water the lawn']));
  // The state filter leaves them, since only open todos have a state.
  await page.click(filterButton());
  await page.click(await pick('Not started'));
  await waitFor(() => expect(titles()).toEqual(['Water the plants', 'Water the lawn']));
});

it('under a state filter a Start holds every other Start, and rows stay put as states change', async () => {
  const held = Promise.withResolvers<void>();

  const page = await open('?state=not-started', {
    ...backlog,
    work: { ...backlog.work, [item('b').id]: { state: 'not-started' } },
    startHeld: held.promise,
  });

  await waitFor(() => expect(titles()).toEqual(['Write the launch post', 'Water the plants']));

  const other = screen.getByRole('button', { name: 'Start chat' });

  await page.click(screen.getByRole('button', { name: 'Start in site' }));
  // While the press is going the other Starts wait, drawn as their placeholder, and take no press.
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Start chat' })).toBeNull());
  await page.click(other.isConnected ? other : page.query('.todo-start-waiting'));
  expect(startPaths(page)).toEqual(['/start']);

  // Where the work stands changes under the filter, as a Start or the next answer says.
  act(() =>
    page.queryClient.setQueryData(PROGRESS_KEY, {
      items: { [item('b').id]: { state: 'in-progress', key: 'chat-1' } },
    }),
  );
  expect(titles()).toEqual(['Write the launch post', 'Water the plants']);
  held.resolve();
  await waitFor(() => expect(page.location()).toStartWith('/chat/'));
  expect(startPaths(page)).toEqual(['/start']);
});

it('under Finished, a Start on one row holds the next one too', async () => {
  const held = Promise.withResolvers<void>();

  const page = await open('?state=finished', {
    ...backlog,
    work: {
      [item('d').id]: { state: 'finished', key: 'chat-3' },
      [item('e').id]: { state: 'finished', key: 'chat-2' },
    },
    startHeld: held.promise,
  });

  await waitFor(() => expect(titles()).toEqual(['Water the plants', 'Find a backup schedule']));

  const [first, second] = screen.getAllByRole('button', { name: 'Start another chat' });

  if (!first || !second) throw new Error('Both rows should offer Start.');

  await page.click(first);
  await page.click(second);
  expect(startPaths(page)).toEqual(['/start']);
  held.resolve();
});

it('a progress answer that moves a row out of the state filter leaves it until the filter changes', async () => {
  const work: Record<string, TodoProgress> = { ...backlog.work };
  const page = await open('?state=in-progress', { ...backlog, work });

  await waitFor(() => expect(titles()).toEqual(['Split the bundle']));
  work[item('a').id] = { state: 'needs-you', key: 'chat-1' };
  work[item('d').id] = { state: 'in-progress', key: 'chat-5' };
  await act(() => page.queryClient.refetchQueries({ queryKey: PROGRESS_KEY }));
  await page.click(filterButton());
  await waitFor(async () => expect(await optionCount('Needs you')).toBe('2'));
  expect(titles()).toEqual(['Split the bundle']);
  await page.click(await pick('In progress'));
  await page.click(await pick('In progress'));
  await waitFor(() => expect(titles()).toEqual(['Water the plants']));
});

it('with every todo done and no filters, Today still says nothing is due above Completed', async () => {
  await open('', { todos: [item('1', { completedAt: '2099-07-13T10:00:00.000Z' })] });

  expect(headings()).toEqual(['Today']);
  expect(screen.getByText('Nothing due today.')).toBeTruthy();
  expect(document.querySelector('[aria-controls="todos-completed"]')).not.toBeNull();
});

it('a state filter with no open todos says so with Clear', async () => {
  await open('?state=needs-you', {
    todos: [item('1', { completedAt: '2099-07-13T10:00:00.000Z' })],
  });

  expect(document.querySelector('.todos-filtered-empty')?.textContent).toBe(
    'No open todos match these filters.Clear',
  );
});

it('says when where the work stands could not be read, offers Try again, and shows no Start', async () => {
  let fails = true;
  const page = await open('?state=not-started', { ...backlog, progressFails: () => fails });

  expect(screen.getByRole('alert').textContent).toBe(
    "Couldn't read where your todos' work stands.Try again",
  );
  expect(document.querySelector('.todos-filtered-empty:not(.todos-states-failed)')).toBeNull();
  expect(screen.queryAllByRole('button', { name: /^Start/ })).toEqual([]);
  fails = false;
  await page.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(titles()).toEqual(['Write the launch post', 'Water the plants']));
  expect(screen.queryByRole('alert')).toBeNull();
});

it('waits for settings before grouping by project, so a ticket never jumps sections', async () => {
  const settings = Promise.withResolvers<void>();

  await open('?group=project', { ...backlog, settingsHeld: settings.promise }, '.todo-filters');

  expect(titles()).toEqual([]);
  settings.resolve();
  await waitFor(() => expect(headings()).toEqual(['site', 'visor', 'No project']));
  expect(rowTitles('visor')).toEqual(['Split the bundle', 'Fix the login loop']);
});

it('the search follows the address when it changes from elsewhere', async () => {
  const page = await open('?q=fern', backlog);
  const search = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search todos' });

  await waitFor(() => expect(titles()).toEqual(['Water the plants']));
  await act(() => page.router.navigate({ to: '/todos', search: { q: 'login' } }));
  await waitFor(() => expect(search().value).toBe('login'));
  expect(titles()).toEqual(['Fix the login loop']);
});

// Drags a row by keyboard to the drop spot whose label starts with `spot`.
const dragTo = async (page: Awaited<ReturnType<typeof open>>, title: string, spot: string) => {
  const focused = () => document.activeElement;

  const row = [...document.querySelectorAll<HTMLElement>('.todo-row')].find((element) =>
    element.textContent?.includes(title),
  );

  if (!row) throw new Error(`No row reads ${title}.`);

  act(() => row.focus());
  await page.user.keyboard('{ArrowLeft}');
  await waitFor(() => expect(focused()?.getAttribute('aria-label')).toBe(`Drag ${title}`));
  await page.user.keyboard('{Enter}');
  await waitFor(() => expect(focused()?.closest('.todo-drop-indicator')).not.toBeNull());

  for (let step = 0; step < 6; step += 1) {
    if (focused()?.getAttribute('aria-label')?.startsWith(spot)) break;

    await page.user.keyboard('{ArrowDown}');
  }

  await page.user.keyboard('{Enter}');
};

const order = (page: Awaited<ReturnType<typeof open>>) =>
  (page.current().todos ?? []).map((entry) => entry.title);

it('a drag in Project view lands after its neighbour, every other todo keeping its order', async () => {
  const page = await open('?group=project', backlog);

  await waitFor(() =>
    expect(rowTitles('visor')).toEqual(['Split the bundle', 'Fix the login loop']),
  );
  await dragTo(page, 'Split the bundle', 'Insert after Fix the login loop');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]?.body).toEqual({ beforeId: item('d').id });
  await waitFor(() =>
    expect(rowTitles('visor')).toEqual(['Fix the login loop', 'Split the bundle']),
  );
  expect(order(page)).toEqual([
    'Write the launch post',
    'Fix the login loop',
    'Split the bundle',
    'Water the plants',
    'Find a backup schedule',
  ]);
});

it('a drag in a filtered list keeps the hidden todos in their order', async () => {
  const page = await open('?show=general', backlog);

  await waitFor(() => expect(titles()).toEqual(['Water the plants', 'Find a backup schedule']));
  await dragTo(page, 'Find a backup schedule', 'Insert before Water the plants');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]?.body).toEqual({ beforeId: item('d').id });
  await waitFor(() => expect(titles()).toEqual(['Find a backup schedule', 'Water the plants']));
  expect(order(page)).toEqual([
    'Split the bundle',
    'Write the launch post',
    'Fix the login loop',
    'Find a backup schedule',
    'Water the plants',
  ]);
});

it("draws each project with its own icon and colour, and each group's count beside its name", async () => {
  await open('?group=project', {
    ...backlog,
    dashboard: {
      projects: [
        { path: '/repos/visor', name: 'visor', color: 'teal', icon: 'code' },
        { path: SITE, name: 'site' },
      ],
    },
  });

  await waitFor(() => expect(headings()).toEqual(['site', 'visor', 'No project']));

  const heading = (name: string) =>
    [...document.querySelectorAll('.todo-group h2')].find(
      (element) => element.querySelector('.todo-group-name')?.textContent === name,
    );

  expect(heading('visor')?.querySelector('.todo-group-count')?.textContent).toBe('2');
  expect(heading('visor')?.querySelector('.project-icon')).not.toBeNull();
  expect(heading('No project')?.querySelector('.todo-project-none')).not.toBeNull();

  const chip = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('.todo-project')].find(
      (element) => element.textContent === name,
    );

  expect(chip('visor')?.dataset.colored).toBe('true');
  expect(chip('visor')?.style.getPropertyValue('--project-color')).toBe('var(--teal)');
  // A project with no colour of its own stays a plain chip.
  expect(chip('site')?.dataset.colored).toBeUndefined();
});

it('a ticket chip taken off in capture leaves the new todo unlinked, and nothing starts', async () => {
  const page = await open('', {
    settings: { jiraEnabled: true, jiraBoard: { ...DEFAULT_JIRA_BOARD, projectKeys: ['TEST'] } },
  });

  await page.user.type(capture(), 'Look at TEST-5394 later');
  await page.click(await screen.findByRole('button', { name: 'Remove link to TEST-5394' }));
  expect(screen.queryByText('TEST-5394')).toBeNull();
  await page.click('Add todo');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  expect(page.requests[0]).toEqual({
    path: '/api/todos',
    body: { title: 'Look at TEST-5394 later', notes: '' },
  });
});

// Moves the clock on past every hold, as waiting that long would.
const later = (ms: number) => setSystemTime(new Date(Date.now() + ms));

afterEach(() => setSystemTime());

it('a refused Start holds the other Starts for a second, then one press sends one Start', async () => {
  const page = await open('', { todos: [item('a'), item('b')], refuse: 'Not now.' });
  const [first, second] = await screen.findAllByRole('button', { name: 'Start chat' });

  if (!first || !second) throw new Error('Both rows should offer Start.');

  // The other Start waits while the press goes, and is drawn again once it's let go.
  const other = () => screen.getAllByRole('button', { name: 'Start chat' })[1] ?? second;

  await page.click(first);
  await waitFor(() => expect(startPaths(page)).toEqual(['/start']));
  await waitFor(() => expect(startHolder()).toBeUndefined());
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: 'Start chat' })).toHaveLength(2),
  );
  await page.click(other());
  expect(startPaths(page)).toEqual(['/start']);
  later(1_100);
  await page.click(other());
  await waitFor(() => expect(startPaths(page)).toEqual(['/start', '/start']));
});

it('a row joining above holds every Start for a moment, whatever brought it', async () => {
  const page = await open('', { todos: [item('a')] });
  const start = await screen.findByRole('button', { name: 'Start chat' });
  const list = [item('c'), item('a')];

  // A todo synced in from elsewhere lands above the row under the pointer.
  act(() => page.queryClient.setQueryData(DASHBOARD_KEY, { ...page.current(), todos: list }));
  await waitFor(() => expect(titles()).toEqual(['Todo c', 'Todo a']));
  await waitFor(() => expect(isHeld()).toBe(true));
  await page.click(start);
  expect(page.requests).toEqual([]);
  later(SETTLE_MS + 100);
  await page.click(start);
  await waitFor(() => expect(startPaths(page)).toEqual(['/start']));
});

it('under a state filter, a todo captured or synced in joins once its state is known', async () => {
  const list = [...backlog.todos];
  const page = await open('?state=not-started', { ...backlog, todos: list });

  await waitFor(() => expect(titles()).toEqual(['Write the launch post', 'Water the plants']));

  // One synced in from another device, whose state the next answer brings.
  list.push(item('f', { title: 'Renew the domain' }));
  await act(() => page.queryClient.refetchQueries({ queryKey: DASHBOARD_KEY }));
  await act(() => page.queryClient.refetchQueries({ queryKey: PROGRESS_KEY }));
  await waitFor(() =>
    expect(titles()).toEqual(['Write the launch post', 'Water the plants', 'Renew the domain']),
  );

  await page.user.type(capture(), 'Book the dentist{Enter}');
  await waitFor(() => expect(titles()).toContain('Book the dentist'));
});

it('between a Start answering and its chat opening, rows stay put and other Starts wait', async () => {
  const planning = Promise.withResolvers<void>();
  const progress = Promise.withResolvers<void>();
  let reads = 0;
  let progressReads = 0;

  // The first planning read answers; the one the Start's settling waits for is held.
  const page = await open('?state=not-started', {
    ...backlog,
    work: { ...backlog.work, [item('b').id]: { state: 'not-started' } },
    planningHeld: () => (reads++ ? planning.promise : undefined),
    // Where the work stands is read again after the Start, and held, so the row shows Start's own
    // answer meanwhile.
    progressHeld: () => (progressReads++ ? progress.promise : undefined),
  });

  // A planning read on screen, which the write's settling waits for.
  const observer = new QueryObserver(page.queryClient, {
    ...planningOptions('chat-planning'),
    retry: false,
  });

  const stop = observer.subscribe(() => {});

  await waitFor(() => expect(reads).toBe(1));

  await page.click(screen.getByRole('button', { name: 'Start in site' }));
  await waitFor(() => expect(page.query('.todo-row-start').textContent).toBe('Working'));
  expect(titles()).toEqual(['Write the launch post', 'Water the plants']);
  expect(page.location()).not.toStartWith('/chat/');
  expect(screen.queryByRole('button', { name: 'Start chat' })).toBeNull();
  expect(startPaths(page)).toEqual(['/start']);
  progress.resolve();
  planning.resolve();
  await waitFor(() => expect(page.location()).toStartWith('/chat/'));
  stop();
});

it('the search follows Back to an older search typed here', async () => {
  const page = await open('', backlog);
  const search = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search todos' });

  await page.user.type(await openSearch(page), 'fern');
  await waitFor(() => expect(searchOf(page)).toMatchObject({ q: 'fern' }));
  await act(() => page.router.navigate({ to: '/todos', search: { q: 'login' } }));
  await waitFor(() => expect(search().value).toBe('login'));
  await act(() => page.router.navigate({ to: '/todos', search: { q: 'fern' } }));
  await waitFor(() => expect(search().value).toBe('fern'));
  expect(titles()).toEqual(['Water the plants']);
});

const glados = 'https://pi-glados.example.com';

const linkedToGlados: Extract<LinkView, { linked: true }> = {
  linked: true,
  self: 'https://here.example.com',
  master: 'https://here.example.com',
  members: [{ url: glados, name: 'GLaDOS' }],
  sync: { todos: true, calendar: false },
};

it('work going on another instance says where, and unknown there offers no Start', async () => {
  await open('', {
    todos: [item('r', { title: 'On GLaDOS', asked: [glados] }), item('u', { asked: [glados] })],
    link: linkedToGlados,
    work: {
      [item('r').id]: { state: 'needs-you', key: 'chat-1', on: glados },
      [item('u').id]: { state: 'unknown', on: glados },
    },
  });

  // The words, then the instance's mark; the chip's name still says where in full.
  const chip = await screen.findByRole('button', { name: /^Needs you on GLaDOS/ });

  expect(chip.textContent).toStartWith('Needs you');
  expect(chip.querySelector('.instance-mark')?.getAttribute('title')).toBe('GLaDOS');
  expect(screen.getByText('Unknown')).toBeTruthy();
  expect(screen.getByRole('img', { name: 'on GLaDOS' }).className).toBe('instance-mark');
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
});

it('work finished on another instance offers Start again, as work not started here does', async () => {
  const page = await open('', {
    todos: [item('d', { title: 'Done on GLaDOS', asked: [glados] })],
    link: linkedToGlados,
    work: { [item('d').id]: { state: 'finished', key: 'chat-1', on: glados } },
  });

  // Only a run here opens from this Start, so it names what it starts, not the finished run.
  expect(await screen.findByRole('button', { name: 'Start chat' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open the finished run' })).toBeNull();
  await page.click(filterButton());
  await waitFor(async () => expect(await optionCount('Finished')).toBe('1'));
});

it('says text goes as written on another instance chosen, even when the owner wrote it', async () => {
  const mine = item('g', { ownerWrote: true, start: { instance: glados } });

  await open(`?todo=${mine.id}`, { todos: [mine], link: linkedToGlados });

  // The instance by its badge and full name.
  const literal = await screen.findByRole('button', { name: 'Sent as written on GLaDOS' });

  expect(literal.querySelector('.instance-name > span:last-child')?.textContent).toBe('GLaDOS');
});

it('when the instance it started on does not answer, the details close and a toast says where it started', async () => {
  // An instance no other test has opened, which would have moved this page's address there.
  const wheatley = 'https://pi-wheatley.example.com';

  const page = await open(`?todo=${chatTodo.id}`, {
    todos: [chatTodo],
    link: { ...linkedToGlados, members: [{ url: wheatley, name: 'Wheatley' }] },
    started: { key: 'chat-1', on: wheatley },
    unanswered: true,
  });

  const bar = await waitFor(() => page.query<HTMLElement>('.form-modal'));

  await page.click(within(bar).getByRole('button', { name: 'Start chat' }));
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'warning',
        title: 'Started on Wheatley',
        detail: "Visor couldn't open it there.",
      }),
    ),
  );
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
});

it('with todo sync off, or the instance chosen unlinked, this instance can be chosen again', async () => {
  const cases: [LinkView, string][] = [
    [{ ...linkedToGlados, sync: { todos: false, calendar: false } }, 'Todo sync is off'],
    [{ ...linkedToGlados, members: [] }, "isn't linked any more"],
  ];

  for (const [link, reason] of cases) {
    const mine = item('i', { start: { instance: glados } });
    const page = await open(`?todo=${mine.id}`, { todos: [mine], link });
    const bar = await waitFor(() => page.query('.form-modal'));
    const start = await within(bar).findByRole('button', { name: 'Start chat' });

    await waitFor(() => expect(start.getAttribute('aria-disabled')).toBe('true'));
    expect(within(bar).getAllByText(new RegExp(reason)).length).toBeGreaterThan(0);

    const trigger = within(bar).getByRole('button', { name: /Instance/ });
    const select = page.aria.createTester('Select', { root: trigger });

    expect(trigger.hasAttribute('disabled')).toBe(false);
    await select.open();

    const here = select.getOptions().find((option) => option.textContent === 'This instance');

    if (!here) throw new Error('This instance is missing.');

    await page.click(here);
    await waitFor(() => expect(start.getAttribute('aria-disabled')).toBeNull());
    expect(page.requests).toEqual([]);
    page.unmount();
  }
});

it("the instance chip offers members that can take it, and one that can't is disabled with why", async () => {
  const cake = 'https://cake.example.com';
  const mine = item('p', { project: '/repos/visor' });

  const page = await open(`?todo=${mine.id}`, {
    todos: [mine],
    dashboard: { projects },
    link: { ...linkedToGlados, members: [...linkedToGlados.members, { url: cake, name: 'Cake' }] },
    repository: [
      { url: glados, name: 'GLaDOS', online: true, repository: 'has', canClone: false },
      { url: cake, name: 'Cake', online: false, repository: 'unknown', canClone: false },
    ],
  });

  const bar = await waitFor(() => page.query('.form-modal'));
  const trigger = await within(bar).findByRole('button', { name: /Instance/ });
  const select = page.aria.createTester('Select', { root: trigger });

  expect(trigger.textContent).toContain('This instance');
  await select.open();
  await waitFor(() =>
    expect(
      select.getOptions().find((option) => option.textContent?.includes('Cake'))?.textContent,
    ).toContain("Doesn't answer"),
  );

  const options = select.getOptions();
  const cakeOption = options.find((option) => option.textContent?.includes('Cake'));
  const gladosOption = options.find((option) => option.textContent?.includes('GLaDOS'));

  expect(cakeOption?.getAttribute('aria-disabled')).toBe('true');
  expect(gladosOption?.textContent).toContain('Has the repository');
  expect(gladosOption?.getAttribute('aria-disabled')).toBeNull();

  if (!gladosOption) throw new Error('GLaDOS is missing.');

  await page.click(gladosOption);
  await waitFor(() => expect(trigger.textContent).toContain('GLaDOS'));
  expect(within(bar).getByRole('button', { name: 'Sent as written on GLaDOS' })).toBeTruthy();
  expect(page.requests).toEqual([]);
});

it("Start is refused with why when the instance chosen can't take it", async () => {
  const mine = item('q', { project: '/repos/visor', start: { instance: glados } });

  await open('', {
    todos: [mine],
    dashboard: { projects },
    link: linkedToGlados,
    repository: [
      { url: glados, name: 'GLaDOS', online: true, repository: 'missing', canClone: true },
    ],
  });

  const start = await screen.findByRole('button', { name: 'Start in visor' });

  await waitFor(() => expect(start.getAttribute('aria-disabled')).toBe('true'));
  expect(screen.getByText("GLaDOS doesn't have this todo's project repository.")).toBeTruthy();
});

it("todos of this instance alone show Start at once, while the other instances' answer is awaited", async () => {
  const held = Promise.withResolvers<void>();

  await open('', {
    todos: [item('l', { title: 'Here only' }), item('m', { title: 'On GLaDOS', asked: [glados] })],
    link: linkedToGlados,
    work: { [item('m').id]: { state: 'in-progress', key: 'chat-1', on: glados } },
    linkedHeld: held.promise,
  });

  expect(await screen.findByRole('button', { name: 'Start chat' })).toBeTruthy();
  expect(document.querySelectorAll('.todo-row .todo-start-waiting')).toHaveLength(1);
  held.resolve();
  expect(await screen.findByRole('button', { name: /^Working on GLaDOS/ })).toBeTruthy();
});

it('work finished on the instance chosen says what a press there does now', async () => {
  await open('', {
    todos: [item('n', { title: 'Done on GLaDOS', start: { instance: glados }, asked: [glados] })],
    link: linkedToGlados,
    work: { [item('n').id]: { state: 'finished', key: 'chat-1', on: glados } },
  });

  expect(await screen.findByRole('button', { name: 'Start another chat' })).toBeTruthy();
});
