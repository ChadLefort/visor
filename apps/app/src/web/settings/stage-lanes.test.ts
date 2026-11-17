import { expect, it } from 'bun:test';

import {
  DEFAULT_WORKFLOW,
  effectiveStages,
  RESEARCH_ONLY_WORKFLOW,
  withSplitLane,
  type WorkflowStage,
} from '@visor/shared/workflow-config';

import { stageFork, stageSteps } from './stage-lanes';
import { withHiddenLane } from './workflow-draft';

const forked = () => withSplitLane(DEFAULT_WORKFLOW.stages);
const ids = (stages: readonly { id: string }[]) => stages.map((stage) => stage.id);
const named = (stages: readonly WorkflowStage[], id: string) => stages.find((s) => s.id === id);

it('forks after the first stage and numbers both lanes on from it', () => {
  const stages = forked();

  expect(stageFork(stages)).toEqual({ first: 0, here: [1, 2, 3], split: [4, 5, 6], rejoin: 7 });
  expect(stageSteps(stages)).toEqual([1, 2, 3, 4, 2, 3, 4, 5, 6, 7, 8]);
  // A workflow with no split lane counts straight on.
  expect(stageFork(DEFAULT_WORKFLOW.stages)).toBeUndefined();
  expect(stageSteps(DEFAULT_WORKFLOW.stages)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

  // A workflow that changes no files gets its lane at the end, with nothing to rejoin at.
  const report = withSplitLane(RESEARCH_ONLY_WORKFLOW.stages);

  expect(stageFork(report)).toEqual({ first: 0, here: [], split: [1, 2, 3], rejoin: undefined });
  expect(stageSteps(report)).toEqual([1, 2, 3, 4]);
});

it('puts a hidden lane back where it was when the stages save, with the ways back to it', () => {
  const saved = forked();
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
