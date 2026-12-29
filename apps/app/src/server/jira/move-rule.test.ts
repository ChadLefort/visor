import { expect, test } from 'bun:test';

import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';

import { jiraMoveRefusal } from './move-rule';

const withJira = ({
  moveStages,
  moveTo,
}: {
  moveStages: string[];
  moveTo: string[];
}): WorkflowConfig => ({
  ...DEFAULT_WORKFLOW,
  stages: DEFAULT_WORKFLOW.stages.map((stage) => ({
    ...stage,
    movesJira: moveStages.includes(stage.id),
  })),
  jira: { moveTo },
});

test('the workflow says in which stages a ticket moves', () => {
  const early = withJira({ moveStages: ['implement'], moveTo: [] });
  const never = withJira({ moveStages: [], moveTo: [] });

  const at = (stage: string) =>
    ({ kind: 'coding', source: 'jira', stage, status: 'running' }) as const;

  expect(jiraMoveRefusal(at('implement'), early, 'Done')).toBeUndefined();
  expect(jiraMoveRefusal(at('publish'), early, 'Done')).toBe(`Jira changes wait for Implement.`);
  expect(jiraMoveRefusal(at('publish'), never, 'Done')).toBe(`Agents never change Jira.`);
  expect(
    jiraMoveRefusal(
      { kind: 'chat', source: 'local', stage: 'research', status: 'running' },
      never,
      'Done',
    ),
  ).toBe('Agents never change Jira.');
  expect(jiraMoveRefusal(at('publish'), DEFAULT_WORKFLOW, 'Done')).toBeUndefined();
});

test('a workflow that names the statuses moves tickets only to those', () => {
  const reviewing = withJira({ moveStages: ['publish'], moveTo: ['Review', 'In Review'] });
  const chat = { kind: 'chat', source: 'local', stage: 'research', status: 'running' } as const;

  expect(jiraMoveRefusal(chat, reviewing, 'Review')).toBeUndefined();
  expect(jiraMoveRefusal(chat, reviewing, 'in review')).toBeUndefined();
  expect(jiraMoveRefusal(chat, reviewing, 'Done')).toBe(
    `Only moving a Jira ticket to Review or In Review is allowed from Visor, with no comment or other change.`,
  );
});
