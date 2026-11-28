import { expect, it } from 'bun:test';

import {
  DEFAULT_WORKFLOW,
  RESEARCH_ONLY_WORKFLOW,
  WorkflowConfigSchema,
} from '@visor/shared/workflow-config';

import { settingsFixture } from './fixtures.test-utils';
import {
  addStage,
  addWorkflow,
  canMove,
  duplicateStage,
  duplicateWorkflow,
  moveStage,
  newStageId,
  parseWorkflowDraft,
  placeAfter,
  placeStages,
  readWorkflowFile,
  removeStage,
  renameProblem,
  returnChoices,
  savingProblem,
  setHandsBackAfter,
  setReturn,
  setStageCouncil,
  setStageKind,
  setStageRule,
  type StageDraft,
  stageTags,
  tidyStages,
  withWorkflows,
  workflowDraft,
  workflowFieldError,
  workflowFile,
  workflowId,
  workflowProblem,
} from './workflow-draft';

const draft = () => workflowDraft({ workflow: DEFAULT_WORKFLOW });
const ids = (stages: readonly { id: string }[]) => stages.map((stage) => stage.id);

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

  edited.stages = [
    { ...first, commands: 'bun run check\n\n  bun test ', council: 'co-review' },
    ...rest,
  ];

  const read = readWorkflowFile(workflowFile(edited));

  expect(read).toEqual({
    workflow: WorkflowConfigSchema.parse(parseWorkflowDraft(edited).data?.workflow),
  });
  expect('workflow' in read && read.workflow.stages[0]?.commands).toEqual([
    'bun run check',
    'bun test',
  ]);
  expect('workflow' in read && read.workflow.stages[0]?.council).toBe('co-review');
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

  const approved = setStageRule(stages, 'publish', 'requiresApproval', true);

  expect(tags(approved, 6)).toEqual(['Approval', 'Needs PR', 'Jira']);

  const unapproved = setStageRule(approved, 'publish', 'requiresApproval', false);

  expect(unapproved[6]).not.toHaveProperty('requiresApproval');
  expect(tags(unapproved, 6)).toEqual(['Needs PR', 'Jira']);

  const changed = setStageRule(stages, 'reproduce', 'enabled', false).map((stage) =>
    stage.id === 'validate' ? { ...stage, commands: 'bun test\nbun run lint' } : stage,
  );

  expect(tags(changed, 2)).toEqual(['Off', 'Can skip']);
  expect(tags(changed, 3)).toEqual(['Worktree']);
  expect(tags(changed, 4)).toEqual(['2 checks']);

  const council = setStageCouncil(changed, 'validate', 'co-review');

  expect(tags(council, 4)).toEqual(['Council', '2 checks']);
  expect(setStageCouncil(council, 'validate', undefined)[4]).not.toHaveProperty('council');
});

// The draft with a workflow of the owner's own beside the default, named Hotfix.
const withHotfix = () => {
  const added = addWorkflow(draft());

  return {
    ...draft(),
    workflows: added.workflows.map((workflow) =>
      workflow.id === added.id ? { ...workflow, id: 'hotfix', name: 'Hotfix' } : workflow,
    ),
  };
};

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

it('names the workflow a problem is in, and marks its field', () => {
  const hotfix = withHotfix();

  const broken = {
    ...hotfix,
    workflows: hotfix.workflows.map((workflow) =>
      workflow.id === 'hotfix'
        ? {
            ...workflow,
            stages: workflow.stages.map((stage, index) =>
              index === 0 ? { ...stage, skippable: true } : stage,
            ),
          }
        : workflow,
    ),
  };

  expect(workflowFieldError(broken, 'workflows[1].stages[0].skippable')).toStartWith(
    'The first stage that runs plans the work',
  );
  expect(workflowFieldError(broken, 'stages[0].skippable')).toBeUndefined();
  expect(workflowProblem(broken, draft())).toStartWith(
    'Research "The first stage can leave it out" in Hotfix: The first stage',
  );

  const taken = {
    ...hotfix,
    workflows: hotfix.workflows.map((workflow) => ({ ...workflow, name: 'Hotfix' })),
  };

  expect(workflowFieldError(taken, 'workflows[1].name')).toBe('Another workflow has this name.');
  expect(workflowProblem(taken, draft())).toBe('Hotfix name: Another workflow has this name.');
});

it('exports a workflow beside the default as a whole workflow, under the default’s rules', () => {
  const edited = { ...draft(), moveTo: ['In Review'], draft: true };
  const read = readWorkflowFile(workflowFile(edited, 0));

  expect(read).toEqual({
    workflow: {
      stages: RESEARCH_ONLY_WORKFLOW.stages,
      jira: { moveTo: ['In Review'] },
      pullRequests: { draft: true },
    },
  });
});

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

// The default's stages with Visor's split lane, as Settings shows them with Orchestrator on.
const forked = () => workflowDraft({ workflow: DEFAULT_WORKFLOW, orchestrator: true });
const named = (stages: readonly StageDraft[], id: string) => stages.find((s) => s.id === id);

it('starts from the stages as work follows them, so Orchestrator alone is no edit', () => {
  const on = forked();

  expect(ids(on.stages).slice(3, 8)).toEqual(['implement', 'split', 'run', 'combine', 'validate']);
  expect(ids(on.workflows[0]?.stages ?? [])).toEqual(['research', 'split', 'run', 'report']);
  expect(workflowProblem(on, forked())).toBe('Change the workflow.');
  expect(parseWorkflowDraft(on).success).toBe(true);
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

  // Only the work runs a council, so waiting for Start or starting runs drops one.
  const reviewed = setStageCouncil(stages, 'run', 'co-review');

  expect(named(setStageKind(reviewed, 'run', undefined), 'run')?.council).toBe('co-review');
  expect(named(setStageKind(reviewed, 'run', 'split'), 'run')).not.toHaveProperty('council');

  const twice = { ...forked(), stages: setStageKind(stages, 'combine', 'split') };

  expect(workflowFieldError(twice, 'stages[6].kind')).toBe('Another stage already does this.');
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
