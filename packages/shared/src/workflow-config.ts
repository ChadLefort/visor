// How coding work runs through its stages: the ordered stages, what the agent is told in each, the
// rules Visor enforces there, when Jira tickets move and how pull requests open. The owner edits it
// in Settings; Visor's own safety rules stay in workflow-policy.ts and the guard.
import * as z from 'zod/mini';

import { JiraStatusNameSchema } from './jira-panel';

/** Shown with the validate stage and with each prepared workspace's managed commands. */
export const MANAGED_RESTART_GUIDANCE =
  'After changing API source, migrations or env files, run `managed restart` for that service; dev servers may not reload them.';

/** The longest a stage id gets, which every tool that takes one allows. */
export const STAGE_ID_LIMIT = 40;

/** A stage id: lowercase letters, digits and hyphens, starting with a letter. */
export const STAGE_ID = new RegExp(`^[a-z][a-z0-9-]{0,${STAGE_ID_LIMIT - 1}}$`);

/** A stage's stable id, which stored items, results and the agent's tool calls name it by. */
export const StageIdSchema = z
  .string()
  .check(
    z.regex(
      STAGE_ID,
      `Use lowercase letters, digits and hyphens, starting with a letter, up to ${STAGE_ID_LIMIT} characters.`,
    ),
  );

/** The most a stage's instructions can say. */
export const STAGE_INSTRUCTIONS_LIMIT = 8000;

// Prompt text: lines and tabs, but no other control characters.
const InstructionsSchema = z.string().check(
  z.maxLength(STAGE_INSTRUCTIONS_LIMIT, `Write up to ${STAGE_INSTRUCTIONS_LIMIT} characters.`),
  z.refine((value) => !/[^\P{Cc}\n\t]/u.test(value), 'Remove control characters.'),
);

const StageNameSchema = z.string().check(
  z.trim(),
  z.minLength(1, 'Name the stage.'),
  z.maxLength(40, 'Write up to 40 characters.'),
  z.refine((value) => !/\p{Cc}/u.test(value), 'Write the name on one line.'),
);

const CommandSchema = z.string().check(
  z.trim(),
  z.minLength(1, 'Write a command.'),
  z.maxLength(500, 'Write up to 500 characters.'),
  z.refine((value) => !/\p{Cc}/u.test(value), 'Write the command on one line.'),
);

const CanvasSchema = z.int().check(z.gte(-100_000), z.lte(100_000));

export const WorkflowStageSchema = z.strictObject({
  id: StageIdSchema,
  /** What the owner sees. */
  name: StageNameSchema,
  /** What the agent is told at the start of the stage, before Visor's own rules for it. */
  instructions: InstructionsSchema,
  /** Commands that check the work, like `bun run check`, which the stage names to the agent. */
  commands: z.array(CommandSchema).check(z.maxLength(20, 'List up to 20 commands.')),
  /** Off keeps the stage in the pipeline without running it. */
  enabled: z.boolean(),
  /** No file edits, mutating commands, workspace preparation or starting chats. */
  readOnly: z.boolean(),
  /** The first stage can leave it out for work that doesn't need it. */
  skippable: z.boolean(),
  /** It can't be reported done until a pull request is linked. */
  requiresPullRequest: z.boolean(),
  /** The agent may move the item's Jira ticket here. */
  movesJira: z.boolean(),
  /** Earlier stages that can change files, which the agent may go back to from here. */
  returnsTo: z.array(StageIdSchema),
  /** Where the stage sits on the canvas editor; absent means laid out automatically. */
  position: z.optional(z.strictObject({ x: CanvasSchema, y: CanvasSchema })),
});

export type WorkflowStage = z.infer<typeof WorkflowStageSchema>;

/**
 * The most a workflow takes, as JSON. Settings save in one request of at most 64 KiB and live in
 * a 128 KiB file with every other setting, so a workflow keeps well under both.
 */
export const WORKFLOW_SIZE_LIMIT = 24 * 1024;

/** The most stages a workflow has. */
export const STAGE_LIMIT = 24;

const fitsSettings = (workflow: unknown) =>
  new TextEncoder().encode(JSON.stringify(workflow)).length <= WORKFLOW_SIZE_LIMIT;

const uniqueOf = <Item extends string>(values: readonly Item[]) =>
  new Set(values).size === values.length;

type StageIssue = { index: number; field: keyof WorkflowStage; message: string };

// The first problem with how a stage fits the stages around it, which each stage alone can't tell.
const stageProblem = (
  stage: WorkflowStage,
  index: number,
  stages: readonly WorkflowStage[],
): Omit<StageIssue, 'index'> | undefined => {
  const earlier = stages.slice(0, index);

  if (earlier.some((other) => other.id === stage.id))
    return { field: 'id', message: 'Give each stage its own id.' };

  if (earlier.some((other) => other.name.toLowerCase() === stage.name.toLowerCase()))
    return { field: 'name', message: 'Another stage has this name.' };

  if (stage.requiresPullRequest && stage.readOnly)
    return {
      field: 'requiresPullRequest',
      message: 'A read-only stage can’t open a pull request.',
    };

  // The guard refuses a Jira move in a read-only stage, so the workflow can't promise one there.
  if (stage.movesJira && stage.readOnly)
    return { field: 'movesJira', message: 'A read-only stage can’t move Jira tickets.' };

  if (!uniqueOf(stage.returnsTo)) return { field: 'returnsTo', message: 'List each stage once.' };

  if (!stage.returnsTo.every((id) => earlier.some((other) => other.id === id && !other.readOnly)))
    return {
      field: 'returnsTo',
      message: 'A stage can only go back to an earlier stage that can change files.',
    };

  return undefined;
};

const stageIssues = (stages: readonly WorkflowStage[]): StageIssue[] => {
  const issues = stages.flatMap((stage, index) => {
    const problem = stageProblem(stage, index, stages);

    return problem ? [{ index, ...problem }] : [];
  });

  const first = stages.findIndex((stage) => stage.enabled);

  if (stages[first]?.skippable)
    issues.push({
      index: first,
      field: 'skippable',
      message: 'The first stage that runs plans the work, so it can’t be left out.',
    });

  return issues;
};

const StagesSchema = z
  .array(WorkflowStageSchema)
  .check(
    z.minLength(1, 'Add a stage.'),
    z.maxLength(STAGE_LIMIT, `Use up to ${STAGE_LIMIT} stages.`),
  );

// What a workflow's stages get wrong together, as issues on the fields the Settings form shows.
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
    /** The stages coding work runs through, in order. */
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
      /** Pull requests open as drafts, which the owner marks ready. */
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

/** The id of the workflow work follows unless a Jira key, a project or the owner picks another. */
export const DEFAULT_WORKFLOW_ID = 'default';

/** What the default workflow is called wherever workflows are listed. */
export const DEFAULT_WORKFLOW_NAME = 'Default';

/** A workflow's stable id, which work, Jira keys and projects name it by; its name can change. */
export const WorkflowIdSchema = StageIdSchema;

const WorkflowNameSchema = z.string().check(
  z.trim(),
  z.minLength(1, 'Name the workflow.'),
  z.maxLength(40, 'Write up to 40 characters.'),
  z.refine((value) => !/\p{Cc}/u.test(value), 'Write the name on one line.'),
);

/**
 * A workflow beside the default: its own stages, under the default's Jira and pull request rules.
 */
export const NamedWorkflowSchema = z
  .strictObject({ id: WorkflowIdSchema, name: WorkflowNameSchema, stages: StagesSchema })
  .check(
    z.superRefine(({ stages }, context) => {
      context.issues.push(...stagesIssues(stages));
    }),
  );

export type NamedWorkflow = z.infer<typeof NamedWorkflowSchema>;

/** The most workflows there are beside the default. */
export const WORKFLOW_LIMIT = 10;

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// The first workflow that takes an id or a name another one has, the default's included.
const takenIndex = (workflows: readonly NamedWorkflow[], taken: 'id' | 'name') =>
  workflows.findIndex((workflow, index) =>
    taken === 'id'
      ? workflow.id === DEFAULT_WORKFLOW_ID ||
        workflows.slice(0, index).some((other) => other.id === workflow.id)
      : sameName(workflow.name, DEFAULT_WORKFLOW_NAME) ||
        workflows.slice(0, index).some((other) => sameName(other.name, workflow.name)),
  );

/**
 * The workflows beside the default. Together they keep to what one workflow may take, so every
 * workflow still saves with the other settings in one request and the file.
 */
export const WorkflowsSchema = z.array(NamedWorkflowSchema).check(
  z.maxLength(WORKFLOW_LIMIT, `Keep up to ${WORKFLOW_LIMIT} workflows beside the default.`),
  z.superRefine((workflows, context) => {
    const id = takenIndex(workflows, 'id');
    const name = takenIndex(workflows, 'name');

    if (id !== -1)
      context.issues.push({
        code: 'custom',
        message: 'Give each workflow its own id.',
        path: [id, 'id'],
        input: workflows[id]?.id,
      });

    if (name !== -1)
      context.issues.push({
        code: 'custom',
        message: 'Another workflow has this name.',
        path: [name, 'name'],
        input: workflows[name]?.name,
      });
  }),
  z.refine(
    fitsSettings,
    'The workflows are too long to save together. Shorten their instructions or remove one: all of them fit in about 24,000 characters.',
  ),
);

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

/** The workflow Visor ships: plain stages that suit any repository, with no team's skills. */
export const DEFAULT_WORKFLOW: WorkflowConfig = {
  stages: [
    stage(
      'research',
      'Read the ticket and the repository (AGENTS.md, relevant code, recent history). Work out the acceptance criteria, the affected code, the risks and a short plan. Decide whether the problem needs reproducing before changing code, and whether any code change is needed at all.',
      { readOnly: true },
    ),
    stage(
      'branch',
      'Choose a branch name that starts with the ticket key, for example `PROJ-123-short-description`, based on the default branch. Decide which local services this task needs from `list_services`: any UI check needs its client and the APIs it depends on. The worktree is created next.',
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
      [
        'Run the checks that cover what you changed: typecheck, lint and tests for the projects you touched, and a browser check for UI work. Fix what they find and rerun only what failed. Skip full-suite runs; CI runs everything on the pull request and Babysit fixes what it finds. For browser checks, call `prepare_workspace` once for setup, then manage services as its report says.',
        MANAGED_RESTART_GUIDANCE,
      ].join(' '),
      { returnsTo: ['implement'] },
    ),
    stage(
      'review',
      "Get an independent review of the full branch diff, using a reviewer agent from `list_agents` when one exists. Address the findings that matter and say which ones you left and why. Then read every comment the branch adds and delete the ones that restate what the code plainly does; keep a comment only when it says why, or something a reader couldn't tell from the code. Leave comments the branch didn't add alone. If the review shows the change misses an acceptance criterion or needs real rework, go back to implement with `return_to_stage` instead of patching it here.",
      { returnsTo: ['implement', 'validate'] },
    ),
    stage(
      'publish',
      'Read the `pr-description` skill first and follow it for the description. Commit the change with a short message, push the branch and open the pull request with `gh pr create`, then call `link` with kind `pull_request`. When this item already has a pull request, push to its branch and update the description instead of opening another; a stacked part opens its pull request with the `gh-stack` skill so it targets the part below. If the ticket should move on in Jira now, do it with `jira issue move` alone, and never comment on the ticket. Never push the default branch.',
      {
        requiresPullRequest: true,
        movesJira: true,
        returnsTo: ['implement', 'validate', 'review'],
      },
    ),
    stage(
      'babysit',
      'Read the `pr-babysit` skill and follow it to drive the PR to green: watch `gh pr checks` and `gh pr view`, fix CI failures and actionable review feedback, and push again until checks pass. Use the `merge-conflict` skill if the branch needs a rebase. Never merge the PR. If feedback or a re-read of the ticket shows a missed acceptance criterion, go back with `return_to_stage` rather than patching it here. When the ticket ships as stacked parts and this part is green, start the next one with `return_to_stage` to implement and `nextBranch`.',
      { movesJira: true, returnsTo: ['implement', 'validate', 'review', 'publish'] },
    ),
  ],
  jira: { moveTo: [] },
  pullRequests: { draft: false },
};

/** Research with no change at the end: the report is the result. */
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

/** The workflows beside the default until the owner changes them. */
export const SHIPPED_WORKFLOWS: readonly NamedWorkflow[] = [RESEARCH_ONLY_WORKFLOW];

/** The settings that hold the workflows: the default, and the ones beside it once changed. */
export type WorkflowSettings = { workflow: WorkflowConfig; workflows?: readonly NamedWorkflow[] };

/** The workflows beside the default: the owner's, or the shipped ones until they change them. */
export const namedWorkflows = ({ workflows }: WorkflowSettings): readonly NamedWorkflow[] =>
  workflows ?? SHIPPED_WORKFLOWS;

/** A workflow as lists and pickers show it. */
export type WorkflowChoice = { id: string; name: string };

/** Every workflow work can follow, the default first. */
export const workflowChoices = (settings: WorkflowSettings): WorkflowChoice[] => [
  { id: DEFAULT_WORKFLOW_ID, name: DEFAULT_WORKFLOW_NAME },
  ...namedWorkflows(settings).map(({ id, name }) => ({ id, name })),
];

/** Looks up the workflow work follows by its id. */
export type WorkflowOf = (id?: string) => WorkflowConfig;

/**
 * The workflow with each id as work follows it: its own stages under the default's Jira and pull
 * request rules. Work that names none, or one since removed, follows the default.
 */
export const workflowLookup = (settings: WorkflowSettings): WorkflowOf => {
  const named = namedWorkflows(settings);

  return (id) => {
    const found = id === undefined ? undefined : named.find((workflow) => workflow.id === id);

    return found ? { ...settings.workflow, stages: found.stages } : settings.workflow;
  };
};

/** The id as work stores it: nothing for the default, or for a workflow that isn't there. */
export const storedWorkflowId = (settings: WorkflowSettings, id: string | undefined) =>
  namedWorkflows(settings).some((workflow) => workflow.id === id) ? id : undefined;

/**
 * Which workflow new work follows, as work stores it. A Jira ticket follows its project key's,
 * whatever its project says. Anything else follows its project's. Without one, each follows the
 * default.
 */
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

/** A stage's name when no workflow lists it any more, like an old result's: its id, readable. */
export const fallbackStageName = (id: string) =>
  `${id.charAt(0).toUpperCase()}${id.slice(1).replaceAll('-', ' ')}`;

/** The stage with this id in the workflow, if it still has one. */
export const findStage = (workflow: WorkflowConfig, id: string) =>
  workflow.stages.find((stage) => stage.id === id);

/** The stages that run, in order. */
export const enabledStages = (workflow: WorkflowConfig) =>
  workflow.stages.filter((stage) => stage.enabled);

/** Where new work starts, and the stage that plans it. The schema makes sure one runs. */
export const firstStage = (workflow: WorkflowConfig): WorkflowStage => {
  const [first] = enabledStages(workflow);

  if (!first) throw new Error('The workflow has no stage that runs.');

  return first;
};

/**
 * The stages work in `current` runs through, in order: the enabled ones from `current` on. Work in
 * a stage the workflow no longer runs, like one removed while the work was in it, goes on into
 * every enabled stage.
 */
export const stageOutline = (workflow: WorkflowConfig, current: string): string[] => {
  const ids = enabledStages(workflow).map((stage) => stage.id);
  const from = ids.indexOf(current);

  return from === -1 ? [current, ...ids] : ids.slice(from);
};

/** The first stages that can change files: the first one, and on past those work can leave out. */
export const worktreeStages = (workflow: WorkflowConfig) => {
  const writable = enabledStages(workflow).filter((stage) => !stage.readOnly);
  const end = writable.findIndex((stage) => !stage.skippable);

  return end === -1 ? writable : writable.slice(0, end + 1);
};
