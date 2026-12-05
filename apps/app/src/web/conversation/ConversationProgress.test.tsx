/** @vitest-environment happy-dom */
import { afterEach, expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import { renderComponent } from '@visor/testing/render.fixture';

import { choose, preferences } from '~/web/preferences/store';

import { ConversationProgress } from './ConversationProgress';

afterEach(() => {
  preferences.setState({ closed: {}, progress: {} });
});

// Each todo is a list item whose row is named by its subject and status, as a screen reader reads
// it: a group, or a button when it has more to say.
const rows = () =>
  screen
    .queryAllByRole('listitem')
    .map((item) => item.querySelector('[aria-label]')?.getAttribute('aria-label'));

const openChecklist = async (user: { click: (element: Element) => Promise<void> }) => {
  const toggle = screen.getByRole('button', { name: /^Checklist/ });

  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(rows()).toEqual([]);
  await user.click(toggle);
};

it('renders nothing with no todos, agents or review', () => {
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

it('names the subagent working on each checklist item in its tone', async () => {
  const todos: ConversationTodo[] = [
    { id: 'dash', subject: 'Build the dashboard', status: 'in_progress' },
    { id: 'review', subject: 'Review the screens', status: 'pending' },
  ];

  const agents: StageAgentProgress[] = [
    {
      id: '61405',
      role: 'implementer',
      assignment: 'Build the dashboard.',
      agentName: 'Frontend',
      color: 'blue',
      status: 'running',
      statusLabel: 'Working',
      todo: 'dash',
    },
    {
      id: '61406',
      role: 'reviewer',
      assignment: 'Look around.',
      status: 'running',
      statusLabel: 'Working',
    },
  ];

  const { user } = renderComponent(
    <ConversationProgress ticketKey="DEMO-1" todos={todos} agents={agents} />,
  );

  await openChecklist(user);
  expect(rows()).toEqual([
    'Build the dashboard: in progress, Frontend',
    'Review the screens: pending',
  ]);

  const chip = screen
    .getByRole('group', { name: /^Build the dashboard/ })
    .querySelector('.agent-identity');

  expect(chip?.textContent).toContain('Frontend');
  expect(chip instanceof HTMLElement && chip.style.getPropertyValue('--agent-tone')).toBe(
    'var(--blue)',
  );
});

it('reopens a closed Agents section when a subagent starts or resumes, not while dismissed', async () => {
  const helper = (status: StageAgentProgress['status']): StageAgentProgress => ({
    id: '42',
    role: 'implementer',
    assignment: 'Update the nav.',
    agentName: 'Frontend',
    status,
    statusLabel: status === 'running' ? 'Working' : 'Result ready',
  });

  choose('closed', 'agents', true);

  const { rerender, user } = renderComponent(
    <ConversationProgress ticketKey="DEMO-1" todos={[]} agents={[]} />,
  );

  rerender(<ConversationProgress ticketKey="DEMO-1" todos={[]} agents={[helper('running')]} />);
  expect(screen.getByRole('button', { name: /^Agents/ })).toBeDefined();
  expect(preferences.getState().closed.agents).toBe(false);

  await user.click(screen.getByRole('button', { name: 'Close Agents; /progress brings it back' }));
  expect(screen.queryByRole('button', { name: /^Agents/ })).toBeNull();

  rerender(<ConversationProgress ticketKey="DEMO-1" todos={[]} agents={[helper('running')]} />);
  expect(screen.queryByRole('button', { name: /^Agents/ })).toBeNull();

  rerender(<ConversationProgress ticketKey="DEMO-1" todos={[]} agents={[helper('reported')]} />);
  expect(screen.queryByRole('button', { name: /^Agents/ })).toBeNull();

  rerender(<ConversationProgress ticketKey="DEMO-1" todos={[]} agents={[helper('running')]} />);
  expect(screen.getByRole('button', { name: /^Agents/ })).toBeDefined();
});
