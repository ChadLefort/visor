import { expect, setSystemTime } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import type { LinkView } from '@visor/shared/link/link';
import type { Todo } from '@visor/shared/todos/todo-list';
import { todo } from '@visor/shared/todos/todo.fixture';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { isHeld, releaseStarts } from './start-hold';
import { todosBackend } from './todos-backend.fixture';
import type { TodosSeed } from './todos-backend.fixture';
import { todosRoutes, TodosShell } from './Todos.fixture';

const SHOWN = '.todo-row, .todos-filtered-empty, .todo-group-empty, .todos-states-failed';

export const openTodos = async (search = '', seed: TodosSeed = {}, shown = SHOWN) => {
  const backend = todosBackend(seed);

  restoreAfterTest(() => {
    setSystemTime();
    releaseStarts();
  });

  const view = await renderWebComponent(<TodosShell />, {
    dashboard: backend.current(),
    route: `/todos${search}`,
    routes: todosRoutes,
    handleRequest: backend.handleRequest,
    timeZone: 'UTC',
  });

  await screen.findByRole('textbox', { name: 'Add a todo' });
  await waitFor(() => expect(document.querySelector(shown)).not.toBeNull());
  releaseStarts();

  const location = () => document.querySelector<HTMLElement>('.app-shell')?.dataset.location ?? '';

  const query = <T extends Element = HTMLElement>(selector: string) => {
    const found = document.querySelector<T & Element>(selector);

    if (!found) throw new Error(`Nothing matches ${selector}.`);

    return found;
  };

  const control = (name: string) =>
    screen.queryByRole('button', { name }) ?? screen.getByRole('link', { name });

  const click = (target: string | Element) =>
    view.user.click(typeof target === 'string' ? control(target) : target);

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

export type TodosView = Awaited<ReturnType<typeof openTodos>>;

export const capture = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Add a todo' });

export const item = (letter: string, extra: Partial<Todo> = {}): Todo => ({
  ...todo,
  id: `todo-${letter.repeat(8)}-1234-4234-8234-123456789abc`,
  title: `Todo ${letter}`,
  notes: '',
  ...extra,
});

export const rowTitles = (group: string) =>
  [...screen.getByRole('grid', { name: group }).querySelectorAll('.todo-row-title')].map(
    (title) => title.textContent,
  );

export const titleField = (page: TodosView, title: string) => {
  const field = [
    ...page.query('.form-modal').querySelectorAll<HTMLInputElement>('input, textarea'),
  ].find((item) => item.value === title);

  if (!field) throw new Error(`No field holds ${title}.`);

  return field;
};

export const projectTodo = item('p', { title: 'Split the bundle', project: '/repos/visor' });

export const chatTodo = item('c', { title: 'Find a backup schedule' });

export const projects = [{ path: '/repos/visor', name: 'visor' }];

export const SITE = '/repos/site';

export const backlog = {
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

export const titles = () =>
  [...document.querySelectorAll('.todos-list .todo-row-title')].map((title) => title.textContent);

export const headings = () =>
  [...document.querySelectorAll('.todos-list .todo-group h2 .todo-group-name')].map(
    (heading) => heading.textContent,
  );

export const pick = async (name: string) => {
  const found = (await screen.findAllByRole('menuitemcheckbox')).find(
    (option) => option.querySelector('[slot=label]')?.textContent === name,
  );

  if (!found) throw new Error(`No filter reads ${name}.`);

  return found;
};

export const optionCount = async (name: string) =>
  (await pick(name)).querySelector('.filter-chip-count')?.textContent;

export const filterButton = () => screen.getByRole('button', { name: /^Filter todos/ });

export const later = (ms: number) => setSystemTime(new Date(Date.now() + ms));

export const expectStartsFree = () => {
  later(1100);

  const held = isHeld();

  setSystemTime();
  expect(held).toBe(false);
};

export const glados = 'https://pi-glados.example.com';

export const linkedToGlados: Extract<LinkView, { linked: true }> = {
  linked: true,
  self: 'https://here.example.com',
  master: 'https://here.example.com',
  members: [{ url: glados, name: 'GLaDOS' }],
  sync: { todos: true, calendar: false },
};
