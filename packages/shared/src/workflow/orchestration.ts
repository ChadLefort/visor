import * as z from 'zod/mini';

import { LinkedWaitingSchema, RUN_STATES, RunPeerSchema } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { ModelChoiceSchema } from '../models/model-options';
import type { ThinkingLevel } from '../models/model-options';
import {
  DEFAULT_WORKFLOW_ID,
  enabledStages,
  findStage,
  runStages,
  StageIdSchema,
  withSplitLane,
  workflowChoices,
  WorkflowIdSchema,
  workflowLookup,
} from './workflow-config';
import type { WorkflowConfig, WorkflowSettings } from './workflow-config';

export const SPLIT_LINE_LIMIT = 12;

export const SPLIT_THINKING_LEVEL: ThinkingLevel = 'medium';

export const CRON_THINKING_LEVEL: ThinkingLevel = 'off';

export const SPLIT_TITLE_LIMIT = 120;

export const SPLIT_BRIEF_LIMIT = 8000;

const LineIdSchema = z.string().check(z.regex(/^[a-z0-9-]{1,40}$/));

const slug = (title: string) =>
  title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 34)
    .replace(/-+$/, '') || 'part';

export const lineIdFor = (title: string, taken: ReadonlySet<string>) => {
  const base = slug(title);
  let id = base;

  for (let count = 2; taken.has(id); count++) id = `${base}-${count}`;

  return id;
};

const oneLine = (max: number, empty: string) =>
  z.string().check(
    z.trim(),
    z.minLength(1, empty),
    z.maxLength(max, `Write up to ${max} characters.`),
    z.refine((value) => !/\p{Cc}/u.test(value), 'Write it on one line.'),
  );

export const SplitLineSchema = z.strictObject({
  id: LineIdSchema,
  title: oneLine(SPLIT_TITLE_LIMIT, 'Name this part.'),
  brief: z
    .string()
    .check(
      z.trim(),
      z.minLength(1, 'Say what this part does.'),
      z.maxLength(SPLIT_BRIEF_LIMIT, `Write up to ${SPLIT_BRIEF_LIMIT} characters.`),
    ),
  project: z.optional(z.string().check(z.minLength(1), z.maxLength(4096))),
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
  stopsAfter: z.optional(StageIdSchema),
});

export type SplitLine = z.infer<typeof SplitLineSchema>;

const uniqueIds = (lines: readonly SplitLine[]) =>
  new Set(lines.map((line) => line.id)).size === lines.length;

export const SplitLinesSchema = z
  .array(SplitLineSchema)
  .check(
    z.minLength(1, 'Keep at least one part.'),
    z.maxLength(SPLIT_LINE_LIMIT, `Split into up to ${SPLIT_LINE_LIMIT} parts.`),
    z.refine(uniqueIds, 'Give each part its own id.'),
  );

export const EditSplitSchema = z.strictObject({ lines: SplitLinesSchema });

export type EditSplit = z.infer<typeof EditSplitSchema>;

const RunSchema = z.object({
  key: z.string(),
  line: LineIdSchema,
  title: z.string(),
  state: z.enum(RUN_STATES),
  waiting: z.optional(LinkedWaitingSchema),
  stage: z.optional(z.string()),
  project: z.optional(z.string()),
  workflow: z.optional(z.string()),
  model: z.optional(ModelChoiceSchema),
  branch: z.optional(z.string()),
  instance: z.optional(RunPeerSchema),
  note: z.optional(z.string()),
  movedTo: z.optional(z.object({ url: z.string(), name: z.string() })),
  stopsAfter: z.optional(z.string()),
  /** The stage it last handed back after, by id, while it stays handed back. */
  stoppedAt: z.optional(z.string()),
  carryOn: z.optional(z.array(z.object({ id: z.string(), name: z.string() }))),
});

export type Run = z.infer<typeof RunSchema>;

export const SplitSchema = z.object({
  /**
   * `chat`: a chat starts runs and stays a chat, each run stopping where its line says.
   * `orchestrator`: staged work goes through its workflow's split lane.
   */
  mode: z.enum(['chat', 'orchestrator']),
  proposal: z.optional(z.object({ lines: z.array(SplitLineSchema) })),
  runs: z.array(RunSchema),
  combinable: z.optional(z.array(z.string())),
});

export type Split = z.infer<typeof SplitSchema>;

export const RUN_WAITING_WORDS = {
  question: 'asks a question',
  approval: 'needs your approval',
  blocked: 'is blocked',
  failure: 'hit an error',
} as const;

export const RUN_STATE_LABELS = {
  working: 'Working',
  waiting: 'Waiting for you',
  'handed-back': 'Handed back',
  stopped: 'Stopped',
  failed: 'Failed',
  moved: 'Moved',
} as const satisfies Record<(typeof RUN_STATES)[number], string>;

export const runWaitingWords = (kind: keyof typeof RUN_WAITING_WORDS) => RUN_WAITING_WORDS[kind];

export const onInstance = (instance?: { name: string }) => (instance ? ` on ${instance.name}` : '');

export const runsWaitingReason = ({ runsWaiting }: Pick<Ticket, 'runsWaiting'>) => {
  const [first, ...rest] = runsWaiting ?? [];

  if (!first) return undefined;

  const reason = `${first.summary}${onInstance(first.instance)} ${runWaitingWords(first.kind)}`;

  return rest.length ? `${reason} and ${rest.length} more` : reason;
};

export type InstanceAnswer = {
  url: string;
  name: string;
  online: boolean;
  repository: 'has' | 'missing' | 'unknown';
  canClone: boolean;
};

export type InstanceVerdict = { status: string; pickable: boolean };

export const ADD_RUN = 'Add a run: ';

export const UNASKED_INSTANCE: InstanceVerdict = { status: "Can't tell", pickable: true };

/** Every instance's for a run, which another instance finds its checkout for by the origin remote. */
export const NO_ORIGIN: InstanceVerdict = { status: 'Needs an origin remote', pickable: false };

export type InstanceStart = { state: 'blocked' | 'clones'; text: string };

export type RunInstances = {
  /** The repository by its origin remote, like github.com/acme/site; none for a project without one. */
  repository?: string;
  instances: (InstanceAnswer & {
    run: InstanceVerdict;
    todo: InstanceVerdict;
    start?: InstanceStart;
  })[];
};

export const THIS_INSTANCE = 'here';

export const MoveRunSchema = z.strictObject({ instance: z.string().check(z.minLength(1)) });

export const CarryOnRunSchema = z.strictObject({ stage: StageIdSchema });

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

export const canCarryOn = (run: RunStop) =>
  run.state === 'handed-back' && Boolean(run.stopsAfter) && !run.instance;

export const canCombine = (run: RunStop & { branch?: string }) =>
  canCarryOn(run) && Boolean(run.branch);

export const stoppedAfter = (run: { stopsAfter?: string; stoppedAt?: string }) =>
  run.stoppedAt ?? run.stopsAfter;

export const stopStages = (workflow: WorkflowConfig) => enabledStages(workflow);

const NamedSchema = z.object({ id: z.string(), name: z.string() });

export const RunWorkflowsSchema = z.object({
  workflows: z.array(
    z.extend(NamedSchema, {
      stops: z.array(NamedSchema),
      defaultStop: z.optional(z.string()),
      pullRequestStops: z.array(z.string()),
    }),
  ),
});

export type RunWorkflows = z.infer<typeof RunWorkflowsSchema>;

export const runWorkflows = (settings: WorkflowSettings): RunWorkflows => {
  const of = chatRunWorkflows(settings);

  return {
    workflows: workflowChoices(settings).map(({ id, name }) => {
      const workflow = of(id === DEFAULT_WORKFLOW_ID ? undefined : id);
      const stops = stopStages(workflow).map((stage) => ({ id: stage.id, name: stage.name }));

      return {
        id,
        name,
        stops,
        defaultStop: defaultStopsAfter(workflow),
        pullRequestStops: stops
          .filter((stop) => opensPullRequest(workflow, stop.id))
          .map((stop) => stop.id),
      };
    }),
  };
};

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

export const opensPullRequest = (workflow: WorkflowConfig, stage: string) => {
  const first = stopStages(workflow).findIndex((each) => each.requiresPullRequest);

  return first !== -1 && stopIndex(workflow, stage) >= first;
};

export const laterStages = (workflow: WorkflowConfig, stage: string) =>
  stopStages(workflow).slice(stopIndex(workflow, stage) + 1);

export const stopName = (workflow: WorkflowConfig, id: string) =>
  findStage(workflow, id)?.name ?? id;
