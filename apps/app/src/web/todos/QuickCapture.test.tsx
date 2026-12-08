/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import { toastViews } from '@visor/ui/toasts/toast';

import { capture, openTodos } from './todos-page.fixture';

it('quick capture keeps a failed draft, then adds the todo without starting work', async () => {
  const page = await openTodos();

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

it('a Jira key typed into capture links its ticket', async () => {
  const page = await openTodos('', {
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

it('a ticket chip taken off in capture leaves the new todo unlinked, and nothing starts', async () => {
  const page = await openTodos('', {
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
