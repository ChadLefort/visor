// How coding work runs through its stages: the ordered stages, what the agent is told in each, the
// rules Visor enforces there, when Jira tickets move and how pull requests open. The owner edits it
// in Settings; Visor's own safety rules stay in workflow-policy.ts and the guard.
import * as z from 'zod/mini';

import { DEFINITION_NAME } from '../agents/definition-name';
import { JiraStatusNameSchema } from '../jira/jira-panel';

export const MANAGED_RESTART_GUIDANCE =
  'After changing API source, migrations or env files, run `managed restart` for that service; dev servers may not reload them.';

export const STAGE_ID_LIMIT = 40;

export const STAGE_ID = new RegExp(`^[a-z][a-z0-9-]{0,${STAGE_ID_LIMIT - 1}}$`);

export const StageIdSchema = z
  .string()
  .check(
    z.regex(
      STAGE_ID,
      `Use lowercase letters, digits and hyphens, starting with a letter, up to ${STAGE_ID_LIMIT} characters.`,
    ),
  );

export const STAGE_INSTRUCTIONS_LIMIT = 8000;

export const STAGE_COMMAND_LIMIT = 500;

export const STAGE_COMMANDS_MAX = 20;

export const STAGE_CANVAS_LIMIT = 100_000;

// Prompt text: lines and tabs, but no other control characters.
const InstructionsSchema = z.string().check(
  z.maxLength(STAGE_INSTRUCTIONS_LIMIT, `Write up to ${STAGE_INSTRUCTIONS_LIMIT} characters.`),
  z.refine((value) => !/[^\P{Cc}\n\t]/u.test(value), 'Remove control characters.'),
);

export const WORKFLOW_NAME_LIMIT = 40;

const StageNameSchema = z.string().check(
  z.trim(),
  z.minLength(1, 'Name the stage.'),
  z.maxLength(WORKFLOW_NAME_LIMIT, `Write up to ${WORKFLOW_NAME_LIMIT} characters.`),
  z.refine((value) => !/\p{Cc}/u.test(value), 'Write the name on one line.'),
);

const CommandSchema = z.string().check(
  z.trim(),
  z.minLength(1, 'Write a command.'),
  z.maxLength(STAGE_COMMAND_LIMIT, `Write up to ${STAGE_COMMAND_LIMIT} characters.`),
  z.refine((value) => !/\p{Cc}/u.test(value), 'Write the command on one line.'),
);

const CanvasSchema = z.int().check(z.gte(-STAGE_CANVAS_LIMIT), z.lte(STAGE_CANVAS_LIMIT));

/**
 * What a stage does when it isn't the work itself: `split` waits for the owner to start a split,
 * and `runs` starts a conversation for each part and waits for all of them to hand back.
 */
export const STAGE_KINDS = ['split', 'runs'] as const;

export type StageKind = (typeof STAGE_KINDS)[number];

/**
 * The two ways through a workflow's fork. `split` hands the work to runs, and its stages are
 * marked. `here` does the work in the conversation itself: the stages between the first one and
 * the split lane. Every other stage runs both ways.
 */
export const STAGE_LANES = ['here', 'split'] as const;

export type StageLane = (typeof STAGE_LANES)[number];

export const WorkflowStageSchema = z.strictObject({
  id: StageIdSchema,
  name: StageNameSchema,
  instructions: InstructionsSchema,
  commands: z
    .array(CommandSchema)
    .check(z.maxLength(STAGE_COMMANDS_MAX, `List up to ${STAGE_COMMANDS_MAX} commands.`)),
  enabled: z.boolean(),
  /** No file edits, mutating commands, workspace preparation or starting chats. */
  readOnly: z.boolean(),
  /** The first stage can leave it out for work that doesn't need it. */
  skippable: z.boolean(),
  requiresPullRequest: z.boolean(),
  /** Pauses for the owner's approval before starting this stage, even in Auto mode. */
  requiresApproval: z.optional(z.boolean()),
  movesJira: z.boolean(),
  returnsTo: z.array(StageIdSchema),
  /** Where the stage sits on the canvas editor; absent means laid out automatically. */
  position: z.optional(z.strictObject({ x: CanvasSchema, y: CanvasSchema })),
  kind: z.optional(z.enum(STAGE_KINDS)),
  lane: z.optional(z.literal('split')),
  handsBackAfter: z.optional(StageIdSchema),
  /**
   * The council Visor proposes when work reaches the stage, by name. Councils are files that can
   * change, so a name with no council is found out when the stage begins.
   */
  council: z.optional(
    z.string().check(z.regex(DEFINITION_NAME, 'Name a council by its file name.')),
  ),
});

export type WorkflowStage = z.infer<typeof WorkflowStageSchema>;

// oxlint-disable-next-line visor/comments -- outside request and config.json size limits
/**
 * The most a workflow takes, as JSON. Settings save in one request of at most 64 KiB and live in
 * config.json, which is read up to 256 KiB with every other portable setting, so a workflow keeps
 * well under both.
 */
const WORKFLOW_SIZE_LIMIT = 24 * 1024;

export const STAGE_LIMIT = 24;

const fitsSettings = (workflow: unknown) =>
  new TextEncoder().encode(JSON.stringify(workflow)).length <= WORKFLOW_SIZE_LIMIT;

const uniqueOf = <Item extends string>(values: readonly Item[]) =>
  new Set(values).size === values.length;

type StageIssue = { index: number; field: keyof WorkflowStage; message: string };

/**
 * Whether a later stage can go back to this one: one that changes files, or the one that starts
 * runs, since going back to it sends a part back to its run.
 */
export const reachable = (stage: Pick<WorkflowStage, 'readOnly' | 'kind'>) =>
  !stage.readOnly || stage.kind === 'runs';

const stageProblem = (
  stage: WorkflowStage,
  index: number,
  stages: readonly WorkflowStage[],
): Omit<StageIssue, 'index'> | undefined => {
  const earlier = stages.slice(0, index);

  if (earlier.some((other) => other.id === stage.id)) {
    return { field: 'id', message: 'Give each stage its own id.' };
  }

  if (earlier.some((other) => other.name.toLowerCase() === stage.name.toLowerCase())) {
    return { field: 'name', message: 'Another stage has this name.' };
  }

  if (stage.requiresPullRequest && stage.readOnly) {
    return {
      field: 'requiresPullRequest',
      message: 'A read-only stage can’t open a pull request.',
    };
  }

  // The guard refuses a Jira move in a read-only stage, so the workflow can't promise one there.
  if (stage.movesJira && stage.readOnly) {
    return { field: 'movesJira', message: 'A read-only stage can’t move Jira tickets.' };
  }

  if (!uniqueOf(stage.returnsTo)) return { field: 'returnsTo', message: 'List each stage once.' };

  if (
    !stage.returnsTo.every((id) => earlier.some((other) => other.id === id && reachable(other)))
  ) {
    return {
      field: 'returnsTo',
      message: 'A stage can only go back to an earlier stage that can change files.',
    };
  }

  return undefined;
};

const publishes = (stage: WorkflowStage) => stage.requiresPullRequest || stage.movesJira;

const kindProblem = (
  stage: WorkflowStage,
  index: number,
  stages: readonly WorkflowStage[],
): Omit<StageIssue, 'index'> | undefined => {
  const earlier = stages.slice(0, index);

  if (stage.handsBackAfter !== undefined) {
    const after = stages.find((other) => other.id === stage.handsBackAfter);

    if (stage.kind !== 'runs') {
      return {
        field: 'handsBackAfter',
        message: 'Only a stage that starts runs says where a run hands back.',
      };
    }

    if (!after || after.lane) {
      return {
        field: 'handsBackAfter',
        message: 'A run hands back after a stage outside the split lane.',
      };
    }

    // A run's part goes back to the conversation that split the work, which publishes it once.
    if (
      stages.slice(0, stages.indexOf(after) + 1).some((other) => !other.lane && publishes(other))
    ) {
      return {
        field: 'handsBackAfter',
        message: 'A run hands back before any stage that opens a pull request or moves a ticket.',
      };
    }
  }

  if (!stage.kind) return undefined;

  if (!stage.lane) {
    return {
      field: 'kind',
      message: 'A stage that waits for Start or starts runs belongs in the split lane.',
    };
  }

  if (earlier.some((other) => other.kind === stage.kind)) {
    return { field: 'kind', message: 'Another stage already does this.' };
  }

  if (stage.kind === 'runs' && !earlier.some((other) => other.kind === 'split')) {
    return {
      field: 'kind',
      message: 'Starting runs needs a stage before it that waits for Start.',
    };
  }

  return undefined;
};

const laneProblem = (
  stage: WorkflowStage,
  index: number,
  stages: readonly WorkflowStage[],
): Omit<StageIssue, 'index'> | undefined => {
  const first = stages.findIndex((other) => other.lane === 'split');
  const last = stages.findLastIndex((other) => other.lane === 'split');

  if (!stage.lane) {
    return index > first && index < last
      ? { field: 'lane', message: 'Keep the split lane together: this stage sits inside it.' }
      : undefined;
  }

  return index === first && !stages.some((other) => other.kind === 'runs')
    ? {
        field: 'lane',
        message: 'The split lane needs a stage that waits for Start and one that starts runs.',
      }
    : undefined;
};

// The split lane's own stages wait for the owner or start runs, so there's no work for a council.
const councilProblem = (stage: WorkflowStage): Omit<StageIssue, 'index'> | undefined =>
  stage.council !== undefined && stage.kind
    ? {
        field: 'council',
        message: 'A stage that waits for Start or starts runs can’t run a council.',
      }
    : undefined;

const stageIssues = (stages: readonly WorkflowStage[]): StageIssue[] => {
  const issues = stages.flatMap((stage, index) => {
    const problem =
      stageProblem(stage, index, stages) ??
      kindProblem(stage, index, stages) ??
      laneProblem(stage, index, stages) ??
      councilProblem(stage);

    return problem ? [{ index, ...problem }] : [];
  });

  const first = stages.findIndex((stage) => stage.enabled);

  if (stages[first]?.skippable) {
    issues.push({
      index: first,
      field: 'skippable',
      message: 'The first stage that runs plans the work, so it can’t be left out.',
    });
  }

  if (stages[first]?.lane) {
    issues.push({
      index: first,
      field: 'lane',
      message: 'The first stage that runs picks the lane, so it can’t sit in one.',
    });
  }

  return issues;
};

const StagesSchema = z
  .array(WorkflowStageSchema)
  .check(
    z.minLength(1, 'Add a stage.'),
    z.maxLength(STAGE_LIMIT, `Use up to ${STAGE_LIMIT} stages.`),
  );

const stagesIssues = (stages: readonly WorkflowStage[]) => [
  ...(stages.some((stage) => stage.enabled)
    ? []
    : [
        {
          code: 'custom' as const,
          message: 'Turn on at least one stage.',
          path: ['stages'],
          input: stages,
        },
      ]),
  ...stageIssues(stages).map(({ index, field, message }) => ({
    code: 'custom' as const,
    message,
    path: ['stages', index, field],
    input: stages[index]?.[field],
  })),
];

export const WorkflowConfigSchema = z
  .strictObject({
    stages: StagesSchema,
    jira: z.strictObject({
      /** The statuses the agent may move a ticket to; none allows any. */
      moveTo: z
        .array(JiraStatusNameSchema)
        .check(
          z.maxLength(20, 'List up to 20 statuses.'),
          z.refine(uniqueOf, 'List each status once.'),
        ),
    }),
    pullRequests: z.strictObject({
      draft: z.boolean(),
    }),
  })
  .check(
    z.superRefine(({ stages }, context) => {
      context.issues.push(...stagesIssues(stages));
    }),
    z.refine(
      fitsSettings,
      'The workflow is too long to save. Shorten the instructions: all of it fits in about 24,000 characters.',
    ),
  );

export type WorkflowConfig = z.infer<typeof WorkflowConfigSchema>;

export const DEFAULT_WORKFLOW_ID = 'default';

export const DEFAULT_WORKFLOW_NAME = 'Default';

export const WorkflowIdSchema = StageIdSchema;

const WorkflowNameSchema = z.string().check(
  z.trim(),
  z.minLength(1, 'Name the workflow.'),
  z.maxLength(WORKFLOW_NAME_LIMIT, `Write up to ${WORKFLOW_NAME_LIMIT} characters.`),
  z.refine((value) => !/\p{Cc}/u.test(value), 'Write the name on one line.'),
);

const NamedWorkflowSchema = z
  .strictObject({ id: WorkflowIdSchema, name: WorkflowNameSchema, stages: StagesSchema })
  .check(
    z.superRefine(({ stages }, context) => {
      context.issues.push(...stagesIssues(stages));
    }),
  );

export type NamedWorkflow = z.infer<typeof NamedWorkflowSchema>;

const WORKFLOW_LIMIT = 10;

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const takenIndex = (workflows: readonly NamedWorkflow[], taken: 'id' | 'name') =>
  workflows.findIndex((workflow, index) =>
    taken === 'id'
      ? workflow.id === DEFAULT_WORKFLOW_ID ||
        workflows.slice(0, index).some((other) => other.id === workflow.id)
      : sameName(workflow.name, DEFAULT_WORKFLOW_NAME) ||
        workflows.slice(0, index).some((other) => sameName(other.name, workflow.name)),
  );

export const WorkflowsSchema = z.array(NamedWorkflowSchema).check(
  z.maxLength(WORKFLOW_LIMIT, `Keep up to ${WORKFLOW_LIMIT} workflows beside the default.`),
  z.superRefine((workflows, context) => {
    const id = takenIndex(workflows, 'id');
    const name = takenIndex(workflows, 'name');

    if (id !== -1) {
      context.issues.push({
        code: 'custom',
        message: 'Give each workflow its own id.',
        path: [id, 'id'],
        input: workflows[id]?.id,
      });
    }

    if (name !== -1) {
      context.issues.push({
        code: 'custom',
        message: 'Another workflow has this name.',
        path: [name, 'name'],
        input: workflows[name]?.name,
      });
    }
  }),
  z.refine(
    fitsSettings,
    'The workflows are too long to save together. Shorten their instructions or remove one: all of them fit in about 24,000 characters.',
  ),
);

export const REVIEW_STAGE = 'review';

const stage = (
  id: string,
  instructions: string,
  rules: Partial<Omit<WorkflowStage, 'id' | 'name' | 'instructions'>> = {},
): WorkflowStage => ({
  id,
  name: id.charAt(0).toUpperCase() + id.slice(1),
  instructions,
  commands: [],
  enabled: true,
  readOnly: false,
  skippable: false,
  requiresPullRequest: false,
  movesJira: false,
  returnsTo: [],
  ...rules,
});

const SPLIT_INSTRUCTIONS =
  'Work out how this comes apart into parts that can be done at the same time without touching the same files. Call `run` with `start` and one part for each: a short title and a brief that stands on its own, saying the goal, what this part is and where it fits beside the others. Nothing starts until the owner presses Start, and they may change the lines first.';

const RUN_INSTRUCTIONS =
  'The runs are working, each in its own conversation. Keep track of them. When a run asks something, bring it to the owner here and pass the answer back. Stop a run or add one when the owner says so. Report this stage only when every run has handed back.';

const laneStart = (handsBackAfter?: string): WorkflowStage[] => [
  stage('split', SPLIT_INSTRUCTIONS, { kind: 'split', lane: 'split', readOnly: true }),
  stage('run', RUN_INSTRUCTIONS, {
    kind: 'runs',
    lane: 'split',
    readOnly: true,
    ...(handsBackAfter ? { handsBackAfter } : {}),
  }),
];

const changeLane = (handsBackAfter?: string): WorkflowStage[] => [
  ...laneStart(handsBackAfter),
  stage(
    'combine',
    "Call `prepare_workspace` for a branch of your own, then bring the runs' branches together on it as one stack with the `gh-stack` skill, one part on top of the last, in an order that keeps each part reviewable. Settle any conflict between parts here, and say what you changed to do it.",
    { lane: 'split' },
  ),
];

const reportLane = (handsBackAfter?: string): WorkflowStage[] => [
  ...laneStart(handsBackAfter),
  stage(
    'report',
    'Bring what the runs found together into one answer: what was asked, what each part found, where they disagree and what you recommend. Change no files.',
    { lane: 'split', readOnly: true },
  ),
];

const checkInstructions = (pullRequest: string) =>
  [
    `Run the checks that cover what you changed: typecheck, lint and tests for the projects you touched, and a browser check for UI work. Fix what they find and rerun only what failed. Skip full-suite runs; ${pullRequest} For browser checks, call \`prepare_workspace\` once for setup, then manage services as its report says.`,
    MANAGED_RESTART_GUIDANCE,
  ].join(' ');

const PUBLISH_INSTRUCTIONS =
  'Read the `pr-description` skill first and follow it for the description. Commit the change with a short message, push the branch and open the pull request with `gh pr create`, then call `link` with kind `pull_request`. When this item already has a pull request, push to its branch and update the description instead of opening another; a stacked part opens its pull request with the `gh-stack` skill so it targets the part below. If the ticket should move on in Jira now, do it with `jira issue move` alone, and never comment on the ticket. Never push the default branch.';

export const DEFAULT_WORKFLOW: WorkflowConfig = {
  stages: [
    stage(
      'research',
      'Read the ticket and the repository (AGENTS.md, relevant code, recent history). Work out the acceptance criteria, the affected code, the risks and a short plan. Decide whether the problem needs reproducing before changing code, and whether any code change is needed at all.',
      { readOnly: true },
    ),
    stage(
      'branch',
      'Choose a branch name that starts with the ticket key, for example `PROJ-123-short-description`, based on the default branch. Decide which local services this task needs: any UI check needs its client and the APIs it depends on. `prepare_workspace` names the ones the repository can run when you pass none or one it lacks. The worktree is created next.',
      { readOnly: true },
    ),
    stage(
      'reproduce',
      'Call `prepare_workspace` with the branch and services you chose. Then reproduce the problem in the worktree (tests, scripts or the browser) and record what you observed.',
      { skippable: true },
    ),
    stage(
      'implement',
      "Make the change in the worktree. Keep it focused on the ticket. Call `prepare_workspace` first if the worktree does not exist yet. Follow the repository's AGENTS.md and the conventions of the code you touch.",
    ),
    stage(
      'validate',
      checkInstructions('CI runs everything on the pull request and Babysit fixes what it finds.'),
      { returnsTo: ['implement'] },
    ),
    stage(
      REVIEW_STAGE,
      "Get an independent review of the full branch diff, using a reviewer agent your instructions list when one exists. Address the findings that matter and say which ones you left and why. Then read every comment the branch adds and delete the ones that restate what the code plainly does; keep a comment only when it says why, or something a reader couldn't tell from the code. Leave comments the branch didn't add alone. If the review shows the change misses an acceptance criterion or needs real rework, go back to implement with `stage` action `return` instead of patching it here.",
      { returnsTo: ['implement', 'validate'] },
    ),
    stage('publish', PUBLISH_INSTRUCTIONS, {
      requiresPullRequest: true,
      movesJira: true,
      returnsTo: ['implement', 'validate', 'review'],
    }),
    stage(
      'babysit',
      'Read the `pr-babysit` skill and follow it to drive the PR to green: watch `gh pr checks` and `gh pr view`, fix CI failures and actionable review feedback, and push again until checks pass. If the branch needs a rebase, do it with the `merge-conflict` skill, which also resolves its conflicts. Never merge the PR. If feedback or a re-read of the ticket shows a missed acceptance criterion, go back with `stage` action `return` rather than patching it here. When the ticket ships as stacked parts and this part is green, start the next one by returning to implement with `nextBranch`.',
      { movesJira: true, returnsTo: ['implement', 'validate', 'review', 'publish'] },
    ),
  ],
  jira: { moveTo: [] },
  pullRequests: { draft: false },
};

export const RESEARCH_ONLY_WORKFLOW: NamedWorkflow = {
  id: 'research-only',
  name: 'Research only',
  stages: [
    stage(
      'research',
      'Read what was asked and the repository (AGENTS.md, relevant code, recent history). Answer it: what you found, where it is, what it means and what you recommend. Change no files. Your report is the result, so write it for someone who has not read the code.',
      { readOnly: true },
    ),
  ],
};

const QUICK_FIX_WORKFLOW: NamedWorkflow = {
  id: 'quick-fix',
  name: 'Quick fix',
  stages: [
    stage(
      'fix',
      "Read the ticket and the code it is about, then make the smallest change that fixes it. If the worktree does not exist yet, call `prepare_workspace` first with a branch name that starts with the ticket key, for example `PROJ-123-short-description`, and the local services the check needs. Follow the repository's AGENTS.md and the conventions of the code you touch. If the fix turns out to need more than a small change, say so instead of growing it.",
    ),
    stage('check', checkInstructions('CI runs everything on the pull request.'), {
      returnsTo: ['fix'],
    }),
    stage('publish', PUBLISH_INSTRUCTIONS, {
      requiresPullRequest: true,
      movesJira: true,
      returnsTo: ['fix', 'check'],
    }),
  ],
};

export const SHIPPED_WORKFLOWS: readonly NamedWorkflow[] = [
  RESEARCH_ONLY_WORKFLOW,
  QUICK_FIX_WORKFLOW,
];

export type WorkflowSettings = {
  workflow: WorkflowConfig;
  workflows?: readonly NamedWorkflow[];
  orchestrator?: boolean;
};

export const effectiveStages = (
  stages: WorkflowStage[],
  { orchestrator }: Pick<WorkflowSettings, 'orchestrator'>,
): WorkflowStage[] => {
  if (orchestrator) return withSplitLane(stages);

  const hidden = new Set(stages.flatMap((stage) => (stage.lane ? [stage.id] : [])));

  if (!hidden.size) return stages;

  return stages
    .filter((stage) => !stage.lane)
    .map((stage) =>
      stage.returnsTo.some((id) => hidden.has(id))
        ? { ...stage, returnsTo: stage.returnsTo.filter((id) => !hidden.has(id)) }
        : stage,
    );
};

export const namedWorkflows = ({ workflows }: WorkflowSettings): readonly NamedWorkflow[] =>
  workflows ?? SHIPPED_WORKFLOWS;

export type WorkflowChoice = { id: string; name: string };

type NamedChoices = { workflow?: unknown; workflows?: readonly WorkflowChoice[] };

export const workflowChoices = ({ workflows = SHIPPED_WORKFLOWS }: NamedChoices) => [
  { id: DEFAULT_WORKFLOW_ID, name: DEFAULT_WORKFLOW_NAME },
  ...workflows.map(({ id, name }): WorkflowChoice => ({ id, name })),
];

export type WorkflowOf = (id?: string) => WorkflowConfig;

export const workflowLookup = (settings: WorkflowSettings): WorkflowOf => {
  const named = namedWorkflows(settings);

  return (id) => {
    const found = id === undefined ? undefined : named.find((workflow) => workflow.id === id);

    const stages = effectiveStages(found?.stages ?? settings.workflow.stages, settings);

    return stages === settings.workflow.stages
      ? settings.workflow
      : { ...settings.workflow, stages };
  };
};

export const storedWorkflowId = (settings: WorkflowSettings, id: string | undefined) =>
  namedWorkflows(settings).some((workflow) => workflow.id === id) ? id : undefined;

export const startingWorkflow = (
  settings: WorkflowSettings & { jiraWorkflows?: Record<string, string> },
  work: { jiraProjectKey?: string; projectWorkflow?: string },
) =>
  storedWorkflowId(
    settings,
    work.jiraProjectKey === undefined
      ? work.projectWorkflow
      : settings.jiraWorkflows?.[work.jiraProjectKey],
  );

export const fallbackStageName = (id: string) =>
  `${id.charAt(0).toUpperCase()}${id.slice(1).replaceAll('-', ' ')}`;

export const findStage = (workflow: WorkflowConfig, id: string) =>
  workflow.stages.find((stage) => stage.id === id);

export const stageNeedsApproval = (
  mode: 'manual' | 'auto',
  stage: Pick<WorkflowStage, 'requiresApproval'> | undefined,
) => mode === 'manual' || stage?.requiresApproval === true;

/**
 * The lane each stage runs in: the split lane's own stages are marked, the stages between the
 * first one and the split lane are the ones it stands in for, and the rest run both ways.
 */
export const stageLanes = (
  stages: readonly { enabled: boolean; lane?: 'split' }[],
): (StageLane | undefined)[] => {
  const first = stages.findIndex((stage) => stage.enabled);
  const split = stages.findIndex((stage) => stage.lane === 'split');

  return stages.map((stage, index) => {
    if (stage.lane) return 'split';

    return split !== -1 && index > first && index < split ? 'here' : undefined;
  });
};

export const enabledStages = (
  workflow: Pick<WorkflowConfig, 'stages'>,
  lane: StageLane = 'here',
) => {
  const lanes = stageLanes(workflow.stages);

  return workflow.stages.filter((stage, index) => stage.enabled && (lanes[index] ?? lane) === lane);
};

export const firstStage = (workflow: WorkflowConfig): WorkflowStage => {
  const [first] = enabledStages(workflow);

  if (!first) throw new Error('The workflow has no stage that runs.');

  return first;
};

/**
 * The stages work in `current` runs through, in order: the enabled ones from `current` on, the
 * way `lane` goes through the fork. Work in a stage the workflow no longer runs, like one removed
 * while the work was in it, goes on into every enabled stage.
 */
export const stageOutline = (
  workflow: WorkflowConfig,
  current: string,
  lane: StageLane = 'here',
): string[] => {
  const ids = enabledStages(workflow, lane).map((stage) => stage.id);
  const from = ids.indexOf(current);

  return from === -1 ? [current, ...ids] : ids.slice(from);
};

export const worktreeStages = (
  workflow: Pick<WorkflowConfig, 'stages'>,
  lane: StageLane = 'here',
) => {
  const writable = enabledStages(workflow, lane).filter((stage) => !stage.readOnly);
  const end = writable.findIndex((stage) => !stage.skippable);

  return end === -1 ? writable : writable.slice(0, end + 1);
};

export const splitStage = (workflow: WorkflowConfig) => {
  const lane = enabledStages(workflow, 'split');

  return lane.some((stage) => stage.kind === 'runs')
    ? lane.find((stage) => stage.kind === 'split')
    : undefined;
};

export const runsStage = (workflow: WorkflowConfig) =>
  splitStage(workflow) && enabledStages(workflow, 'split').find((stage) => stage.kind === 'runs');

export const runStages = (workflow: WorkflowConfig): WorkflowStage[] => {
  const [first, ...rest] = enabledStages(workflow);
  const after = runsStage(workflow)?.handsBackAfter;

  if (!first || after === first.id) return first ? [first] : [];

  const work = first.readOnly ? rest : [first, ...rest];
  const end = work.findIndex((stage) => stage.id === after);
  const here = stageLanes(workflow.stages);

  return end === -1
    ? work.filter((stage) => stage === first || here[workflow.stages.indexOf(stage)] === 'here')
    : work.slice(0, end + 1);
};

// A lane's stages under ids and names no stage of the workflow has, so a workflow with a Run
// stage of its own keeps it.
const fitted = (lane: readonly WorkflowStage[], stages: readonly WorkflowStage[]) =>
  lane.map((stage) => {
    let { id, name } = stage;

    for (
      let count = 2;
      stages.some((other) => other.id === id || other.name.toLowerCase() === name.toLowerCase());
      count++
    ) {
      id = `${stage.id}-${count}`;
      name = `${stage.name} ${count}`;
    }

    return { ...stage, id, name };
  });

/**
 * The stages with Visor's split lane put in, for a workflow that has none. One that changes files
 * gets it before the first stage that goes back to an earlier one, which is where checking the
 * finished change starts: runs hand back after that stage, and the stages from there on can go
 * back to the runs and to Combine. One that changes no files gets it at the end, and its runs do
 * the first stage.
 */
export const withSplitLane = (stages: WorkflowStage[]): WorkflowStage[] => {
  if (stages.some((stage) => stage.lane)) return stages;

  if (stages.every((stage) => stage.readOnly)) {
    return [...stages, ...fitted(reportLane(stages.find((stage) => stage.enabled)?.id), stages)];
  }

  const checks = stages.findIndex((stage, index) => index > 0 && stage.returnsTo.length > 0);
  const at = checks === -1 ? stages.length : checks;
  const next = stages[at];
  // A run never publishes: when the stage after the lane does, runs hand back before it.
  const lane = fitted(changeLane(next && !publishes(next) ? next.id : undefined), stages);
  const back = lane.filter((stage) => stage.kind !== 'split').map((stage) => stage.id);

  return [
    ...stages.slice(0, at),
    ...lane,
    ...stages
      .slice(at)
      .map((stage) =>
        stage.returnsTo.length ? { ...stage, returnsTo: [...stage.returnsTo, ...back] } : stage,
      ),
  ];
};
