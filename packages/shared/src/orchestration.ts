// How a conversation splits its work: the lines of a split the owner edits and starts, and the
// runs it becomes, each a conversation of its own that the one that started it keeps track of.
import * as z from 'zod/mini';

import {
  LinkedWaitingSchema,
  ModelChoiceSchema,
  RUN_STATES,
  RunPeerSchema,
  type Ticket,
} from './types';
import {
  enabledStages,
  findStage,
  runStages,
  StageIdSchema,
  withSplitLane,
  type WorkflowConfig,
  WorkflowIdSchema,
  workflowLookup,
  type WorkflowSettings,
} from './workflow-config';

/** The most lines one split has, and so the most runs a conversation keeps at once. */
export const SPLIT_LINE_LIMIT = 12;

/** The most a line's title says. */
export const SPLIT_TITLE_LIMIT = 120;

/** The most a line's brief says. */
export const SPLIT_BRIEF_LIMIT = 8000;

const LineIdSchema = z.string().check(z.regex(/^[a-z0-9-]{1,40}$/));

const oneLine = (max: number, empty: string) =>
  z.string().check(
    z.trim(),
    z.minLength(1, empty),
    z.maxLength(max, `Write up to ${max} characters.`),
    z.refine((value) => !/\p{Cc}/u.test(value), 'Write it on one line.'),
  );

/** One part of a split: the conversation it becomes once the owner starts the split. */
export const SplitLineSchema = z.strictObject({
  id: LineIdSchema,
  /** What the run is called everywhere it shows. */
  title: oneLine(SPLIT_TITLE_LIMIT, 'Name this part.'),
  /** Everything the run is told: the goal, this part and where it fits beside the others. */
  brief: z
    .string()
    .check(
      z.trim(),
      z.minLength(1, 'Say what this part does.'),
      z.maxLength(SPLIT_BRIEF_LIMIT, `Write up to ${SPLIT_BRIEF_LIMIT} characters.`),
    ),
  /** The project it works in, by its folder; unset is the splitting conversation's own. */
  project: z.optional(z.string().check(z.minLength(1), z.maxLength(4096))),
  /** A plain chat with no stages, in place of a workflow. */
  chat: z.optional(z.literal(true)),
  /** The workflow it follows; unset is the one its project picks, or the default. */
  workflow: z.optional(WorkflowIdSchema),
  /** The model and thinking level it starts on; unset is the splitting conversation's own. */
  model: z.optional(ModelChoiceSchema),
  /**
   * The linked instance it runs on, by its address; unset is this one. There, `workflow` is only a
   * hint, since each instance has its own workflows.
   */
  instance: z.optional(z.string().check(z.minLength(1), z.maxLength(2048))),
  /** For a run a chat starts: the stage of its workflow it hands back after. */
  stopsAfter: z.optional(StageIdSchema),
});

export type SplitLine = z.infer<typeof SplitLineSchema>;

const uniqueIds = (lines: readonly SplitLine[]) =>
  new Set(lines.map((line) => line.id)).size === lines.length;

/** The lines of a split as the owner may change them before pressing Start. */
export const SplitLinesSchema = z
  .array(SplitLineSchema)
  .check(
    z.minLength(1, 'Keep at least one part.'),
    z.maxLength(SPLIT_LINE_LIMIT, `Split into up to ${SPLIT_LINE_LIMIT} parts.`),
    z.refine(uniqueIds, 'Give each part its own id.'),
  );

/** The owner's change to a split that hasn't started. */
export const EditSplitSchema = z.strictObject({ lines: SplitLinesSchema });

export type EditSplit = z.infer<typeof EditSplitSchema>;

/** A run as the conversation that started it shows it. */
export const RunSchema = z.object({
  /** The run's own conversation, by its key. */
  key: z.string(),
  /** The line of the split it came from. */
  line: LineIdSchema,
  title: z.string(),
  state: z.enum(RUN_STATES),
  /** What it waits on the owner for, while it waits. */
  waiting: z.optional(LinkedWaitingSchema),
  /** The stage it is in, by name, when it follows a workflow. */
  stage: z.optional(z.string()),
  project: z.optional(z.string()),
  workflow: z.optional(z.string()),
  model: z.optional(ModelChoiceSchema),
  /** The branch its work is on, once it has one. */
  branch: z.optional(z.string()),
  /** The linked instance it runs on, when it isn't this one. */
  instance: z.optional(RunPeerSchema),
  /** What stands in its way, in plain words, like an instance that didn't answer. */
  note: z.optional(z.string()),
  /** The instance it moved to, once a new run there carries its work on. */
  movedTo: z.optional(z.object({ url: z.string(), name: z.string() })),
  /** For a run a chat started: the stage it hands back after, by id. */
  stopsAfter: z.optional(z.string()),
  /** The stage it last handed back after, by id, while it stays handed back. */
  stoppedAt: z.optional(z.string()),
});

export type Run = z.infer<typeof RunSchema>;

/** A conversation's split: the lines waiting for Start, and the runs it has started. */
export const SplitSchema = z.object({
  /**
   * `chat`: a chat starts runs and stays a chat, each run stopping where its line says.
   * `orchestrator`: staged work goes through its workflow's split lane.
   */
  mode: z.enum(['chat', 'orchestrator']),
  /** Lines the owner hasn't started yet: the first split, or more runs for one under way. */
  proposal: z.optional(z.object({ lines: z.array(SplitLineSchema) })),
  runs: z.array(RunSchema),
});

export type Split = z.infer<typeof SplitSchema>;

export const RUN_WAITING_WORDS = {
  question: 'asks a question',
  approval: 'needs your approval',
  blocked: 'is blocked',
  failure: 'hit an error',
} as const;

/** How each state of a run reads, wherever a run shows: the panel, a report, a row, the phone. */
export const RUN_STATE_LABELS = {
  working: 'Working',
  waiting: 'Waiting for you',
  'handed-back': 'Handed back',
  stopped: 'Stopped',
  failed: 'Failed',
  moved: 'Moved',
} as const satisfies Record<(typeof RUN_STATES)[number], string>;

/** Why a run waits on the owner, after its title, like "asks a question". */
export const runWaitingWords = (kind: keyof typeof RUN_WAITING_WORDS) => RUN_WAITING_WORDS[kind];

/** Where a run is when it's on another instance, after its title, like "on Studio". */
export const onInstance = (instance?: { name: string }) => (instance ? ` on ${instance.name}` : '');

/**
 * Why an orchestrator needs the owner for its runs, after the first that waits, like "Update the
 * loader tests asks a question and 1 more".
 */
export const runsWaitingReason = ({ runsWaiting }: Pick<Ticket, 'runsWaiting'>) => {
  const [first, ...rest] = runsWaiting ?? [];

  if (!first) return undefined;

  const reason = `${first.summary}${onInstance(first.instance)} ${runWaitingWords(first.kind)}`;

  return rest.length ? `${reason} and ${rest.length} more` : reason;
};

/** Which of the other linked instances could take a run in a project's repository. */
export const RunInstancesSchema = z.object({
  /** The repository by its origin remote, like github.com/acme/site; none for a project without one. */
  repository: z.optional(z.string()),
  instances: z.array(
    z.object({
      url: z.string(),
      name: z.string(),
      online: z.boolean(),
      repository: z.enum(['has', 'missing', 'unknown']),
      canClone: z.boolean(),
    }),
  ),
});

export type RunInstances = z.infer<typeof RunInstancesSchema>;

/** The owner's move of a run to another instance, or back to this one by its own address. */
export const MoveRunSchema = z.strictObject({ instance: z.string().check(z.minLength(1)) });

/** The owner's Carry on for a run that handed back: the later stage it goes on to. */
export const CarryOnRunSchema = z.strictObject({ stage: StageIdSchema });

/** The owner's Combine: the handed-back runs whose branches stack, and where the combined run stops. */
export const CombineRunsSchema = z.strictObject({
  runs: z
    .array(z.string().check(z.minLength(1), z.maxLength(200)))
    .check(z.minLength(2, 'Pick two runs or more.'), z.maxLength(SPLIT_LINE_LIMIT)),
  stopsAfter: z.optional(StageIdSchema),
});

export type CombineRuns = z.infer<typeof CombineRunsSchema>;

/**
 * The workflows a chat's runs follow: each with Visor's split lane put in when it has none, so a
 * run stops by default where a split's run hands back, whether Orchestrator is on or not.
 */
export const chatRunWorkflows = (settings: WorkflowSettings) =>
  workflowLookup({ ...settings, orchestrator: true });

type RunStop = { state: Run['state']; stopsAfter?: string; instance?: unknown };

/**
 * Whether a chat's run handed back on this instance, so it can carry on further. One on another
 * instance follows that instance's plan.
 */
export const canCarryOn = (run: RunStop) =>
  run.state === 'handed-back' && Boolean(run.stopsAfter) && !run.instance;

/** Whether a run's branch can stack with others' in Combine. */
export const canCombine = (run: RunStop & { branch?: string }) =>
  canCarryOn(run) && Boolean(run.branch);

/** The stage a chat's run stopped after, or stops after while it hasn't yet. */
export const stoppedAfter = (run: { stopsAfter?: string; stoppedAt?: string }) =>
  run.stoppedAt ?? run.stopsAfter;

/** The stages a chat's run can stop after: its workflow's own, without the split lane. */
export const stopStages = (workflow: WorkflowConfig) => enabledStages(workflow);

/**
 * Where a chat's run stops unless its line says: where the workflow's runs hand back, like
 * Validate in Default and Research in Research only, but never at or past the first stage that
 * needs a pull request; then the stage before it, else the last.
 */
export const defaultStopsAfter = (workflow: WorkflowConfig) => {
  const stages = stopStages(workflow);
  const publish = stages.findIndex((stage) => stage.requiresPullRequest);
  const after = runStages({ ...workflow, stages: withSplitLane(workflow.stages) }).at(-1)?.id;
  const at = stages.findIndex((stage) => stage.id === after);

  if (at !== -1 && (publish === -1 || at < publish)) return stages[at]?.id;

  return (publish === -1 ? stages.at(-1) : stages[Math.max(publish - 1, 0)])?.id;
};

const stopIndex = (workflow: WorkflowConfig, id: string) =>
  stopStages(workflow).findIndex((stage) => stage.id === id);

/** Whether a run that stops after `stage` gets as far as a stage that needs a pull request. */
export const opensPullRequest = (workflow: WorkflowConfig, stage: string) => {
  const first = stopStages(workflow).findIndex((each) => each.requiresPullRequest);

  return first !== -1 && stopIndex(workflow, stage) >= first;
};

/** The stages a run that stopped after `stage` can carry on to. */
export const laterStages = (workflow: WorkflowConfig, stage: string) =>
  stopStages(workflow).slice(stopIndex(workflow, stage) + 1);

/** A stage's name in the workflow, or its id when the workflow no longer has it. */
export const stopName = (workflow: WorkflowConfig, id: string) =>
  findStage(workflow, id)?.name ?? id;
