import { expect, it } from 'bun:test';

import {
  addStage,
  canMove,
  duplicateStage,
  moveStage,
  placeAfter,
  placeStages,
  removeStage,
  returnChoices,
  setHandsBackAfter,
  setReturn,
  setStageKind,
  setStageRule,
  tidyStages,
} from './stage-edits';
import { parseWorkflowDraft } from './workflow-draft';
import { back, draft, forked, ids, named } from './workflow-draft.fixture';
import { workflowFieldError } from './workflow-problems';

it('adds a stage at the end under a free name, and it saves', () => {
  const first = addStage(draft().stages);
  const second = addStage(first.stages);

  // A stage removed and saved can't come back under its old id for work still planned with it.
  expect(first.id).toMatch(/^stage-[a-z0-9]{8}$/);
  expect(second.id).not.toBe(first.id);
  expect(second.stages.at(-1)?.name).toBe('New stage 2');
  expect(parseWorkflowDraft({ ...draft(), stages: second.stages }).success).toBe(true);
});

it('removes a stage, and from where other stages go back to', () => {
  const stages = removeStage(draft().stages, 'validate');

  expect(ids(stages)).not.toContain('validate');
  expect(back(stages, 'review')).toEqual(['implement']);
  expect(back(stages, 'babysit')).toEqual(['implement', 'review', 'publish']);
  expect(parseWorkflowDraft({ ...draft(), stages }).success).toBe(true);
});

it('moves a stage, dropping where stages went back to that is no longer earlier', () => {
  const stages = moveStage(draft().stages, 'review', -1);

  expect(ids(stages).slice(3, 6)).toEqual(['implement', 'review', 'validate']);
  expect(back(stages, 'review')).toEqual(['implement']);
  expect(back(stages, 'validate')).toEqual(['implement']);
  expect(parseWorkflowDraft({ ...draft(), stages }).success).toBe(true);

  // Past either end it stays where it is.
  expect(ids(moveStage(draft().stages, 'research', -1))).toEqual(ids(draft().stages));
  expect(ids(moveStage(draft().stages, 'babysit', 1))).toEqual(ids(draft().stages));
});

it('duplicates a stage after itself, under a name and id of its own', () => {
  const copied = duplicateStage(draft().stages, 'review');

  expect(copied.id).toMatch(/^stage-[a-z0-9]{8}$/);
  expect(ids(copied.stages).slice(5, 7)).toEqual(['review', copied.id]);
  expect(copied.stages[6]).toMatchObject({
    name: 'Review copy',
    returnsTo: ['implement', 'validate'],
  });
  expect(duplicateStage(copied.stages, 'review').stages[6]?.name).toBe('Review copy 2');
  expect(parseWorkflowDraft({ ...draft(), stages: copied.stages }).success).toBe(true);

  // A copy doesn't take the original's place on the canvas, so it never sits on top of it.
  const placed = placeStages(draft().stages, new Map([['review', { x: 40, y: 80 }]]));

  expect(duplicateStage(placed, 'review').stages[6]?.position).toBeUndefined();
});

it('puts a stage straight after another, as the canvas draws a next line to it', () => {
  const later = placeAfter(draft().stages, 'review', 'implement');

  expect(ids(later).slice(3, 6)).toEqual(['implement', 'review', 'validate']);
  // Validate now runs after review, so review can't go back to it.
  expect(back(later, 'review')).toEqual(['implement']);
  expect(parseWorkflowDraft({ ...draft(), stages: later }).success).toBe(true);

  const earlier = placeAfter(draft().stages, 'research', 'babysit');

  expect(ids(earlier).at(-1)).toBe('research');
  expect(ids(placeAfter(draft().stages, 'review', 'gone'))).toEqual(ids(draft().stages));
});

it('adds and removes where a stage goes back to, only to earlier stages that change files', () => {
  const added = setReturn(draft().stages, 'validate', 'reproduce', true);

  expect(back(added, 'validate')).toEqual(['reproduce', 'implement']);
  expect(back(setReturn(added, 'validate', 'implement', false), 'validate')).toEqual(['reproduce']);
  // Read-only and later stages aren't somewhere it can go back to.
  expect(back(setReturn(draft().stages, 'validate', 'branch', true), 'validate')).toEqual([
    'implement',
  ]);
  expect(back(setReturn(draft().stages, 'validate', 'publish', true), 'validate')).toEqual([
    'implement',
  ]);
});

it('keeps canvas places as whole numbers in range, and Tidy up clears them all', () => {
  const placed = placeStages(
    draft().stages,
    new Map([
      ['research', { x: 10.6, y: -3.2 }],
      ['babysit', { x: 250_000, y: -250_000 }],
    ]),
  );

  expect(placed[0]?.position).toEqual({ x: 11, y: -3 });
  expect(placed[7]?.position).toEqual({ x: 100_000, y: -100_000 });
  expect(placed[1]?.position).toBeUndefined();
  expect(parseWorkflowDraft({ ...draft(), stages: placed }).success).toBe(true);
  expect(tidyStages(placed).some((stage) => 'position' in stage)).toBe(false);
});

it('a stage made read-only stops being somewhere others go back to', () => {
  const stages = setStageRule(draft().stages, 'implement', 'readOnly', true);

  expect(back(stages, 'review')).toEqual(['validate']);
  expect(ids(returnChoices(stages, 5))).toEqual(['reproduce', 'validate']);
});

it('keeps the split lane together: its stages move only inside it, others past all of it', () => {
  const { stages } = forked();

  expect(ids(moveStage(stages, 'run', 1)).slice(4, 7)).toEqual(['split', 'combine', 'run']);
  // A lane stage stops at the lane's ends.
  expect(canMove(stages, 'split', -1)).toBe(false);
  expect(canMove(stages, 'combine', 1)).toBe(false);
  expect(ids(moveStage(stages, 'combine', 1))).toEqual(ids(stages));
  // Implement moves later past the whole lane, and validate earlier past it, never into it.
  expect(ids(moveStage(stages, 'implement', 1)).slice(3, 7)).toEqual([
    'split',
    'run',
    'combine',
    'implement',
  ]);
  expect(ids(moveStage(stages, 'validate', -1)).slice(3, 8)).toEqual([
    'implement',
    'validate',
    'split',
    'run',
    'combine',
  ]);
  // Drawing the next line can't take a stage into the lane or one out of it.
  expect(ids(placeAfter(stages, 'review', 'split'))).toEqual(ids(stages));
  expect(ids(placeAfter(stages, 'combine', 'implement'))).toEqual(ids(stages));
  expect(ids(placeAfter(stages, 'review', 'combine')).slice(6, 8)).toEqual(['combine', 'review']);
  expect(ids(placeAfter(stages, 'split', 'run')).slice(4, 6)).toEqual(['run', 'split']);
});

it('keeps the split lane’s stages: none is removed or copied', () => {
  const { stages } = forked();

  expect(ids(removeStage(stages, 'run'))).toEqual(ids(stages));
  expect(ids(duplicateStage(stages, 'split').stages)).toEqual(ids(stages));

  // Removing the stage a run hands back after leaves it handing back by default.
  const removed = removeStage(stages, 'validate');

  expect(named(stages, 'run')?.handsBackAfter).toBe('validate');
  expect(named(removed, 'run')).not.toHaveProperty('handsBackAfter');
});

it('changes what a lane stage does, and only one that starts runs hands back', () => {
  const { stages } = forked();
  const handing = setHandsBackAfter(stages, 'run', 'implement');

  expect(named(handing, 'run')?.handsBackAfter).toBe('implement');
  expect(named(setHandsBackAfter(handing, 'run', undefined), 'run')).not.toHaveProperty(
    'handsBackAfter',
  );

  const work = setStageKind(handing, 'run', undefined);

  expect(named(work, 'run')).not.toHaveProperty('kind');
  expect(named(work, 'run')).not.toHaveProperty('handsBackAfter');
  // A lane without its runs stage says so on the lane.
  expect(workflowFieldError({ ...forked(), stages: work }, 'stages[4].lane')).toBe(
    'The split lane needs a stage that waits for Start and one that starts runs.',
  );

  const twice = { ...forked(), stages: setStageKind(stages, 'combine', 'split') };

  expect(workflowFieldError(twice, 'stages[6].kind')).toBe('Another stage already does this.');
});
