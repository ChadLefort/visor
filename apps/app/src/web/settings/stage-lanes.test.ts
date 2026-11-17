import { expect, it } from 'bun:test';

import {
  DEFAULT_WORKFLOW,
  RESEARCH_ONLY_WORKFLOW,
  withSplitLane,
} from '@visor/shared/workflow-config';

import { stageFork, stageSteps } from './stage-lanes';

const forked = () => withSplitLane(DEFAULT_WORKFLOW.stages);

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
