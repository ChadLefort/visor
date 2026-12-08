/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import { toastViews } from '@visor/ui/toasts/toast';

import { startHolder } from './start-hold';
import { todo } from './todo.fixture';
import {
  chatTodo,
  filterButton,
  glados,
  item,
  linkedToGlados,
  openTodos,
  optionCount,
} from './todos-page.fixture';

afterEach(() => expect(startHolder()).toBeUndefined());

it('a todo started as a workflow on another instance names it and opens Todos there', async () => {
  const glados = 'https://pi-glados.example.com';

  const page = await openTodos('', {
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
  const page = await openTodos('', {
    todos: [
      {
        ...todo,
        workflow: 'task-77777777-1234-4234-8234-123456789abc',
        workflowOn: 'https://pi-portal.example.com',
      },
    ],
    unanswered: true,
  });

  const chip = await screen.findByRole('button', {
    name: 'Open Todos on pi-portal.example.com',
  });

  expect(chip.textContent).toBe('Task on pi-portal.example.com');
  await page.click(chip);

  const status = await waitFor(() => page.query('.todo-row .instance-unanswered'));

  expect(status.getAttribute('role')).toBe('status');
  expect(status.textContent).toBe("pi-portal.example.com isn't answering.");
});

it('work going on another instance says where, and unknown there offers no Start', async () => {
  await openTodos('', {
    todos: [item('r', { title: 'On GLaDOS', asked: [glados] }), item('u', { asked: [glados] })],
    link: linkedToGlados,
    work: {
      [item('r').id]: { state: 'needs-you', key: 'chat-1', on: glados },
      [item('u').id]: { state: 'unknown', on: glados },
    },
  });

  const chip = await screen.findByRole('button', { name: /^Needs you on GLaDOS/ });

  expect(chip.textContent).toStartWith('Needs you');
  expect(chip.querySelector('.instance-mark')?.getAttribute('title')).toBe('GLaDOS');
  expect(screen.getByText('Unknown')).toBeTruthy();
  expect(screen.getByRole('img', { name: 'on GLaDOS' }).className).toBe('instance-mark');
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull();
});

it('work finished on another instance offers Start again, as work not started here does', async () => {
  const page = await openTodos('', {
    todos: [item('d', { title: 'Done on GLaDOS', asked: [glados] })],
    link: linkedToGlados,
    work: { [item('d').id]: { state: 'finished', key: 'chat-1', on: glados } },
  });

  expect(await screen.findByRole('button', { name: 'Start chat' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Open the finished run' })).toBeNull();
  await page.click(filterButton());
  await waitFor(async () => expect(await optionCount('Finished')).toBe('1'));
});

it('when the instance it started on does not answer, the details close and a toast says where it started', async () => {
  const wheatley = 'https://wheatley.example.com';

  const page = await openTodos(`?todo=${chatTodo.id}`, {
    todos: [chatTodo],
    link: { ...linkedToGlados, members: [{ url: wheatley, name: 'Wheatley' }] },
    started: { key: 'chat-1', on: wheatley },
    unanswered: true,
  });

  const bar = await waitFor(() => page.query('.form-modal'));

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

it("todos of this instance alone show Start at once, while the other instances' answer is awaited", async () => {
  const held = Promise.withResolvers<void>();

  await openTodos('', {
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
  await openTodos('', {
    todos: [item('n', { title: 'Done on GLaDOS', start: { instance: glados }, asked: [glados] })],
    link: linkedToGlados,
    work: { [item('n').id]: { state: 'finished', key: 'chat-1', on: glados } },
  });

  expect(await screen.findByRole('button', { name: 'Start another chat' })).toBeTruthy();
});
