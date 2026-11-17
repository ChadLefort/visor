import { expect, it } from 'bun:test';

import { returnChoices, setStageRule } from './stage-edits';
import { stageTags } from './stage-tags';
import type { StageDraft } from './workflow-draft';
import { back, draft, forked, ids } from './workflow-draft.fixture';

it('tags each stage with its rules, and the first that can change files with the worktree', () => {
  const tags = (stages: readonly StageDraft[], index: number) =>
    stageTags(stages, index).map((tag) => tag.label);

  const stages = draft().stages;

  expect(tags(stages, 0)).toEqual(['Read-only']);
  expect(tags(stages, 2)).toEqual(['Can skip', 'Worktree']);
  expect(tags(stages, 6)).toEqual(['Needs PR', 'Jira']);

  const changed = setStageRule(stages, 'reproduce', 'enabled', false).map((stage) =>
    stage.id === 'validate' ? { ...stage, commands: 'bun test\nbun run lint' } : stage,
  );

  expect(tags(changed, 2)).toEqual(['Off', 'Can skip']);
  expect(tags(changed, 3)).toEqual(['Worktree']);
  expect(tags(changed, 4)).toEqual(['2 checks']);
});

it('tags what lane stages do, can go back to the read-only Run, and finds each lane’s worktree', () => {
  const { stages } = forked();
  const tags = (index: number) => stageTags(stages, index).map((tag) => tag.label);

  expect(tags(4)).toEqual(['Waits for Start', 'Read-only']);
  expect(tags(5)).toContain('Starts runs');
  // Reproduce makes the worktree working here, Combine when split.
  expect(tags(2)).toContain('Worktree');
  expect(tags(6)).toContain('Worktree');
  expect(ids(returnChoices(stages, 7))).toContain('run');
  // A rule change keeps Validate's ways back to Run and Combine.
  expect(back(setStageRule(stages, 'review', 'skippable', true), 'validate')).toEqual([
    'implement',
    'run',
    'combine',
  ]);
});
