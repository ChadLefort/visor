/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { todo } from '@visor/shared/todos/todo.fixture';
import { isMac } from '@visor/ui/keys/keymap';

import { item, openTodos, titleField } from './todos-page.fixture';

it('the row opens the editor, and repeat and link edits save without starting work', async () => {
  const page = await openTodos();

  await page.click(page.query('.todo-row'));
  await waitFor(() => expect(page.location()).toContain(`todo=${todo.id}`));
  await page.click(await screen.findByRole('button', { name: 'Add repeat' }));
  await waitFor(() => page.query('.todo-recurrence'));

  const daily = [...document.querySelectorAll('.todo-recurrence .segment')].find(
    (element) => element.textContent === 'Daily',
  );

  if (!daily) throw new Error('The daily repeat is missing.');

  await page.click(daily);
  await waitFor(() => screen.getByLabelText('Repeat: Repeats daily'));
  await page.user.keyboard('{Escape}');
  await waitFor(() => expect(document.querySelector('.property-editor')).toBeNull());
  await page.click(screen.getByRole('button', { name: /^Link an event/ }));
  fireEvent.input(await screen.findByRole('searchbox', { name: /^Search events/ }), {
    target: { value: 'https://github.com/example/repo/pull/42' },
  });
  await page.click(await page.menuItem('Link https://github.com/example/repo/pull/42'));
  await screen.findByRole('button', { name: 'Remove link to github.com' });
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

  const page = await openTodos(`?todo=${todo.id}`, {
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
  const page = await openTodos(`?todo=${todo.id}`);
  const due = new URL(page.query<HTMLAnchorElement>('.todo-due').href);

  expect(due.pathname).toBe('/calendar');
  expect(due.searchParams.get('date')).toBe('2099-07-14');
  await waitFor(() => page.query('.item-agent'));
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

it('Focus fills the window from the details header and back, Esc closes from it, and it opens at the default size', async () => {
  const page = await openTodos();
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
  await page.user.keyboard('{Escape}');
  await page.user.keyboard('{Escape}');
  await waitFor(() => expect(dialog()).toBeNull());
  expect(page.requests).toEqual([]);

  await page.click(page.query('.todo-row'));
  await screen.findByRole('button', { name: 'Focus todo' });
  expect(dialog()?.classList.contains('todo-modal-focus')).toBe(false);
});

it('the save key in the notes saves the todo as Save does, and Save Page stays shut', async () => {
  const mine = item('s', { title: 'Plan it', notes: 'Some notes' });
  const page = await openTodos(`?todo=${mine.id}`, { todos: [mine] });
  const field = await waitFor(() => titleField(page, 'Plan it'));

  await page.user.clear(field);
  await page.user.type(field, 'Plan it all');

  const notes = await screen.findByRole('tab', { name: 'Preview' });
  const key = isMac() ? { metaKey: true } : { ctrlKey: true };

  // oxlint-disable-next-line visor/comments -- the browser's Save Page shortcut
  // A key the editor didn't take would reach the browser, which opens Save Page.
  expect(fireEvent.keyDown(notes, { key: 's', code: 'KeyS', ...key })).toBe(false);
  await waitFor(() => expect(document.querySelector('.form-modal')).toBeNull());
  expect(page.requests.map(({ body }) => body)).toMatchObject([{ title: 'Plan it all' }]);
});
