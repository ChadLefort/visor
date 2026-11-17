import { stageLanes } from '@visor/shared/workflow-config';

type LaneStage = { enabled: boolean; lane?: 'split' };

/**
 * Where a workflow forks, when it has a split lane: the stage it forks after, the stages of each
 * lane by their place in the workflow, and the stage the lanes rejoin at, if any comes after.
 */
export type StageFork = {
  first: number;
  here: number[];
  split: number[];
  rejoin: number | undefined;
};

export const stageFork = (stages: readonly LaneStage[]): StageFork | undefined => {
  const lanes = stageLanes(stages);
  const split = lanes.flatMap((lane, index) => (lane === 'split' ? [index] : []));
  const last = split.at(-1);

  if (last === undefined) return undefined;

  return {
    first: stages.findIndex((stage) => stage.enabled),
    here: lanes.flatMap((lane, index) => (lane === 'here' ? [index] : [])),
    split,
    rejoin: last + 1 < stages.length ? last + 1 : undefined,
  };
};

/**
 * Each stage's number, its step through the workflow. Both lanes count on from the stage they fork
 * after, and the stages after them count on from the longer one.
 */
export const stageSteps = (stages: readonly LaneStage[]): number[] => {
  const fork = stageFork(stages);

  if (!fork) return stages.map((_, index) => index + 1);

  const { first, here, split } = fork;
  const after = first + 1 + Math.max(here.length, split.length);
  const last = split.at(-1) ?? first;

  return stages.map((_, index) => {
    const inHere = here.indexOf(index);
    const inSplit = split.indexOf(index);

    if (inHere !== -1) return first + 2 + inHere;

    if (inSplit !== -1) return first + 2 + inSplit;

    return index <= first ? index + 1 : after + index - last;
  });
};
