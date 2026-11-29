import { expect, test } from 'bun:test';

import { DEFAULT_WORKFLOW, workflowLookup } from './workflow-config';
import type { WorkflowConfig, WorkflowStage } from './workflow-config';
import {
  jiraHandoff,
  jiraWaitRestriction,
  stagePolicyInstructions,
  stageRefusal,
  workflowRestrictions,
} from './workflow-policy';

const changed = (changes: Record<string, Partial<WorkflowStage>>): WorkflowConfig => ({
  ...DEFAULT_WORKFLOW,
  stages: DEFAULT_WORKFLOW.stages.map((stage) => ({ ...stage, ...changes[stage.id] })),
});

test('read-only stages block mutations, workspaces and chats, with the completed mutation exception', () => {
  for (const stage of DEFAULT_WORKFLOW.stages) {
    for (const status of ['running', 'completed']) {
      for (const action of ['mutate', 'prepareWorkspace', 'startChat'] as const) {
        expect(Boolean(stageRefusal({ stage: stage.id, status }, action, DEFAULT_WORKFLOW))).toBe(
          stage.readOnly && (action !== 'mutate' || status !== 'completed'),
        );
      }
    }

    expect(Boolean(stagePolicyInstructions(stage))).toBe(stage.readOnly);
  }
});

test('read-only comes from the stage’s rule, and the refusals name the stages where files change', () => {
  const workflow = changed({ review: { readOnly: true, returnsTo: [] } });
  const review = { stage: 'review', status: 'running' };

  expect(stageRefusal(review, 'mutate', workflow)).toBe(
    'Review is read-only. Use read-only commands, or finish the stage first.',
  );
  expect(stageRefusal({ stage: 'research', status: 'running' }, 'mutate', workflow)).toBe(
    'Research is read-only. Use read-only commands, or finish the stage first.',
  );
  expect(stageRefusal(review, 'prepareWorkspace', DEFAULT_WORKFLOW)).toBeUndefined();
  expect(stageRefusal({ stage: 'branch', status: 'running' }, 'prepareWorkspace', workflow)).toBe(
    'The worktree is created when Reproduce or Implement begins.',
  );
  expect(
    stageRefusal(
      { stage: 'branch', status: 'running' },
      'startChat',
      changed({ reproduce: { enabled: false }, implement: { name: 'Build' } }),
    ),
  ).toBe('Branch is read-only; start chats once the work reaches Build.');
});

test('a stage the workflow no longer has is read-only until it is reported', () => {
  const removed = { stage: 'code-review', status: 'running' };

  expect(stageRefusal(removed, 'mutate', DEFAULT_WORKFLOW)).toBe(
    'Code review was removed from the workflow, so it is read-only. Report it complete to move on.',
  );
  expect(stageRefusal(removed, 'prepareWorkspace', DEFAULT_WORKFLOW)).toBeTruthy();
  expect(stagePolicyInstructions(undefined)).toContain('This stage is read-only');
});

test('Jira moves follow the stage’s rule, and wait for the first stage that allows them', () => {
  const jira = (stage: string, status = 'running', workflow = DEFAULT_WORKFLOW) =>
    jiraHandoff({ source: 'jira', stage, status }, workflow);

  expect(jira('publish')).toBe(true);
  expect(jira('babysit')).toBe(true);
  expect(jira('review')).toBe(false);
  expect(jira('publish', 'approval')).toBe(false);
  expect(jira('gone')).toBe(false);
  expect(
    jiraHandoff({ source: 'local', stage: 'publish', status: 'running' }, DEFAULT_WORKFLOW),
  ).toBe(false);

  expect(jiraWaitRestriction(DEFAULT_WORKFLOW)).toBe(
    'Jira changes wait for Publish: move the ticket once the pull request is up.',
  );

  const early = changed({ implement: { movesJira: true, name: 'Build' } });

  expect(jira('implement', 'running', early)).toBe(true);
  expect(jiraWaitRestriction(early)).toBe('Jira changes wait for Build.');

  const never = changed({ publish: { movesJira: false }, babysit: { movesJira: false } });

  expect(jira('publish', 'running', never)).toBe(false);
  expect(jiraWaitRestriction(never)).toBe('Agents never change Jira.');
  expect(workflowRestrictions(never)).not.toContain('Only moving a Jira ticket');
  expect(workflowRestrictions(DEFAULT_WORKFLOW)).toContain('Only moving a Jira ticket');
});

test('work on the split lane hears it changes files in its own lane, not the one it left', () => {
  const workflow = workflowLookup({ workflow: DEFAULT_WORKFLOW, orchestrator: true })();
  const split = { stage: 'split', status: 'running', lane: 'split' } as const;

  expect(stageRefusal(split, 'prepareWorkspace', workflow)).toBe(
    'The worktree is created when Combine begins.',
  );
  expect(stageRefusal({ ...split, lane: undefined }, 'prepareWorkspace', workflow)).toContain(
    'Reproduce',
  );
});
