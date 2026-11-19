/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { screen } from '@testing-library/react';
import type { StageAgentProgress } from '@visor/shared/stage-agents';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';

import { modelCatalogKey } from '@/web/data/query-keys';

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
};

test('subagent rows show the configured identity, readable model and thinking level', async () => {
  const queryClient = testQueryClient();

  queryClient.setQueryData(modelCatalogKey('PROJ-1'), {
    models: [{ provider: 'openai', id: 'gpt-5', name: 'GPT-5' }],
  });

  const { user } = renderComponent(<StageAgents ticketKey="PROJ-1" agents={[agent]} />, {
    queryClient,
  });

  // The agents fold under their heading until opened.
  await user.click(screen.getByRole('button', { name: /^Agents/ }));

  const row = screen.getByRole('button', { name: 'Open Reviewer: Working. Review the changes.' });

  expect(row.textContent).toContain(`${agent.icon}Reviewer`);
  expect(row.textContent).toContain('GPT-5');
  expect(row.textContent).toContain('high');
  expect(row.textContent).not.toContain('openai/');
});
