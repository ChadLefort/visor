import { stageLanes } from '@visor/shared/workflow/workflow-config';
import type { WorkflowSettings, WorkflowStage } from '@visor/shared/workflow/workflow-config';

type LaneStage = { enabled: boolean; lane?: 'split' };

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

type Orchestrator = Pick<WorkflowSettings, 'orchestrator'>;

const returnsWith = (
  stage: WorkflowStage,
  saved: WorkflowStage | undefined,
  lane: ReadonlySet<string>,
  earlier: ReadonlySet<string>,
) => {
  const back = (saved?.returnsTo ?? []).filter((id) => lane.has(id) && earlier.has(id));

  if (!saved || back.every((id) => stage.returnsTo.includes(id))) return stage;

  const keep = new Set([...stage.returnsTo, ...back]);

  return {
    ...stage,
    returnsTo: [
      ...saved.returnsTo.filter((id) => keep.has(id)),
      ...stage.returnsTo.filter((id) => !saved.returnsTo.includes(id)),
    ],
  };
};

export const withHiddenLane = (
  stages: WorkflowStage[],
  saved: readonly WorkflowStage[],
  settings: Orchestrator,
): WorkflowStage[] => {
  const hidden = saved.filter((stage) => stage.lane);

  if (settings.orchestrator || !hidden.length || stages.some((stage) => stage.lane)) return stages;

  const next = saved
    .slice(saved.findLastIndex((stage) => stage.lane) + 1)
    .find((stage) => stages.some((other) => other.id === stage.id));

  const at = next ? stages.findIndex((stage) => stage.id === next.id) : stages.length;
  const ids = new Set([...stages, ...hidden].map((stage) => stage.id));

  // A run can't hand back after a stage removed while the lane was hidden.
  const lane = hidden.map(({ handsBackAfter, ...stage }) =>
    handsBackAfter && ids.has(handsBackAfter) ? { ...stage, handsBackAfter } : stage,
  );

  const all = [...stages.slice(0, at), ...lane, ...stages.slice(at)];
  const laneIds = new Set(lane.map((stage) => stage.id));

  return all.map((stage, index) =>
    stage.lane
      ? stage
      : returnsWith(
          stage,
          saved.find((other) => other.id === stage.id),
          laneIds,
          new Set(all.slice(0, index).map((other) => other.id)),
        ),
  );
};
