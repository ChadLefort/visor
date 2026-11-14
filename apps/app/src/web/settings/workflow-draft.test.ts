import { expect, it } from 'bun:test';

import { DEFAULT_WORKFLOW, WorkflowConfigSchema } from '@visor/shared/workflow-config';

import {
  addStage,
  duplicateStage,
  moveStage,
  newStageId,
  parseWorkflowDraft,
  placeAfter,
  placeStages,
  readWorkflowFile,
  removeStage,
  returnChoices,
  setReturn,
  setStageRule,
  type StageDraft,
  stageTags,
  tidyStages,
  workflowDraft,
  workflowFieldError,
  workflowFile,
  workflowProblem,
} from './workflow-draft';

const draft = () => workflowDraft(DEFAULT_WORKFLOW);
const ids = (stages: readonly StageDraft[]) => stages.map((stage) => stage.id);

const back = (stages: readonly StageDraft[], id: string) =>
  stages.find((stage) => stage.id === id)?.returnsTo;

it('names a field a workflow file leaves out or gets wrong, in plain words', () => {
  const [research, ...rest] = DEFAULT_WORKFLOW.stages;
  const { instructions: _left, ...noInstructions } = research ?? {};

  expect(
    readWorkflowFile(JSON.stringify({ ...DEFAULT_WORKFLOW, stages: [noInstructions, ...rest] })),
  ).toEqual({ error: "That file isn't a Visor workflow. It has no Research instructions." });
  expect(
    readWorkflowFile(JSON.stringify({ ...DEFAULT_WORKFLOW, pullRequests: { draft: 'yes' } })),
  ).toEqual({
    error:
      "That file isn't a Visor workflow. Open pull requests as drafts should be true or false.",
  });
  expect(
    readWorkflowFile(
      JSON.stringify({
        ...DEFAULT_WORKFLOW,
        stages: DEFAULT_WORKFLOW.stages.map((stage) =>
          stage.id === 'review' ? { ...stage, name: 'Validate' } : stage,
        ),
      }),
    ),
  ).toEqual({
    error: "That file isn't a Visor workflow. Validate name: Another stage has this name.",
  });
});

it('reads only the workflow format with a list of stages', () => {
  const fixed = {
    instructions: { research: 'Read it.' },
    skippedStages: [],
    validateCommands: [],
    jira: { moveStages: [], moveTo: [] },
    pullRequests: { draft: false },
  };

  const read = readWorkflowFile(JSON.stringify(fixed));

  expect('error' in read && read.error).toStartWith("That file isn't a Visor workflow.");
});

it('says which list repeats a status, and what to do', () => {
  const repeated = { ...draft(), moveTo: ['In Review', 'In Review'] };

  expect(workflowProblem(repeated, draft())).toBe(
    'Statuses tickets can move to: List each status once.',
  );
});

it('marks the stage field a problem is about, by the name the form gives it', () => {
  const stages = draft().stages.map((stage) =>
    stage.id === 'review' ? { ...stage, name: 'validate' } : stage,
  );

  expect(workflowFieldError({ ...draft(), stages }, 'stages[5].name')).toBe(
    'Another stage has this name.',
  );
  expect(workflowFieldError({ ...draft(), stages }, 'stages[4].name')).toBeUndefined();

  const off = draft().stages.map((stage) => ({ ...stage, enabled: false }));

  expect(workflowFieldError({ ...draft(), stages: off }, 'stages')).toBe(
    'Turn on at least one stage.',
  );
});

it('exports the form as a file Import reads back', () => {
  const edited = { ...draft(), moveTo: ['In Review'], draft: true };
  const [first, ...rest] = edited.stages;

  if (!first) throw new Error('No first stage.');

  edited.stages = [{ ...first, commands: 'bun run check\n\n  bun test ' }, ...rest];

  const read = readWorkflowFile(workflowFile(edited));

  expect(read).toEqual({ workflow: WorkflowConfigSchema.parse(parseWorkflowDraft(edited).data) });
  expect('workflow' in read && read.workflow.stages[0]?.commands).toEqual([
    'bun run check',
    'bun test',
  ]);
  expect(readWorkflowFile(workflowFile(draft()))).toEqual({ workflow: DEFAULT_WORKFLOW });
});

it('gives a new stage an id of its own, never one made from its name', () => {
  const parts = ['taken000', 'k3x9q2ab'];
  const id = newStageId(['stage-taken000'], () => parts.shift() ?? '');

  expect(id).toBe('stage-k3x9q2ab');
  expect(newStageId([])).toMatch(/^stage-[a-z0-9]{8}$/);
});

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
