/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor, within } from '@testing-library/react';
import type { TodoProgress } from '@visor/shared/todos/todo-list';

import { DASHBOARD_KEY } from '~/web/data/query-keys';

import { PROGRESS_KEY } from './progress-cache';
import {
  backlog,
  capture,
  filterButton,
  headings,
  item,
  openTodos,
  optionCount,
  pick,
  rowTitles,
  SITE,
  titles,
} from './todos-page.fixture';
import type { TodosView } from './todos-page.fixture';

const openSearch = async (page: TodosView) => {
  await page.click(screen.getByRole('button', { name: 'Search todos' }));

  return screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search todos' });
};

const searchOf = (page: TodosView) => page.router.state.location.search;

it('the filter menu counts each state, narrows to one, and says how many open todos it hides', async () => {
  const page = await openTodos('', backlog);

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
  expect(filterButton().getAttribute('aria-label')).toBe('Filter todos: Needs you');
  expect(filterButton().textContent).toBe('1');
  expect(page.query('.todos-hidden').textContent).toBe('4 open todos hidden by filters.Clear');
  await page.click(within(page.query('.todos-hidden')).getByRole('button', { name: 'Clear' }));
  await waitFor(() => expect(titles()).toHaveLength(5));
  expect(document.querySelector('.todos-hidden')).toBeNull();
  expect(page.requests).toEqual([]);
});

it('offers Finished only once an open todo has finished work', async () => {
  const page = await openTodos('', { ...backlog, work: {} });

  await waitFor(() => expect(titles()).toHaveLength(5));
  await page.click(filterButton());
  await waitFor(async () => expect(await optionCount('Not started')).toBe('5'));
  await expect(pick('Finished')).rejects.toThrow();
});

it("groups by project by name, a ticket under its ticket's project, No project last", async () => {
  const page = await openTodos('', backlog);

  await page.click(screen.getByRole('radio', { name: 'Project' }));
  await waitFor(() => expect(headings()).toEqual(['site', 'visor', 'No project']));
  expect(rowTitles('visor')).toEqual(['Split the bundle', 'Fix the login loop']);
  expect(rowTitles('No project')).toEqual(['Water the plants', 'Find a backup schedule']);
  expect(searchOf(page)).toMatchObject({ group: 'project' });
  expect(screen.getByRole('button', { name: 'Drag Fix the login loop' })).toBeTruthy();
});

it("with where the work stands unread, a todo's project and its ticket's still list, group and filter", async () => {
  const page = await openTodos('', { ...backlog, progressFails: () => true });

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
  const page = await openTodos('', backlog);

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
  const page = await openTodos('', backlog);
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
  const page = await openTodos(
    '?group=project&state=finished&projects=%22%2Frepos%2Fsite%22',
    backlog,
  );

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
  const page = await openTodos(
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
  const page = await openTodos('', {
    ...backlog,
    todos: [
      ...backlog.todos,
      item('1', { title: 'Water the lawn', completedAt: '2099-07-13T10:00:00.000Z' }),
      item('2', { title: 'Renew the passport', completedAt: '2099-07-13T11:00:00.000Z' }),
    ],
  });

  const toggle = () => screen.getByRole('button', { name: /^Completed/ });

  await page.user.type(await openSearch(page), 'water');
  await waitFor(() => expect(toggle().textContent).toBe('Completed'));
  await page.click(toggle());
  await waitFor(() => expect(rowTitles('Completed')).toEqual(['Water the lawn']));
  await page.click(filterButton());
  await page.click(await pick('Not started'));
  await waitFor(() => expect(titles()).toEqual(['Water the plants', 'Water the lawn']));
});

it('a progress answer that moves a row out of the state filter leaves it until the filter changes', async () => {
  const work: Record<string, TodoProgress> = { ...backlog.work };
  const page = await openTodos('?state=in-progress', { ...backlog, work });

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
  await openTodos('', { todos: [item('1', { completedAt: '2099-07-13T10:00:00.000Z' })] });

  expect(headings()).toEqual(['Today']);
  expect(screen.getByText('Nothing due today.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /^Completed/ })).not.toBeNull();
});

it('a state filter with no open todos says so with Clear', async () => {
  await openTodos('?state=needs-you', {
    todos: [item('1', { completedAt: '2099-07-13T10:00:00.000Z' })],
  });

  expect(document.querySelector('.todos-filtered-empty')?.textContent).toBe(
    'No open todos match these filters.Clear',
  );
});

it('says when where the work stands could not be read, offers Try again, and shows no Start', async () => {
  let fails = true;
  const page = await openTodos('?state=not-started', { ...backlog, progressFails: () => fails });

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

  await openTodos(
    '?group=project',
    { ...backlog, settingsHeld: settings.promise },
    '.todo-filters',
  );

  expect(titles()).toEqual([]);
  settings.resolve();
  await waitFor(() => expect(headings()).toEqual(['site', 'visor', 'No project']));
  expect(rowTitles('visor')).toEqual(['Split the bundle', 'Fix the login loop']);
});

it('the search follows the address when it changes from elsewhere', async () => {
  const page = await openTodos('?q=fern', backlog);
  const search = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search todos' });

  await waitFor(() => expect(titles()).toEqual(['Water the plants']));
  await act(() => page.router.navigate({ to: '/todos', search: { q: 'login' } }));
  await waitFor(() => expect(search().value).toBe('login'));
  expect(titles()).toEqual(['Fix the login loop']);
});

it('under a state filter, a todo captured or synced in joins once its state is known', async () => {
  const page = await openTodos('?state=not-started', backlog);

  await waitFor(() => expect(titles()).toEqual(['Write the launch post', 'Water the plants']));

  page.changeBehind(item('f', { title: 'Renew the domain' }));
  await act(() => page.queryClient.refetchQueries({ queryKey: DASHBOARD_KEY }));
  await act(() => page.queryClient.refetchQueries({ queryKey: PROGRESS_KEY }));
  await waitFor(() =>
    expect(titles()).toEqual(['Write the launch post', 'Water the plants', 'Renew the domain']),
  );

  await page.user.type(capture(), 'Book the dentist{Enter}');
  await waitFor(() => expect(titles()).toContain('Book the dentist'));
});

it('the search follows Back to an older search typed here', async () => {
  const page = await openTodos('', backlog);
  const search = () => screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search todos' });

  await page.user.type(await openSearch(page), 'fern');
  await waitFor(() => expect(searchOf(page)).toMatchObject({ q: 'fern' }));
  await act(() => page.router.navigate({ to: '/todos', search: { q: 'login' } }));
  await waitFor(() => expect(search().value).toBe('login'));
  await act(() => page.router.navigate({ to: '/todos', search: { q: 'fern' } }));
  await waitFor(() => expect(search().value).toBe('fern'));
  expect(titles()).toEqual(['Water the plants']);
});
