/** @jest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { ConversationTodo } from '@visor/shared/todos';
import { renderComponent } from '@visor/testing/render.fixture';

import { ConversationProgress } from './ConversationProgress';

// Each to-do is a list item whose row is named by its subject and status, as a screen reader reads
// it: a group, or a button when it has more to say.
const rows = () =>
  screen
    .queryAllByRole('listitem')
    .map((item) => item.querySelector('[aria-label]')?.getAttribute('aria-label'));

// The checklist starts folded under its heading.
const openChecklist = async (user: { click: (element: Element) => Promise<void> }) => {
  const toggle = screen.getByRole('button', { name: /^Checklist/ });

  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(rows()).toEqual([]);
  await user.click(toggle);
};

it('renders nothing with no to-dos, agents or review', () => {
  const { container } = renderComponent(
    <ConversationProgress ticketKey="DEMO-1" todos={[]} agents={[]} />,
  );

  expect(container.innerHTML).toBe('');
});

it('counts what is done and folds it away while work remains', async () => {
  const todos: ConversationTodo[] = [
    { id: '1', subject: 'Review persistence', status: 'completed' },
    { id: '3', subject: 'Validate isolated fixtures', status: 'pending' },
    {
      id: '2',
      subject: 'Implement compact rows',
      status: 'in_progress',
      detail: 'Keep the owner guard.',
    },
  ];

  const { user } = renderComponent(
    <ConversationProgress ticketKey="DEMO-1" todos={todos} agents={[]} />,
  );

  expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Checklist · 1 of 3 done');
  await openChecklist(user);
  // What's under way comes first.
  expect(rows()).toEqual([
    'Implement compact rows: in progress',
    'Validate isolated fixtures: pending',
  ]);
  expect(screen.queryByText(/#\d/)).toBeNull();
  expect(screen.queryByText('Agents')).toBeNull();

  const more = screen.getByRole('button', { name: '1 done' });

  expect(more.getAttribute('aria-expanded')).toBe('false');
  await user.click(more);
  expect(rows()).toContain('Review persistence: completed');
});

it('shows every todo once all are done, with nothing folded and no ids', async () => {
  const todos: ConversationTodo[] = [
    { id: 'research', subject: 'Inspect the repository', status: 'completed' },
    { id: 'validate', subject: 'Validate and publish', status: 'completed' },
  ];

  const { user } = renderComponent(
    <ConversationProgress ticketKey="DEMO-1" todos={todos} agents={[]} />,
  );

  expect(screen.getByRole('heading', { level: 3 }).textContent).toBe('Checklist · 2 of 2 done');
  await openChecklist(user);
  expect(rows()).toEqual(['Inspect the repository: completed', 'Validate and publish: completed']);
  expect(screen.queryByRole('button', { name: /^\d+ done$/ })).toBeNull();
  expect(screen.queryByText(/#research|#validate/)).toBeNull();
});
