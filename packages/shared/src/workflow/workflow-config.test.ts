import { expect, test } from 'bun:test';

import { settingsDefaults, SettingsValuesSchema } from '../settings/settings';
import {
  DEFAULT_WORKFLOW,
  effectiveStages,
  enabledStages,
  fallbackStageName,
  firstStage,
  namedWorkflows,
  RESEARCH_ONLY_WORKFLOW,
  runsStage,
  runStages,
  SHIPPED_WORKFLOWS,
  splitStage,
  STAGE_LIMIT,
  stageNeedsApproval,
  stageOutline,
  startingWorkflow,
  withSplitLane,
  workflowChoices,
  WorkflowConfigSchema,
  workflowLookup,
  WorkflowsSchema,
  worktreeStages,
} from './workflow-config';
import type { NamedWorkflow, WorkflowConfig, WorkflowStage } from './workflow-config';

const ids = (stages: readonly { id: string }[]) => stages.map((stage) => stage.id);

const stageAt = (id: string) => {
  const stage = DEFAULT_WORKFLOW.stages.find((each) => each.id === id);

  if (!stage) throw new Error(`No ${id} stage.`);

  return stage;
};

const changed = (changes: Record<string, Partial<WorkflowStage>>): WorkflowConfig => ({
  ...DEFAULT_WORKFLOW,
  stages: DEFAULT_WORKFLOW.stages.map((stage) => ({ ...stage, ...changes[stage.id] })),
});

const parse = (workflow: unknown) => WorkflowConfigSchema.safeParse(workflow);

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
  expect(flagged('requiresApproval')).toEqual([]);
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

  // Publish goes back to review by id, so a valid new id on review fails there instead of on id.
  for (const id of ['code-review', 'r2', 'a'.repeat(40)]) {
    expect(at({ id })?.path, id).toEqual(['stages', 6, 'returnsTo']);
  }

  for (const id of ['Review', '2nd', '-review', 'code_review', 'a'.repeat(41), '']) {
    expect(at({ id })?.path, id).toEqual(['stages', 5, 'id']);
  }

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

  for (const returnsTo of [['publish'], ['review'], ['branch'], ['nowhere']]) {
    expect(problem(changed({ review: { returnsTo } })), returnsTo[0]).toEqual({
      path: ['stages', 5, 'returnsTo'],
      message: 'A stage can only go back to an earlier stage that can change files.',
    });
  }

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

  expect(parse(filled(2900)).success).toBe(false);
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

const hotfix: NamedWorkflow = {
  id: 'hotfix',
  name: 'Hotfix',
  stages: DEFAULT_WORKFLOW.stages.filter((stage) => stage.id !== 'research'),
};

const ownWorkflows = { workflow: DEFAULT_WORKFLOW, workflows: [hotfix] };

test('the shipped workflows sit beside the default until the owner changes them', () => {
  const untouched = { workflow: DEFAULT_WORKFLOW };

  expect(namedWorkflows(untouched)).toEqual(SHIPPED_WORKFLOWS);
  expect(workflowChoices(untouched)).toEqual([
    { id: 'default', name: 'Default' },
    { id: 'research-only', name: 'Research only' },
    { id: 'quick-fix', name: 'Quick fix' },
  ]);
  expect(workflowChoices(ownWorkflows)).toEqual([
    { id: 'default', name: 'Default' },
    { id: 'hotfix', name: 'Hotfix' },
  ]);
  // Removing every one of them is a change too.
  expect(workflowChoices({ workflow: DEFAULT_WORKFLOW, workflows: [] })).toEqual([
    { id: 'default', name: 'Default' },
  ]);
});

test('settings that name no workflows beside the default are valid, and have the shipped ones', () => {
  const { workflow } = settingsDefaults() as { workflow: WorkflowConfig };

  expect(SettingsValuesSchema.shape.workflows.safeParse(undefined).success).toBe(true);
  expect(SettingsValuesSchema.shape.jiraWorkflows.safeParse(undefined).success).toBe(true);
  expect(settingsDefaults()).not.toHaveProperty('workflows');
  expect(ids(namedWorkflows({ workflow }))).toEqual(['research-only', 'quick-fix']);
});

test('work follows its own workflow under the default rules, and the default when its own is gone', () => {
  const rules = { ...DEFAULT_WORKFLOW, pullRequests: { draft: true } };
  const workflowOf = workflowLookup({ workflow: rules, workflows: [hotfix] });

  expect(ids(workflowOf('hotfix').stages)[0]).toBe('branch');
  expect(workflowOf('hotfix').pullRequests.draft).toBe(true);
  expect(workflowOf()).toBe(rules);
  expect(workflowOf('default')).toBe(rules);
  expect(workflowOf('removed-since')).toBe(rules);
  expect(firstStage(workflowLookup({ workflow: rules })('research-only')).readOnly).toBe(true);
});

test('a Jira ticket follows its key’s workflow whatever its project says, and other work its project’s', () => {
  const settings = { ...ownWorkflows, jiraWorkflows: { TEST: 'hotfix' } };

  expect(startingWorkflow(settings, { jiraProjectKey: 'TEST', projectWorkflow: 'other' })).toBe(
    'hotfix',
  );
  // A key that picks none follows the default, even in a project with its own.
  expect(
    startingWorkflow(settings, { jiraProjectKey: 'GEL', projectWorkflow: 'hotfix' }),
  ).toBeUndefined();
  expect(startingWorkflow(settings, { projectWorkflow: 'hotfix' })).toBe('hotfix');
  expect(startingWorkflow(settings, {})).toBeUndefined();
  expect(startingWorkflow(settings, { projectWorkflow: 'removed-since' })).toBeUndefined();
});

test('workflows beside the default need their own ids and names, and valid stages', () => {
  const first = (workflows: unknown) => {
    const issue = WorkflowsSchema.safeParse(workflows).error?.issues[0];

    return issue && { path: issue.path, message: issue.message };
  };

  expect(first([hotfix])).toBeUndefined();
  expect(first([hotfix, { ...hotfix, name: 'Another' }])).toEqual({
    path: [1, 'id'],
    message: 'Give each workflow its own id.',
  });
  expect(first([{ ...hotfix, id: 'default' }])?.path).toEqual([0, 'id']);
  expect(first([hotfix, { ...hotfix, id: 'second', name: 'hotfix' }])).toEqual({
    path: [1, 'name'],
    message: 'Another workflow has this name.',
  });
  expect(first([{ ...hotfix, name: 'default' }])?.path).toEqual([0, 'name']);
  expect(first([{ ...hotfix, stages: [{ ...stageAt('research'), skippable: true }] }])).toEqual({
    path: [0, 'stages', 0, 'skippable'],
    message: 'The first stage that runs plans the work, so it can’t be left out.',
  });
  expect(
    first(
      Array.from({ length: 11 }, (_, index) => ({
        ...RESEARCH_ONLY_WORKFLOW,
        id: `w${index}`,
        name: `W${index}`,
      })),
    )?.message,
  ).toBe('Keep up to 10 workflows beside the default.');
});

test('the longest workflows still save together with the other settings, in one request and the file', () => {
  const longest = WorkflowConfigSchema.parse(filled(2850));

  const beside = [
    { ...hotfix, stages: filled(1520).stages.slice(1) },
    { ...hotfix, id: 'second', name: 'Second', stages: filled(1520).stages.slice(1) },
  ];

  const settings = { ...settingsDefaults(), workflow: longest, workflows: beside };

  expect(WorkflowsSchema.safeParse(beside).success).toBe(true);
  expect(bytes({ revision: 1, settings })).toBeLessThan(64 * 1024);
  expect(bytes({ version: 1, settings }, 2)).toBeLessThan(128 * 1024);
  expect(
    WorkflowsSchema.safeParse([...beside, { ...hotfix, id: 'third', name: 'Third' }]).error
      ?.issues[0]?.message,
  ).toStartWith('The workflows are too long to save together.');
});

const DEFAULT_IDS = ids(DEFAULT_WORKFLOW.stages);

const split = workflowLookup({ workflow: DEFAULT_WORKFLOW, orchestrator: true })();

test('with Orchestrator on, a workflow gets a split lane before the stages that check the change', () => {
  expect(ids(split.stages)).toEqual([
    'research',
    'branch',
    'reproduce',
    'implement',
    'split',
    'run',
    'combine',
    'validate',
    'review',
    'publish',
    'babysit',
  ]);
  expect(parse(split).success).toBe(true);
  expect(splitStage(split)?.id).toBe('split');
  expect(runsStage(split)?.id).toBe('run');
  expect(split.stages.find((stage) => stage.id === 'review')?.returnsTo).toEqual([
    'implement',
    'validate',
    'run',
    'combine',
  ]);
  expect(split.stages.find((stage) => stage.id === 'research')?.returnsTo).toEqual([]);
});

test('work goes one way through the fork: itself, or split, with the same stages before and after', () => {
  expect(ids(enabledStages(split))).toEqual(DEFAULT_IDS);
  expect(firstStage(split).id).toBe('research');
  expect(ids(enabledStages(split, 'split'))).toEqual([
    'research',
    'split',
    'run',
    'combine',
    'validate',
    'review',
    'publish',
    'babysit',
  ]);
  expect(stageOutline(split, 'run', 'split')).toEqual([
    'run',
    'combine',
    'validate',
    'review',
    'publish',
    'babysit',
  ]);
  // The worktree comes with Combine when the work is split, since the runs make their own.
  expect(ids(worktreeStages(split, 'split'))).toEqual(['combine']);
  expect(ids(worktreeStages(split))).toEqual(['reproduce', 'implement']);
});

test('a run does the stages the split lane stands in for, through the one it hands back after', () => {
  expect(ids(runStages(split))).toEqual(['branch', 'reproduce', 'implement', 'validate']);

  const implementOnly = {
    ...split,
    stages: split.stages.map((stage) =>
      stage.kind === 'runs' ? { ...stage, handsBackAfter: 'implement' } : stage,
    ),
  };

  expect(ids(runStages(implementOnly))).toEqual(['branch', 'reproduce', 'implement']);
});

test('Quick fix makes its worktree in Fix, checks and needs a pull request, and its runs each fix and check', () => {
  expect(WorkflowsSchema.safeParse(SHIPPED_WORKFLOWS).success).toBe(true);

  const quick = workflowLookup({ workflow: DEFAULT_WORKFLOW })('quick-fix');

  expect(ids(quick.stages)).toEqual(['fix', 'check', 'publish']);
  expect(ids(worktreeStages(quick))).toEqual(['fix']);
  expect(quick.stages.at(-1)?.requiresPullRequest).toBe(true);

  const split = workflowLookup({ workflow: DEFAULT_WORKFLOW, orchestrator: true })('quick-fix');

  expect(
    WorkflowsSchema.safeParse([{ id: 'quick-fix', name: 'Quick fix', stages: split.stages }])
      .success,
  ).toBe(true);
  expect(ids(runStages(split))).toEqual(['fix', 'check']);
});

test('a workflow that changes no files splits into runs that each do its first stage, then one report', () => {
  const research = workflowLookup({ workflow: DEFAULT_WORKFLOW, orchestrator: true })(
    'research-only',
  );

  expect(ids(research.stages)).toEqual(['research', 'split', 'run', 'report']);
  expect(
    WorkflowsSchema.safeParse([{ ...RESEARCH_ONLY_WORKFLOW, stages: research.stages }]).success,
  ).toBe(true);
  expect(ids(enabledStages(research))).toEqual(['research']);
  expect(ids(runStages(research))).toEqual(['research']);
  expect(research.stages.every((stage) => stage.readOnly)).toBe(true);
});

test('with Orchestrator off there is no split lane, even in a workflow that has its own', () => {
  const own = withSplitLane(DEFAULT_WORKFLOW.stages);

  expect(workflowLookup({ workflow: DEFAULT_WORKFLOW })()).toBe(DEFAULT_WORKFLOW);
  expect(ids(effectiveStages(own, {}))).toEqual(DEFAULT_IDS);
  expect(splitStage({ ...DEFAULT_WORKFLOW, stages: effectiveStages(own, {}) })).toBeUndefined();
  // A workflow keeps the split lane it has, changed or not, when Orchestrator is on.
  expect(withSplitLane(own)).toBe(own);
});

test('a workflow with a stage called Run keeps it beside the split lane’s own', () => {
  const stages = withSplitLane(
    DEFAULT_WORKFLOW.stages
      .map((stage) => (stage.id === 'implement' ? { ...stage, id: 'run', name: 'Run' } : stage))
      .map((stage) => ({
        ...stage,
        returnsTo: stage.returnsTo.map((id) => (id === 'implement' ? 'run' : id)),
      })),
  );

  expect(ids(stages).slice(3, 7)).toEqual(['run', 'split', 'run-2', 'combine']);
  expect(stages[5]?.name).toBe('Run 2');
  expect(parse({ ...DEFAULT_WORKFLOW, stages }).success).toBe(true);
});

test('the split lane keeps together, after the first stage, with a Start stage before its runs', () => {
  const at = (id: string) => split.stages.findIndex((stage) => stage.id === id);

  const lane = (changes: Record<string, Partial<WorkflowStage>>) =>
    problem({
      ...split,
      stages: split.stages.map((stage) => ({ ...stage, ...changes[stage.id] })),
    });

  expect(
    problem({
      ...split,
      stages: split.stages.toSpliced(at('combine'), 0, {
        ...stageAt('implement'),
        id: 'extra',
        name: 'Extra',
      }),
    }),
  ).toEqual({
    path: ['stages', at('combine'), 'lane'],
    message: 'Keep the split lane together: this stage sits inside it.',
  });
  expect(lane({ implement: { kind: 'runs' } })).toEqual({
    path: ['stages', at('implement'), 'kind'],
    message: 'A stage that waits for Start or starts runs belongs in the split lane.',
  });
  expect(lane({ split: { kind: undefined } })).toEqual({
    path: ['stages', at('run'), 'kind'],
    message: 'Starting runs needs a stage before it that waits for Start.',
  });
  expect(lane({ combine: { kind: 'split' } })?.message).toBe('Another stage already does this.');
  expect(lane({ run: { kind: undefined, handsBackAfter: undefined } })).toEqual({
    path: ['stages', at('split'), 'lane'],
    message: 'The split lane needs a stage that waits for Start and one that starts runs.',
  });
  expect(lane({ run: { handsBackAfter: 'combine' } })).toEqual({
    path: ['stages', at('run'), 'handsBackAfter'],
    message: 'A run hands back after a stage outside the split lane.',
  });
  expect(lane({ review: { handsBackAfter: 'validate' } })?.message).toBe(
    'Only a stage that starts runs says where a run hands back.',
  );
  expect(
    problem({
      ...split,
      stages: split.stages
        .filter((stage) => stage.lane)
        .concat(split.stages.filter((stage) => !stage.lane)),
    })?.message,
  ).toBe('The first stage that runs picks the lane, so it can’t sit in one.');
});

test('a run never publishes: it hands back before any stage that opens a pull request', () => {
  const short = DEFAULT_WORKFLOW.stages
    .filter((stage) => ['research', 'implement', 'publish'].includes(stage.id))
    .map((stage) => (stage.id === 'publish' ? { ...stage, returnsTo: ['implement'] } : stage));

  const workflow = { ...DEFAULT_WORKFLOW, stages: withSplitLane(short) };

  expect(ids(workflow.stages)).toEqual([
    'research',
    'implement',
    'split',
    'run',
    'combine',
    'publish',
  ]);
  expect(parse(workflow).success).toBe(true);
  expect(runsStage(workflow)?.handsBackAfter).toBeUndefined();
  expect(ids(runStages(workflow))).toEqual(['implement']);
  expect(
    problem({
      ...split,
      stages: split.stages.map((stage) =>
        stage.kind === 'runs' ? { ...stage, handsBackAfter: 'publish' } : stage,
      ),
    })?.message,
  ).toBe('A run hands back before any stage that opens a pull request or moves a ticket.');
});

test('any stage can name a council by its file name, except the split lane’s own', () => {
  expect(parse(changed({ review: { council: 'co-review' } })).success).toBe(true);
  // A read-only stage too: whether its council makes changes is known only once it begins.
  expect(parse(changed({ research: { council: 'co/plan' } })).success).toBe(false);
  expect(parse(changed({ research: { council: 'co-plan' } })).success).toBe(true);

  const at = (id: string) => split.stages.findIndex((stage) => stage.id === id);

  const named = (id: string) =>
    problem({
      ...split,
      stages: split.stages.map((stage) => (stage.id === id ? { ...stage, council: 'co' } : stage)),
    });

  expect(named('run')).toEqual({
    path: ['stages', at('run'), 'council'],
    message: 'A stage that waits for Start or starts runs can’t run a council.',
  });
  expect(named('split')?.path).toEqual(['stages', at('split'), 'council']);
  expect(named('combine')).toBeUndefined();
});

test('manual mode pauses before every stage, and auto pauses only before stages that ask for approval', () => {
  const gatedPublish = { ...stageAt('publish'), requiresApproval: true };

  expect(stageNeedsApproval('manual', stageAt('branch'))).toBe(true);
  expect(stageNeedsApproval('manual', stageAt('publish'))).toBe(true);
  expect(stageNeedsApproval('auto', stageAt('branch'))).toBe(false);
  expect(stageNeedsApproval('auto', stageAt('publish'))).toBe(false);
  expect(stageNeedsApproval('auto', gatedPublish)).toBe(true);
  expect(stageNeedsApproval('auto', undefined)).toBe(false);

  const withApproval = changed({ publish: { requiresApproval: true } });

  expect(parse(withApproval).success).toBe(true);
});
