/** @vitest-environment happy-dom */
import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { QueryObserver } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { toastViews } from '@visor/ui/toasts/toast';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { planningOptions } from '~/web/planning/queries';

import { PROGRESS_KEY } from './progress-cache';
import { isHeld } from './start-hold';
import {
  backlog,
  capture,
  chatTodo,
  expectStartsFree,
  item,
  later,
  linkedToGlados,
  openTodos,
  projects,
  projectTodo,
  titleField,
  titles,
} from './todos-page.fixture';
import type { TodosView } from './todos-page.fixture';

const GONE_PROJECT = /^This todo's project isn't a project here\. Choose another project\.$/;

const ticketTodo = item('t', { title: 'Fix the login loop', ticket: 'TEST-5394' });

const startPaths = (page: TodosView) =>
  page.requests.map(({ path }) => path.replace(/^\/api\/todos\/[^/]+/, ''));

const freeze = () => setSystemTime(new Date());

afterEach(expectStartsFree);

it('Start names what it starts, and one press sends one Start and opens the chat', async () => {
  const page = await openTodos('', {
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

it('asks where a todo sent to this very instance runs, from its row and its editor', async () => {
  const mine = { ...projectTodo, start: { instance: linkedToGlados.self } };

  const seed = {
    todos: [mine],
    dashboard: { projects },
    link: linkedToGlados,
    runsIn: {
      asks: { project: '/repos/visor', where: true, files: false },
      vm: null,
      choices: [
        { vm: null, label: 'This computer' },
        { vm: '/repos/visor', label: 'visor VM', copies: true },
      ],
    },
  };

  const page = await openTodos('', seed);

  await page.click(await screen.findByRole('button', { name: 'Start in visor' }));
  expect(await screen.findByRole('alertdialog')).toBeTruthy();
  expect(page.requests).toEqual([]);
  page.unmount();

  await openTodos(`?todo=${mine.id}`, seed);
  expect(await screen.findByRole('button', { name: 'Runs in: This computer' })).toBeTruthy();
});

it('a started todo shows where its work stands and leads to it', async () => {
  const key = 'task-88888888-1234-4234-8234-123456789abc';

  const page = await openTodos('', {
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
  const page = await openTodos('', {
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

it('once its work has finished, Start says what a press does now, as the server tells it', async () => {
  const at = '2099-07-14T10:00:00.000Z';
  const task = 'task-77777777-1234-4234-8234-123456789abc';

  await openTodos('', {
    todos: [
      item('f', { started: [{ key: 'chat-done', at }] }),
      item('g', { ticket: 'TEST-1', started: [{ key: 'TEST-1', at }] }),
      item('h', { ticket: 'TEST-2', started: [{ key: 'TEST-2', at }] }),
      item('i', { ticket: 'TEST-3', started: [{ key: 'chat-old', at }] }),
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

  const page = await openTodos('', {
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

it('a double press, and a press while Start is going, send one Start from a row', async () => {
  const held = Promise.withResolvers<void>();
  const page = await openTodos('', { todos: [chatTodo], startHeld: held.promise });
  const start = await screen.findByRole('button', { name: 'Start chat' });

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

  const page = await openTodos(`?todo=${chatTodo.id}`, {
    todos: [chatTodo],
    startHeld: held.promise,
  });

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
  const page = await openTodos(`?todo=${chatTodo.id}`, {
    todos: [chatTodo],
    dashboard: { projects },
  });

  const bar = await waitFor(() => page.query('.form-modal'));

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

  const page = await openTodos(`?todo=${chatTodo.id}`, {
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

  const page = await openTodos('', {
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
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: 'Start chat' })).toHaveLength(2),
  );
  await waitFor(() => expect(reads.count).toBe(2));
  later.resolve();
});

it('a refused Start stays in the tab order, described by its reason, and a press sends nothing', async () => {
  const page = await openTodos('', {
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

it('under a state filter a Start holds every other Start, and rows stay put as states change', async () => {
  const held = Promise.withResolvers<void>();

  const page = await openTodos('?state=not-started', {
    ...backlog,
    work: { ...backlog.work, [item('b').id]: { state: 'not-started' } },
    startHeld: held.promise,
  });

  await waitFor(() => expect(titles()).toEqual(['Write the launch post', 'Water the plants']));

  const other = screen.getByRole('button', { name: 'Start chat' });

  await page.click(screen.getByRole('button', { name: 'Start in site' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Start chat' })).toBeNull());
  await page.click(other.isConnected ? other : page.query('.todo-start-waiting'));
  expect(startPaths(page)).toEqual(['/start']);

  act(() => {
    page.queryClient.setQueryData(PROGRESS_KEY, {
      items: { [item('b').id]: { state: 'in-progress', key: 'chat-1' } },
    });
  });
  expect(titles()).toEqual(['Write the launch post', 'Water the plants']);
  held.resolve();
  await waitFor(() => expect(page.location()).toStartWith('/chat/'));
  expect(startPaths(page)).toEqual(['/start']);
});

it('under Finished, a Start on one row holds the next one too', async () => {
  const held = Promise.withResolvers<void>();

  const page = await openTodos('?state=finished', {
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

it('a refused Start holds the other Starts for a second, then one press sends one Start', async () => {
  const page = await openTodos('', { todos: [item('a'), item('b')], refuse: 'Not now.' });
  const [first, second] = await screen.findAllByRole('button', { name: 'Start chat' });

  if (!first || !second) throw new Error('Both rows should offer Start.');

  const other = () => screen.getAllByRole('button', { name: 'Start chat' })[1] ?? second;

  freeze();
  await page.click(first);
  await waitFor(() => expect(startPaths(page)).toEqual(['/start']));
  await waitFor(() =>
    expect(screen.getAllByRole('button', { name: 'Start chat' })).toHaveLength(2),
  );
  await page.click(other());
  expect(startPaths(page)).toEqual(['/start']);
  later(1100);
  await page.click(other());
  await waitFor(() => expect(startPaths(page)).toEqual(['/start', '/start']));
});

it('a row joining above holds every Start for a moment, whatever brought it', async () => {
  const page = await openTodos('', { todos: [item('a')] });
  const start = await screen.findByRole('button', { name: 'Start chat' });
  const list = [item('c'), item('a')];

  freeze();
  act(() => {
    page.queryClient.setQueryData(DASHBOARD_KEY, { ...page.current(), todos: list });
  });
  await waitFor(() => expect(titles()).toEqual(['Todo c', 'Todo a']));
  await waitFor(() => expect(isHeld()).toBe(true));
  await page.click(start);
  expect(page.requests).toEqual([]);
  later(700);
  await page.click(start);
  await waitFor(() => expect(startPaths(page)).toEqual(['/start']));
});

it('between a Start answering and its chat opening, rows stay put and other Starts wait', async () => {
  const planning = Promise.withResolvers<void>();
  const progress = Promise.withResolvers<void>();
  let reads = 0;
  let progressReads = 0;

  const page = await openTodos('?state=not-started', {
    ...backlog,
    work: { ...backlog.work, [item('b').id]: { state: 'not-started' } },
    planningHeld: () => (reads++ ? planning.promise : undefined),
    progressHeld: () => (progressReads++ ? progress.promise : undefined),
  });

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
