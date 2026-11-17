import { fallbackStageName, type StageLane, stageLanes } from '@visor/shared/workflow-config';

import { lines, type StageDraft } from './workflow-draft';

export type StageTag = { label: string; kind?: 'worktree' };

const KIND_TAGS = { split: 'Waits for Start', runs: 'Starts runs' } as const;

// The rules a stage's tags show, in the order they show.
const RULE_TAGS = [
  ['readOnly', 'Read-only'],
  ['skippable', 'Can skip'],
  ['requiresPullRequest', 'Needs PR'],
  ['movesJira', 'Jira'],
] as const;

/**
 * Whether the stage is where the worktree is made: the first that can change files on the way
 * through the fork its lane is on, or either way for a stage that runs both ways.
 */
export const makesWorktree = (stages: readonly StageDraft[], index: number) => {
  const stage = stages[index];
  const lanes = stageLanes(stages);
  const ways: StageLane[] = lanes[index] ? [lanes[index]] : ['here', 'split'];

  return ways.some(
    (way) =>
      stages.find((each, at) => (lanes[at] ?? way) === way && each.enabled && !each.readOnly) ===
      stage,
  );
};

/** The short tags the stage list shows for a stage's rules. */
export const stageTags = (stages: readonly StageDraft[], index: number): StageTag[] => {
  const stage = stages[index];

  if (!stage) return [];

  const checks = lines(stage.commands).length;

  const labels = [
    stage.kind && KIND_TAGS[stage.kind],
    !stage.enabled && 'Off',
    ...RULE_TAGS.map(([rule, label]) => stage[rule] && label),
    checks > 0 && (checks === 1 ? '1 check' : `${checks} checks`),
  ];

  return [
    ...labels.flatMap((label) => (label ? [{ label }] : [])),
    ...(makesWorktree(stages, index) ? [{ label: 'Worktree', kind: 'worktree' as const }] : []),
  ];
};

/** What the stage list calls a stage, even one the owner hasn't named yet. */
export const stageLabel = (stage: StageDraft) => stage.name.trim() || fallbackStageName(stage.id);
