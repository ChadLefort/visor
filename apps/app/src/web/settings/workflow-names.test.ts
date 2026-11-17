import { expect, it } from 'bun:test';

import { parseWorkflowDraft } from './workflow-draft';
import { draft, ids, withHotfix } from './workflow-draft.fixture';
import {
  addWorkflow,
  duplicateWorkflow,
  newStageId,
  renameProblem,
  workflowId,
} from './workflow-names';

it('gives a new stage an id of its own, never one made from its name', () => {
  const parts = ['taken000', 'k3x9q2ab'];
  const id = newStageId(['stage-taken000'], () => parts.shift() ?? '');

  expect(id).toBe('stage-k3x9q2ab');
  expect(newStageId([])).toMatch(/^stage-[a-z0-9]{8}$/);
});

it('makes a workflow id from its name and a random part, never one taken', () => {
  const parts = ['k3f9q2ab', 'm7x1z0cd'];

  expect(workflowId('Café  Release: v2!', [], () => 'k3f9q2ab')).toBe('cafe-release-v2-k3f9q2ab');
  expect(workflowId('Hotfix', ['hotfix-k3f9q2ab'], () => parts.shift() ?? '')).toBe(
    'hotfix-m7x1z0cd',
  );
  // A name with no letters to start an id still gets one, and a long one fits the limit.
  expect(workflowId('2025 ✨', [])).toMatch(/^workflow-[a-z0-9]{8}$/);
  expect(workflowId('x'.repeat(60), [])).toHaveLength(40);
  expect(workflowId('Hotfix', [])).not.toBe(workflowId('Hotfix', []));
});

const idShape = /^[a-z][a-z0-9-]{0,39}$/;

it('adds a workflow with the default’s stages, and copies one under a free name', () => {
  const first = addWorkflow(draft());
  const second = addWorkflow({ ...draft(), workflows: first.workflows });

  expect(first.workflows.map(({ name }) => name)).toEqual(['Research only', 'New workflow']);
  expect(first.id).toMatch(/^new-workflow-[a-z0-9]{8}$/);
  expect(second.workflows.at(-1)?.name).toBe('New workflow 2');
  expect(second.id).toMatch(idShape);
  expect(ids(first.workflows[1]?.stages ?? [])).toEqual(ids(draft().stages));

  const copied = duplicateWorkflow(draft(), 0);

  expect(copied.workflows[1]?.name).toBe('Research only copy');
  expect(copied.id).toMatch(/^research-only-copy-[a-z0-9]{8}$/);
  expect(duplicateWorkflow(draft(), undefined).workflows[0]?.name).toBe('Default copy');
  expect(parseWorkflowDraft({ ...draft(), workflows: copied.workflows }).success).toBe(true);
});

it('never gives a new workflow the id of one removed, even under the same name', () => {
  const made = addWorkflow(draft());
  // Removed and saved, then made again under the same name.
  const again = addWorkflow(draft());

  expect(again.workflows.at(-1)?.name).toBe(made.workflows.at(-1)?.name);
  expect(again.id).not.toBe(made.id);
  expect(again.id).toMatch(idShape);
});

it('refuses a name another workflow or the default has, whichever comes first', () => {
  const { workflows } = withHotfix();

  // Research only is first, so the clash is found at Hotfix's place, not the one being renamed.
  expect(renameProblem(workflows, 0, 'hotfix')).toBe('Another workflow has this name.');
  expect(renameProblem(workflows, 1, 'DEFAULT')).toBe('Another workflow has this name.');
  expect(renameProblem(workflows, 1, '  ')).toBe('Name the workflow.');
  expect(renameProblem(workflows, 1, 'Hotfix')).toBeUndefined();
  expect(renameProblem(workflows, 1, 'Urgent fix')).toBeUndefined();
});
