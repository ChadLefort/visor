/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';

import { modelCatalogKey } from '~/web/data/query-keys';
import { renderWebComponent } from '~/web/testing/render.fixture';

import { AgentSheet } from './AgentSheet';
import { StageAgents } from './StageAgents';

const agent: StageAgentProgress = {
  id: 'review',
  stage: 'review',
  role: 'reviewer',
  assignment: 'Review the changes.',
  agentName: 'Reviewer',
  color: 'yellow',
  icon: '󰊿',
  model: 'openai/gpt-5',
  thinking: 'high',
  status: 'running',
  statusLabel: 'Working',
};

test('subagent rows show the configured identity, readable model and thinking level', async () => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(modelCatalogKey('PROJ-1'), {
    models: [{ provider: 'openai', id: 'gpt-5', name: 'GPT-5' }],
  });

  const { user } = renderComponent(<StageAgents ticketKey="PROJ-1" agents={[agent]} />, {
    queryClient,
  });

  await user.click(screen.getByRole('button', { name: /^Agents/ }));

  const row = screen.getByRole('button', { name: 'Open Reviewer: Working. Review the changes.' });

  expect(row.textContent).toContain(`${agent.icon}Reviewer`);
  expect(row.textContent).toContain('GPT-5');
  expect(row.textContent).toContain('high');
  expect(row.textContent).not.toContain('openai/');
});

test('finished non-council subagents offer a resume composer, while finished council members do not', async () => {
  const finished: StageAgentProgress = { ...agent, status: 'reported' };
  const queryClient = testQueryClient();

  queryClient.setQueryData(['agent-transcript', 'PROJ-1', finished.id], {
    agent: finished,
    messages: [],
    partial: '',
    tools: [],
  });

  const first = await renderWebComponent(
    <AgentSheet ticketKey="PROJ-1" stages={[]} agent={finished} onClose={() => {}} />,
    { queryClient },
  );

  expect(screen.getByRole('textbox', { name: 'Resume subagent' })).toBeDefined();
  first.unmount();

  const member: StageAgentProgress = { ...finished, id: 'member', council: 'run-1' };

  queryClient.setQueryData(['agent-transcript', 'PROJ-1', member.id], {
    agent: member,
    messages: [],
    partial: '',
    tools: [],
  });
  await renderWebComponent(
    <AgentSheet ticketKey="PROJ-1" stages={[]} agent={member} onClose={() => {}} />,
    { queryClient },
  );

  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.getByText(/This council member has finished/)).toBeDefined();
});

test('shows a full-page alternating skeleton while the subagent transcript loads', async () => {
  await renderWebComponent(
    <AgentSheet ticketKey="PROJ-1" stages={[]} agent={agent} onClose={() => {}} />,
    {
      handleRequest: (request) => {
        if (new URL(request.url).pathname.endsWith(`/agents/${agent.id}`)) {
          return new Promise<Response>(() => {});
        }
      },
    },
  );

  const loading = screen.getByRole('status', { name: 'Loading the conversation' });

  const sides = [...loading.querySelectorAll('[data-skeleton-role]')].map((node) =>
    node.getAttribute('data-skeleton-role'),
  );

  expect(loading.hasAttribute('data-messages-skeleton')).toBe(true);
  expect(sides.length).toBeGreaterThanOrEqual(8);
  expect(sides.every((side, index) => index === 0 || side !== sides[index - 1])).toBe(true);
});
