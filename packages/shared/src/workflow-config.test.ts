import { expect, test } from 'bun:test';

import { settingsDefaults } from './settings';
import {
  DEFAULT_WORKFLOW,
  enabledStages,
  fallbackStageName,
  firstStage,
  STAGE_LIMIT,
  stageOutline,
  WORKFLOW_SIZE_LIMIT,
  type WorkflowConfig,
  WorkflowConfigSchema,
  type WorkflowStage,
  worktreeStages,
} from './workflow-config';

const ids = (stages: readonly { id: string }[]) => stages.map((stage) => stage.id);

const stageAt = (id: string) => {
  const stage = DEFAULT_WORKFLOW.stages.find((each) => each.id === id);

  if (!stage) throw new Error(`No ${id} stage.`);

  return stage;
};

// The default workflow with some stages changed by id.
const changed = (changes: Record<string, Partial<WorkflowStage>>): WorkflowConfig => ({
  ...DEFAULT_WORKFLOW,
  stages: DEFAULT_WORKFLOW.stages.map((stage) => ({ ...stage, ...changes[stage.id] })),
});

const parse = (workflow: unknown) => WorkflowConfigSchema.safeParse(workflow);

// The first problem, with where it is, as the Settings form reads it.
const problem = (workflow: unknown) => {
  const issue = parse(workflow).error?.issues[0];

  return issue && { path: issue.path, message: issue.message };
};

test('the default workflow is valid, is what settings start with, and is the fixed pipeline it replaced', () => {
  expect(WorkflowConfigSchema.parse(DEFAULT_WORKFLOW)).toEqual(DEFAULT_WORKFLOW);
  expect(settingsDefaults().workflow).toEqual(DEFAULT_WORKFLOW);
  expect(ids(DEFAULT_WORKFLOW.stages)).toEqual([
    'research',
    'branch',
    'reproduce',
    'implement',
    'validate',
    'review',
    'publish',
    'babysit',
  ]);
  expect(DEFAULT_WORKFLOW.stages.map((stage) => stage.name)).toEqual([
    'Research',
    'Branch',
    'Reproduce',
    'Implement',
    'Validate',
    'Review',
    'Publish',
    'Babysit',
  ]);

  const flagged = (rule: keyof WorkflowStage) =>
    DEFAULT_WORKFLOW.stages.filter((stage) => stage[rule] === true).map((stage) => stage.id);

  expect(flagged('readOnly')).toEqual(['research', 'branch']);
  expect(flagged('skippable')).toEqual(['reproduce']);
  expect(flagged('requiresPullRequest')).toEqual(['publish']);
  expect(flagged('movesJira')).toEqual(['publish', 'babysit']);
  expect(flagged('enabled')).toEqual(ids(DEFAULT_WORKFLOW.stages));
  expect(DEFAULT_WORKFLOW.stages.every((stage) => stage.commands.length === 0)).toBe(true);
  expect(DEFAULT_WORKFLOW.stages.map((stage) => stage.returnsTo)).toEqual([
    [],
    [],
    [],
    [],
    ['implement'],
    ['implement', 'validate'],
    ['implement', 'validate', 'review'],
    ['implement', 'validate', 'review', 'publish'],
  ]);
});

test('a stage id is a slug, and names stay short and on one line', () => {
  const at = (change: Partial<WorkflowStage>) => problem(changed({ review: change }));

  // Babysit goes back to review by id, so a stage renamed under it is checked from there.
  for (const id of ['code-review', 'r2', 'a'.repeat(40)])
    expect(at({ id })?.path, id).toEqual(['stages', 6, 'returnsTo']);

  for (const id of ['Review', '2nd', '-review', 'code_review', 'a'.repeat(41), ''])
    expect(at({ id })?.path, id).toEqual(['stages', 5, 'id']);

  expect(at({ name: '  Code review ' })).toBeUndefined();
  expect(parse(changed({ review: { name: '  Code review ' } })).data?.stages[5]?.name).toBe(
    'Code review',
  );
  expect(at({ name: ' ' })).toEqual({ path: ['stages', 5, 'name'], message: 'Name the stage.' });
  expect(at({ name: 'Two\nlines' })?.message).toBe('Write the name on one line.');
  expect(at({ name: 'x'.repeat(41) })?.message).toBe('Write up to 40 characters.');
});

test('ids are unique and names are unique ignoring case', () => {
  expect(problem(changed({ review: { id: 'validate', returnsTo: [] } }))).toEqual({
    path: ['stages', 5, 'id'],
    message: 'Give each stage its own id.',
  });
  expect(problem(changed({ review: { name: 'VALIDATE' } }))).toEqual({
    path: ['stages', 5, 'name'],
    message: 'Another stage has this name.',
  });
});

test('at least one stage runs, and the first that runs plans the work, so it can’t be left out', () => {
  const off = Object.fromEntries(
    DEFAULT_WORKFLOW.stages.map((stage) => [stage.id, { enabled: false }]),
  );

  expect(problem(changed(off))).toEqual({
    path: ['stages'],
    message: 'Turn on at least one stage.',
  });
  expect(problem({ ...DEFAULT_WORKFLOW, stages: [] })?.message).toBe('Add a stage.');

  expect(problem(changed({ research: { skippable: true } }))?.path).toEqual([
    'stages',
    0,
    'skippable',
  ]);
  // With research and branch off, reproduce runs first, and it may not be left out.
  expect(
    problem(changed({ research: { enabled: false }, branch: { enabled: false } }))?.path,
  ).toEqual(['stages', 2, 'skippable']);
  expect(
    problem(
      changed({
        research: { enabled: false },
        branch: { enabled: false },
        reproduce: { skippable: false },
      }),
    ),
  ).toBeUndefined();
});

test('a stage goes back only to earlier stages that can change files, each once', () => {
  expect(problem(changed({ review: { returnsTo: ['implement', 'implement'] } }))).toEqual({
    path: ['stages', 5, 'returnsTo'],
    message: 'List each stage once.',
  });

  for (const returnsTo of [['publish'], ['review'], ['branch'], ['nowhere']])
    expect(problem(changed({ review: { returnsTo } })), returnsTo[0]).toEqual({
      path: ['stages', 5, 'returnsTo'],
      message: 'A stage can only go back to an earlier stage that can change files.',
    });

  expect(problem(changed({ review: { returnsTo: ['reproduce'] } }))).toBeUndefined();
});

test('a stage that needs a pull request can change files', () => {
  expect(problem(changed({ publish: { readOnly: true, returnsTo: [] } }))).toEqual({
    path: ['stages', 6, 'requiresPullRequest'],
    message: 'A read-only stage can’t open a pull request.',
  });
});

test('a read-only stage moves no Jira ticket, since the guard would refuse the move', () => {
  expect(problem(changed({ babysit: { readOnly: true } }))).toEqual({
    path: ['stages', 7, 'movesJira'],
    message: 'A read-only stage can’t move Jira tickets.',
  });
});

test('a read-only stage may come after one that changes files', () => {
  expect(
    parse({
      ...DEFAULT_WORKFLOW,
      stages: [
        ...DEFAULT_WORKFLOW.stages,
        { ...stageAt('research'), id: 'report', name: 'Report' },
      ],
    }).success,
  ).toBe(true);
});

test('instructions keep lines and commands stay on one line', () => {
  expect(problem(changed({ review: { instructions: 'One.\n\n\tTwo.' } }))).toBeUndefined();
  expect(problem(changed({ review: { instructions: 'Bell \u0007' } }))?.message).toBe(
    'Remove control characters.',
  );
  expect(
    parse(changed({ validate: { commands: ['  bun test  '] } })).data?.stages[4]?.commands,
  ).toEqual(['bun test']);
  expect(problem(changed({ validate: { commands: ['bun test\nrm -rf /'] } }))?.path).toEqual([
    'stages',
    4,
    'commands',
    0,
  ]);
  expect(problem(changed({ validate: { commands: [' '] } }))?.message).toBe('Write a command.');
  expect(
    problem(changed({ validate: { commands: Array.from({ length: 21 }, () => 'x') } }))?.message,
  ).toBe('List up to 20 commands.');
});

test('a stage keeps where it sits on the canvas, in whole numbers', () => {
  expect(problem(changed({ review: { position: { x: 120, y: -40 } } }))).toBeUndefined();
  expect(problem(changed({ review: { position: { x: 1.5, y: 0 } } }))?.path).toEqual([
    'stages',
    5,
    'position',
    'x',
  ]);
});

test('statuses tickets move to are Jira status names', () => {
  const moveTo = (statuses: string[]) => ({ ...DEFAULT_WORKFLOW, jira: { moveTo: statuses } });

  expect(parse(moveTo(['In Review'])).success).toBe(true);
  expect(parse(moveTo(['Say "hi"'])).success).toBe(false);
  expect(parse(moveTo(['Done', 'Done'])).success).toBe(false);
});

test('an unknown field is refused, so an imported file says what it got wrong', () => {
  expect(parse({ ...DEFAULT_WORKFLOW, deploy: true }).success).toBe(false);
  expect(parse({ ...DEFAULT_WORKFLOW, pullRequests: { draft: 'yes' } }).success).toBe(false);
  expect(parse(changed({ review: { deploy: true } as Partial<WorkflowStage> })).success).toBe(
    false,
  );
});

const bytes = (value: unknown, indent?: number) =>
  new TextEncoder().encode(JSON.stringify(value, null, indent)).length;

const filled = (length: number) =>
  changed(
    Object.fromEntries(
      DEFAULT_WORKFLOW.stages.map((stage) => [stage.id, { instructions: 'x'.repeat(length) }]),
    ),
  );

test('a workflow too long to save is refused, though each stage is within its own limit', () => {
  const issue = parse(filled(4000)).error?.issues[0];

  expect(issue?.path).toEqual([]);
  expect(issue?.message).toStartWith('The workflow is too long to save.');
  expect(
    problem({
      ...DEFAULT_WORKFLOW,
      stages: Array.from({ length: STAGE_LIMIT + 1 }, (_, index) => ({
        ...stageAt('implement'),
        id: `s${index}`,
        name: `S${index}`,
      })),
    })?.message,
  ).toBe(`Use up to ${STAGE_LIMIT} stages.`);
});

test('the longest workflow still saves with the other settings, in one request and the file', () => {
  const longest = filled(2850);
  const settings = { ...settingsDefaults(), workflow: WorkflowConfigSchema.parse(longest) };

  expect(bytes(longest)).toBeGreaterThan(WORKFLOW_SIZE_LIMIT - 1024);
  expect(bytes({ revision: 1, settings })).toBeLessThan(32 * 1024);
  expect(bytes({ version: 1, settings }, 2)).toBeLessThan(64 * 1024);
});

test('work starts at the first stage that runs, and goes on through the ones after it', () => {
  const branchFirst = changed({ research: { enabled: false } });

  expect(firstStage(DEFAULT_WORKFLOW).id).toBe('research');
  expect(firstStage(branchFirst).id).toBe('branch');
  expect(ids(enabledStages(changed({ review: { enabled: false } })))).not.toContain('review');
  expect(stageOutline(DEFAULT_WORKFLOW, 'implement')).toEqual([
    'implement',
    'validate',
    'review',
    'publish',
    'babysit',
  ]);
  // Work in a stage the workflow no longer runs goes on into every stage it does.
  expect(stageOutline(branchFirst, 'research')).toEqual([
    'research',
    ...ids(enabledStages(branchFirst)),
  ]);
});

test('the worktree comes with the first stage that can change files, or the one after it can be left out', () => {
  expect(ids(worktreeStages(DEFAULT_WORKFLOW))).toEqual(['reproduce', 'implement']);
  expect(ids(worktreeStages(changed({ reproduce: { skippable: false } })))).toEqual(['reproduce']);
  expect(ids(worktreeStages(changed({ reproduce: { enabled: false } })))).toEqual(['implement']);
});

test('a stage no workflow lists any more is named from its id', () => {
  expect(fallbackStageName('research')).toBe('Research');
  expect(fallbackStageName('code-review')).toBe('Code review');
});
