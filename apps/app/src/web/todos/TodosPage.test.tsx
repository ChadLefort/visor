/** @vitest-environment happy-dom */
import { afterEach, expect, it, mock } from 'bun:test';

import { notifyManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { Todo } from '@visor/shared/todos/todo-list';
import { todo } from '@visor/shared/todos/todo.fixture';
import { toastViews } from '@visor/ui/toasts/toast';
import type { ComponentProps } from 'react';
import * as z from 'zod/mini';

import { cronFixture } from '~/web/crons/sidebar-conversations.fixture';
import { openEventStream } from '~/web/data/event-stream';
import { DASHBOARD_KEY } from '~/web/data/query-keys';

import * as RowChips from './TodoRowChips';
import type { TodosSeed } from './todos-backend.fixture';
import {
  backlog,
  headings,
  item,
  openTodos,
  rowTitles,
  SITE,
  titleField,
  titles,
} from './todos-page.fixture';
import type { TodosView } from './todos-page.fixture';

const DrawnChips = RowChips.TodoRowChips;
let rowRenders = 0;

await mock.module('./TodoRowChips', () => ({
  ...RowChips,
  TodoRowChips: (props: ComponentProps<typeof RowChips.TodoRowChips>) => {
    rowRenders += 1;

    return DrawnChips(props);
  },
}));

class LiveSource extends EventTarget {
  static CLOSED = 2;
  static latest: LiveSource | undefined;
  readyState = 1;

  constructor() {
    super();
    LiveSource.latest = this;
  }

  close() {
    this.readyState = LiveSource.CLOSED;
  }
}

let rejected = 0;

const countRejection = () => (rejected += 1);

const olderDone = (count: number): Todo[] =>
  Array.from({ length: count }, (_, index) => ({
    ...todo,
    id: `todo-${crypto.randomUUID()}`,
    title: `Done long ago ${index + 1}`,
    completedAt: new Date(Date.UTC(2026, 0, 31) - index * 60_000).toISOString(),
  }));

const completedRows = () => document.querySelectorAll('.todo-completed .todo-row').length;

const renameInEditor = async (page: TodosView, from: string, to: string) => {
  const field = await waitFor(() => titleField(page, from));

  await page.user.clear(field);
  await page.user.type(field, to);
  await page.click('Save');
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
};

const completedTitles = () =>
  [...document.querySelectorAll('.todo-completed .todo-row')].map((row) => row.textContent ?? '');

const dragTo = async (page: TodosView, title: string, spot: string) => {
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

const order = (page: TodosView) => (page.current().todos ?? []).map((entry) => entry.title);

afterEach(() => {
  process.off('unhandledRejection', countRejection);
});

it('complete and reopen are revision-checked and move the row between groups', async () => {
  const page = await openTodos();

  await page.click(screen.getByLabelText(/^Complete /));
  await waitFor(() => screen.getByRole('button', { name: /^Completed/ }));

  const status = () => page.query('.todos-list [role="status"]').textContent;

  await waitFor(() => expect(status()).toBe('Todo completed.'));
  expect(screen.queryByLabelText(/^Reopen /)).toBeNull();
  expect(screen.getByRole('button', { name: /^Completed/ }).textContent).toBe('Completed1');
  await page.click(screen.getByRole('button', { name: /^Completed/ }));
  await waitFor(() =>
    within(screen.getByRole('grid', { name: 'Completed' })).getByLabelText(/^Reopen /),
  );
  await page.click(screen.getByLabelText(/^Reopen /));
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Completed/ })).toBeNull());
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

it("a row's menu completes it, and deletes it once the dialog is confirmed", async () => {
  const page = await openTodos('', { todos: [item('a'), item('b')] });

  await page.click(screen.getByRole('button', { name: 'More actions for Todo a' }));
  await page.click(await screen.findByRole('menuitem', { name: 'Complete' }));
  await waitFor(() => expect(page.requests).toHaveLength(1));
  await page.click(screen.getByRole('button', { name: 'More actions for Todo b' }));
  await page.click(await screen.findByRole('menuitem', { name: 'Delete todo' }));
  await page.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete todo' }),
  );
  await waitFor(() => expect(page.requests).toHaveLength(2));
  expect(page.requests.map(({ path }) => path)).toEqual([
    `/api/todos/${item('a').id}/complete`,
    `/api/todos/${item('b').id}/delete`,
  ]);
});

it('groups open todos by when they are due, with overdue ones in Today', async () => {
  const page = await openTodos('', {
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
  const page = await openTodos('', { todos: [item('a'), item('b'), item('c')] });
  const focused = () => document.activeElement;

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

it('a move that fails puts the row back where it was', async () => {
  const page = await openTodos('', { todos: [item('a'), item('b'), item('c')], refuse: 'Away.' });

  const { EventSource } = globalThis;

  Object.assign(globalThis, { EventSource: LiveSource });

  const close = openEventStream({
    path: '/api/events',
    event: 'dashboard',
    key: DASHBOARD_KEY,
    schema: z.unknown(),
    client: page.queryClient,
    setState: () => {},
  });

  Object.assign(globalThis, { EventSource });
  LiveSource.latest?.dispatchEvent(new Event('open'));
  await dragTo(page, 'Todo a', 'Insert after Todo c');
  await waitFor(() =>
    expect(JSON.stringify(Object.values(toastViews.getState()))).toContain("Couldn't move"),
  );
  await waitFor(() => expect(rowTitles('Someday')).toEqual(['Todo a', 'Todo b', 'Todo c']));
  close();
});

it('a move that fails goes back even when the todos cannot be read again', async () => {
  let away = false;

  const page = await openTodos('', {
    todos: [item('a'), item('b'), item('c')],
    refuse: 'Away.',
    dashboardFails: () => away,
  });

  away = true;
  await dragTo(page, 'Todo a', 'Insert after Todo c');
  await waitFor(() => expect(page.requests).toHaveLength(1));
  await waitFor(() => expect(rowTitles('Someday')).toEqual(['Todo a', 'Todo b', 'Todo c']));
});

it('a keyboard drag dropped where the row already is sends nothing and says nothing', async () => {
  const page = await openTodos('', { todos: [item('a'), item('b'), item('c')] });
  const focused = () => document.activeElement;

  act(() => page.query('.todo-row').focus());
  await page.user.keyboard('{ArrowDown}');
  await waitFor(() => expect(focused()?.textContent).toContain('Todo b'));
  await page.user.keyboard('{ArrowLeft}');
  await waitFor(() => expect(focused()?.getAttribute('aria-label')).toBe('Drag Todo b'));
  await page.user.keyboard('{Enter}');
  await waitFor(() => expect(focused()?.closest('.todo-drop-indicator')).not.toBeNull());

  expect(focused()?.getAttribute('aria-label')).toBe('Insert between Todo b and Todo c');
  await page.user.keyboard('{Enter}');
  await waitFor(() => expect(focused()?.closest('.todo-drop-indicator')).toBeNull());
  expect(page.requests).toEqual([]);
  expect(JSON.stringify(Object.values(toastViews.getState()))).not.toContain("Couldn't move");
  expect(rowTitles('Someday')).toEqual(['Todo a', 'Todo b', 'Todo c']);
});

it('rows show their chats live, offer to check off once they finish, and show the next run', async () => {
  const page = await openTodos('', {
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

  const chat = await waitFor(() => screen.getByLabelText('Open Drafting notes'));

  expect(within(chat).getByRole('img').getAttribute('aria-label')).toBe('Running');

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

  const page = await openTodos('', seed);

  await waitFor(() => screen.getByLabelText('Open Drafting'));
  expect(document.querySelector('.todo-chip[data-tone="accent"]')).toBeNull();

  seed.dashboard = { chats: [{ ...running, summary: 'Drafted', status: 'waiting' }] };
  act(() => {
    page.queryClient.setQueryData(DASHBOARD_KEY, page.current());
  });

  await waitFor(() => screen.getByLabelText('Open Drafted'));
  expect(document.querySelector('.todo-chip[data-tone="accent"]')).not.toBeNull();
});

it('leaves every row alone when a chat no todo links changes', async () => {
  const chat = { ...generalTicket, kind: 'chat' as const, status: 'running' as const };
  const linked = { ...chat, key: 'chat-run', summary: 'Drafting' };

  const seed: TodosSeed = {
    todos: [item('a', { conversationKeys: ['chat-run'] }), item('b')],
    dashboard: { chats: [linked, { ...chat, key: 'chat-other', summary: 'Elsewhere' }] },
  };

  const page = await openTodos('', seed);

  await waitFor(() => screen.getByLabelText('Open Drafting'));

  const show = (summary: string, other: string) =>
    act(async () => {
      const told = Promise.withResolvers<void>();

      seed.dashboard = {
        chats: [
          { ...linked, summary },
          { ...chat, key: 'chat-other', summary: other },
        ],
      };
      page.queryClient.setQueryData(DASHBOARD_KEY, page.current());
      notifyManager.schedule(told.resolve);
      await told.promise;
    });

  rowRenders = 0;
  await show('Drafted', 'Elsewhere');
  expect(screen.getByLabelText('Open Drafted')).not.toBeNull();
  expect(rowRenders).toBeGreaterThan(0);

  rowRenders = 0;
  await show('Drafted', 'Elsewhere still');
  expect(rowRenders).toBe(0);
});

it('a failed completion stays visible and can be retried without a rejected event promise', async () => {
  const page = await openTodos();

  rejected = 0;
  process.on('unhandledRejection', countRejection);
  page.state.fail = true;
  await page.click(screen.getByLabelText(/^Complete /));
  await waitFor(() =>
    expect(Object.values(toastViews.getState())).toContainEqual(
      expect.objectContaining({
        kind: 'error',
        title: expect.stringMatching(/^Couldn't complete /),
        detail: expect.stringContaining('Fixture save failed'),
      }),
    ),
  );
  expect(screen.queryByLabelText(/^Complete /)).not.toBeNull();
  expect(rejected).toBe(0);

  page.state.fail = false;
  await page.click(screen.getByLabelText(/^Complete /));
  await waitFor(() => screen.getByRole('button', { name: /^Completed/ }));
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

  const page = await openTodos(`?todo=${next.id}`, {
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

  await page.click('More ways to do it');
  await page.click(await page.menuItem('Do on a schedule'));
  await waitFor(() =>
    expect(page.query('.cron-context').textContent).toContain('Take the vitamins'),
  );
  expect(page.query('.cron-context').textContent).not.toContain('unavailable');
});

it('Completed counts the older ones, reads them 50 at a time, and keeps its rows if Show more fails', async () => {
  let fails = true;

  const page = await openTodos('', {
    todos: [{ ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }],
    olderDone: olderDone(60),
    moreFails: () => fails,
  });

  const toggle = () => screen.getByRole('button', { name: /^Completed/ });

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

  const page = await openTodos(`?todo=${old.id}`, {
    todos: [{ ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }],
    olderDone: [old],
  });

  await waitFor(() =>
    expect(
      [...page.query('.form-modal').querySelectorAll<HTMLInputElement>('input, textarea')].map(
        (field) => field.value,
      ),
    ).toContain(old.title),
  );
  await page.user.keyboard('{Escape}');
  await page.click(screen.getByRole('button', { name: /^Completed/ }));
  await waitFor(() =>
    within(screen.getByRole('grid', { name: 'Completed' })).getByLabelText(/^Reopen /),
  );
  await page.click(screen.getByLabelText(/^Reopen /));
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Completed/ })).toBeNull());
  expect(
    [...document.querySelectorAll('.todo-row')].some((row) => row.textContent?.includes(old.title)),
  ).toBe(true);
});

it('edits and deletes a todo that only a later completed page holds, listing it once', async () => {
  const older = olderDone(60);
  const later = older[55];

  if (!later) throw new Error('No todo on the second page.');

  const page = await openTodos('', {
    todos: [{ ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' }],
    olderDone: older,
  });

  await page.click(screen.getByRole('button', { name: /^Completed/ }));
  await waitFor(() => expect(completedRows()).toBe(50));
  await page.click('Show more');
  await waitFor(() => expect(completedRows()).toBe(60));

  const row = [...document.querySelectorAll<HTMLElement>('.todo-completed .todo-row')].find(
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
    [...document.querySelectorAll<HTMLElement>('.todo-completed .todo-row')].find((item) =>
      item.textContent?.includes('Renewed the passport'),
    ) ?? row,
  );
  await page.click(await screen.findByRole('button', { name: 'Delete todo' }));
  await page.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete todo' }),
  );
  await waitFor(() => expect(completedRows()).toBe(59));
  expect(screen.getByRole('button', { name: /^Completed/ }).textContent).toBe('Completed59');
});

it('opens a todo done long ago by its address again after editing it, at its new revision', async () => {
  const [old] = olderDone(1);

  if (!old) throw new Error('No older todo.');

  const page = await openTodos(`?todo=${old.id}`, {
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

it('a drag in Project view lands after its neighbour, every other todo keeping its order', async () => {
  const page = await openTodos('?group=project', backlog);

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
  const page = await openTodos('?show=general', backlog);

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
  await openTodos('?group=project', {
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
  expect(chip('site')?.dataset.colored).toBeUndefined();
});
