import { expect, it } from 'bun:test';

import {
  DEFAULT_WORKFLOW,
  effectiveStages,
  RESEARCH_ONLY_WORKFLOW,
  withSplitLane,
} from '@visor/shared/workflow-config';

import { settingsFixture } from './fixtures.test-utils';
import {
  addWorkflow,
  duplicateWorkflow,
  parseWorkflowDraft,
  savingProblem,
  withHiddenLane,
  withWorkflows,
  workflowDraft,
} from './workflow-draft';
import { draft, forked, ids, named, withHotfix } from './workflow-draft.fixture';
import { workflowProblem } from './workflow-problems';

const saving = (edited: ReturnType<typeof draft>) => {
  const parsed = parseWorkflowDraft(edited);

  if (!parsed.data) throw new Error(workflowProblem(edited, draft()));

  return parsed.data;
};

it('leaves the workflows beside the default unset until they change, so the shipped ones follow', () => {
  const settings = settingsFixture.settings;
  const untouched = withWorkflows(settings, saving({ ...draft(), draft: true }));

  expect(untouched).not.toHaveProperty('workflows');
  expect(untouched.workflow.pullRequests.draft).toBe(true);
  expect(withWorkflows(settings, saving(withHotfix())).workflows?.map(({ id }) => id)).toEqual([
    'research-only',
    'hotfix',
  ]);
  // Once the owner has their own, they stay theirs, even when they match the shipped ones again.
  expect(
    withWorkflows({ ...settings, workflows: [RESEARCH_ONLY_WORKFLOW] }, saving(draft())).workflows,
  ).toEqual([RESEARCH_ONLY_WORKFLOW]);
});

it('sends a Jira key whose workflow is removed back to the default, and keeps the rest', () => {
  const before = withWorkflows(settingsFixture.settings, saving(withHotfix()));
  const settings = { ...before, jiraWorkflows: { TEST: 'hotfix', OPS: 'research-only' } };

  // The draft without Hotfix, as Remove leaves it.
  expect(withWorkflows(settings, saving(draft())).jiraWorkflows).toEqual({
    OPS: 'research-only',
  });
  expect(withWorkflows(settings, saving({ ...draft(), workflows: [] }))).not.toHaveProperty(
    'jiraWorkflows',
  );
  // Nothing removed leaves the setting as it was.
  expect(withWorkflows(settings, saving(withHotfix())).jiraWorkflows).toBe(settings.jiraWorkflows);
  expect(withWorkflows(settingsFixture.settings, saving(draft()))).not.toHaveProperty(
    'jiraWorkflows',
  );
});

it('starts from the stages as work follows them, so Orchestrator alone is no edit', () => {
  const on = forked();

  expect(ids(on.stages).slice(3, 8)).toEqual(['implement', 'split', 'run', 'combine', 'validate']);
  expect(ids(on.workflows[0]?.stages ?? [])).toEqual(['research', 'split', 'run', 'report']);
  expect(workflowProblem(on, forked())).toBe('Change the workflow.');
  expect(parseWorkflowDraft(on).success).toBe(true);
});

it('with Orchestrator on, an untouched workflow beside the default stays the shipped one', () => {
  const settings = { ...settingsFixture.settings, orchestrator: true };
  const edited = { ...forked(), draft: true };
  const saved = withWorkflows(settings, saving(edited));

  expect(saved).not.toHaveProperty('workflows');
  // Saving writes what shows: Visor's lane becomes the default's own.
  expect(ids(saved.workflow.stages)).toEqual(ids(forked().stages));
});

it('with Orchestrator off, saving keeps a split lane the owner has, and checks it as it saves', () => {
  const lane = forked().stages.map(({ commands, ...stage }) => ({ ...stage, commands: [] }));
  const settings = { ...settingsFixture.settings, workflow: { ...DEFAULT_WORKFLOW, stages: lane } };
  const off = workflowDraft(settings);

  expect(ids(off.stages)).toEqual(ids(DEFAULT_WORKFLOW.stages));

  const saved = withWorkflows(settings, saving({ ...off, draft: true }));

  expect(saved.workflow.stages).toEqual(lane);
  expect(savingProblem({ ...off, draft: true }, settings)).toBeUndefined();

  // A stage named as one of the hidden lane's is fine to see, but not to save beside it.
  const clash = off.stages.map((stage) =>
    stage.id === 'review' ? { ...stage, name: 'Run' } : stage,
  );

  expect(workflowProblem({ ...off, stages: clash }, off)).toBeUndefined();
  expect(savingProblem({ ...off, stages: clash }, settings)).toBe(
    'With the split lane Orchestrator hides put back: Another stage has this name.',
  );
});

// The default's saved stages with Visor's split lane in them.
const savedLane = () => withSplitLane(DEFAULT_WORKFLOW.stages);

it('puts a hidden lane back where it was when the stages save, with the ways back to it', () => {
  const saved = savedLane();
  const shown = effectiveStages(saved, { orchestrator: false });

  expect(withHiddenLane(shown, saved, { orchestrator: false })).toEqual(saved);

  // With the stage after it gone, it goes before the next one still there, or at the end.
  const noValidate = shown.filter((stage) => stage.id !== 'validate');
  const back = withHiddenLane(noValidate, saved, { orchestrator: false });

  expect(ids(back).slice(3, 8)).toEqual(['implement', 'split', 'run', 'combine', 'review']);
  // Its run can't hand back after the stage that's gone.
  expect(named(back, 'run')?.handsBackAfter).toBeUndefined();

  const end = withHiddenLane(shown.slice(0, 4), saved, { orchestrator: false });

  expect(ids(end).slice(-3)).toEqual(['split', 'run', 'combine']);
  // On, or with no lane saved, what shows is what saves.
  expect(withHiddenLane(saved, saved, { orchestrator: true })).toBe(saved);
  expect(withHiddenLane(shown, DEFAULT_WORKFLOW.stages, { orchestrator: false })).toBe(shown);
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
