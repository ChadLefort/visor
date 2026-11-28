import type { SettingsValues } from '@visor/shared/settings';
import {
  DEFAULT_WORKFLOW,
  DEFAULT_WORKFLOW_ID,
  DEFAULT_WORKFLOW_NAME,
  effectiveStages,
  fallbackStageName,
  type NamedWorkflow,
  namedWorkflows,
  SHIPPED_WORKFLOWS,
  STAGE_ID_LIMIT,
  type StageLane,
  stageLanes,
  type WorkflowConfig,
  WorkflowConfigSchema,
  type WorkflowSettings,
  WorkflowsSchema,
  type WorkflowStage,
} from '@visor/shared/workflow-config';
import * as z from 'zod/mini';

import { withHiddenLane } from './stage-lanes';

/** A stage as the Settings form edits it, with its commands as lines of text. */
export type StageDraft = Omit<WorkflowStage, 'commands'> & { commands: string };

/** A workflow beside the default as the Settings form edits it. */
export type NamedWorkflowDraft = { id: string; name: string; stages: StageDraft[] };

/**
 * The workflows as the Settings form edits them, with each stage's commands as lines of text: the
 * default's stages and its Jira and pull request rules, which every workflow follows, and the
 * workflows beside it.
 */
export type WorkflowDraft = {
  stages: StageDraft[];
  moveTo: string[];
  draft: boolean;
  workflows: NamedWorkflowDraft[];
};

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const stageDraft = ({ commands, returnsTo, position, ...stage }: WorkflowStage): StageDraft => ({
  ...stage,
  commands: commands.join('\n'),
  returnsTo: [...returnsTo],
  ...(position ? { position: { ...position } } : {}),
});

export const stagesDraft = (stages: readonly WorkflowStage[]) => stages.map(stageDraft);

/**
 * The workflows as the form starts from them, with their stages as work follows them, so turning
 * Orchestrator on or off doesn't count as an edit.
 */
export const workflowDraft = (settings: WorkflowSettings): WorkflowDraft => ({
  stages: stagesDraft(effectiveStages(settings.workflow.stages, settings)),
  moveTo: [...settings.workflow.jira.moveTo],
  draft: settings.workflow.pullRequests.draft,
  workflows: namedWorkflows(settings).map(({ id, name, stages }) => ({
    id,
    name,
    stages: stagesDraft(effectiveStages(stages, settings)),
  })),
});

/** Which workflow the editor shows: the default, or the one at this place beside it. */
export type WorkflowSlot = number | undefined;

/** Where a workflow's stages sit in the form, which names its fields from there. */
export type StagesBase = 'stages' | `workflows[${number}].stages`;

export const stagesBase = (at: WorkflowSlot): StagesBase =>
  at === undefined ? 'stages' : `workflows[${at}].stages`;

export const stagesOf = (draft: WorkflowDraft, at: WorkflowSlot) =>
  at === undefined ? draft.stages : (draft.workflows[at]?.stages ?? []);

const stagesValue = (stages: readonly StageDraft[]) =>
  stages.map(({ commands, ...stage }) => ({ ...stage, commands: lines(commands) }));

/**
 * The workflow at `at` in the shape a workflow file and the setting have, whether or not it's valid
 * yet. One beside the default has the default's Jira and pull request rules, as work following it
 * does.
 */
const workflowValue = (draft: WorkflowDraft, at?: WorkflowSlot) => ({
  stages: stagesValue(stagesOf(draft, at)),
  jira: { moveTo: [...draft.moveTo] },
  pullRequests: { draft: draft.draft },
});

const draftValue = (draft: WorkflowDraft) => ({
  workflow: workflowValue(draft),
  workflows: draft.workflows.map(({ id, name, stages }) => ({
    id,
    name,
    stages: stagesValue(stages),
  })),
});

const DraftSchema = z.object({ workflow: WorkflowConfigSchema, workflows: WorkflowsSchema });

export const parseWorkflowDraft = (draft: WorkflowDraft) =>
  DraftSchema.safeParse(draftValue(draft));

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

// The Jira keys' workflows, without the keys whose workflow is removed: untouched when none is,
// and unset once none are left.
const keptJiraWorkflows = (
  jiraWorkflows: SettingsValues['jiraWorkflows'],
  removed: ReadonlySet<string>,
): Pick<SettingsValues, 'jiraWorkflows'> => {
  if (!jiraWorkflows) return {};

  const keys = Object.entries(jiraWorkflows).filter(([, id]) => !removed.has(id));

  if (keys.length === Object.keys(jiraWorkflows).length) return { jiraWorkflows };

  return keys.length ? { jiraWorkflows: Object.fromEntries(keys) } : {};
};

/**
 * The settings with the draft's workflows in them. The ones beside the default stay unset, so a
 * profile keeps following the ones Visor ships, until the draft changes one of them or which there
 * are. A Jira key whose workflow the draft removed goes back to the default. A split lane
 * Orchestrator off hides is put back, so turning it off and saving keeps the owner's lane.
 */
export const withWorkflows = (
  settings: SettingsValues,
  saving: z.infer<typeof DraftSchema>,
): SettingsValues => {
  const { workflows: before, jiraWorkflows, ...rest } = settings;
  const named = namedWorkflows(settings);

  const shown = WorkflowsSchema.safeParse(
    named.map((workflow) => ({
      ...workflow,
      stages: effectiveStages(workflow.stages, settings),
    })),
  ).data;

  const kept = before !== undefined || !same(saving.workflows, shown);
  const ids = new Set(saving.workflows.map((workflow) => workflow.id));
  const removed = new Set(named.map((workflow) => workflow.id).filter((id) => !ids.has(id)));

  const workflows = saving.workflows.map((workflow) => ({
    ...workflow,
    stages: withHiddenLane(
      workflow.stages,
      named.find((other) => other.id === workflow.id)?.stages ?? [],
      settings,
    ),
  }));

  return {
    ...rest,
    workflow: {
      ...saving.workflow,
      stages: withHiddenLane(saving.workflow.stages, settings.workflow.stages, settings),
    },
    ...(kept ? { workflows } : {}),
    ...keptJiraWorkflows(jiraWorkflows, removed),
  };
};

/**
 * What's wrong with the workflows as they'd save, once a split lane Orchestrator off hides is put
 * back, like a stage added under the same name as one of its own.
 */
export const savingProblem = (draft: WorkflowDraft, settings: SettingsValues) => {
  const parsed = parseWorkflowDraft(draft);

  if (!parsed.success || settings.orchestrator) return undefined;

  const saving = withWorkflows(settings, parsed.data);

  const issue =
    WorkflowConfigSchema.safeParse(saving.workflow).error?.issues[0] ??
    WorkflowsSchema.safeParse(saving.workflows ?? []).error?.issues[0];

  return issue && `With the split lane Orchestrator hides put back: ${issue.message}`;
};

// A stage's settings as the form labels them.
const STAGE_FIELDS: Record<string, string> = {
  id: 'id',
  name: 'name',
  instructions: 'instructions',
  commands: 'commands',
  enabled: '"Run this stage"',
  readOnly: '"Read-only"',
  skippable: '"The first stage can leave it out"',
  requiresPullRequest: '"Needs a pull request to finish"',
  requiresApproval: '"Wait for approval in Auto"',
  movesJira: '"Jira tickets can move here"',
  returnsTo: '"Can go back to"',
  position: 'place on the canvas',
  kind: '"What this stage does"',
  lane: 'place in the split lane',
  handsBackAfter: '"A run hands back after"',
  council: '"Council"',
};

// The workflow's own settings as the form labels them, by their path.
const FIELDS: Record<string, string> = {
  stages: 'Stages',
  jira: 'Jira settings',
  'jira.moveTo': 'Statuses tickets can move to',
  pullRequests: 'Pull request settings',
  'pullRequests.draft': 'Open pull requests as drafts',
};

const KINDS: Record<string, string> = {
  string: 'text',
  boolean: 'true or false',
  array: 'a list',
  object: 'a group of settings',
  number: 'a number',
  int: 'a whole number',
};

const valueAt = (input: unknown, path: readonly PropertyKey[]) =>
  path.reduce<unknown>(
    (value, key) => (value && typeof value === 'object' ? Reflect.get(value, key) : undefined),
    input,
  );

// What a stage is called in a message: its name, or its place when it has none yet.
const stageTitle = (input: unknown, index: number) => {
  const name = valueAt(input, ['stages', index, 'name']);

  return typeof name === 'string' && name.trim() ? name.trim() : `Stage ${index + 1}`;
};

// What a workflow beside the default is called in a message, like its stage's.
const workflowTitle = (input: unknown, index: number) => {
  const name = valueAt(input, ['workflows', index, 'name']);

  return typeof name === 'string' && name.trim() ? name.trim() : `Workflow ${index + 2}`;
};

// Names one workflow's setting, like "Review instructions" or "Statuses tickets can move to".
const ownLabel = (path: readonly PropertyKey[], input: unknown) => {
  const [field, index, detail] = path;

  if (field === 'stages' && typeof index === 'number')
    return `${stageTitle(input, index)} ${STAGE_FIELDS[String(detail)] ?? 'settings'}`;

  return FIELDS[`${String(field)}.${String(index)}`] ?? FIELDS[String(field)];
};

// Names the setting an issue is about. One in a workflow beside the default says which, like
// "Review instructions in Hotfix" or "Hotfix name"; too many of them says so on its own.
const fieldLabel = (path: readonly PropertyKey[], input: unknown) => {
  const [first, at, ...rest] = path;

  // A file is one workflow; the draft has the default's under `workflow`.
  if (first === 'workflow') return ownLabel(path.slice(1), valueAt(input, ['workflow']));

  if (first !== 'workflows') return ownLabel(path, input);

  if (typeof at !== 'number') return undefined;

  const title = workflowTitle(input, at);
  const [field] = rest;

  if (field === 'name' || field === 'id') return `${title} ${field}`;

  const label = ownLabel(rest, valueAt(input, ['workflows', at]));

  return label && `${label} in ${title}`;
};

// What's wrong, in plain words: a type the schema only calls "Invalid input" says what's expected.
const issueText = ({ issues: [issue] }: z.core.$ZodError, input: unknown) => {
  if (!issue) return 'Check the workflow.';

  const name = fieldLabel(issue.path, input);

  if (!name) return issue.message;

  if (issue.code !== 'invalid_type') return `${name}: ${issue.message}`;

  return valueAt(input, issue.path) === undefined
    ? `It has no ${name}.`
    : `${name} should be ${KINDS[issue.expected] ?? 'something else'}.`;
};

const stageFieldName = (base: StagesBase, index: PropertyKey | undefined, detail: unknown) =>
  typeof index === 'number' && detail !== undefined ? `${base}[${index}].${String(detail)}` : base;

/**
 * The form field an issue is about, by the name the form gives it: a stage's own field, like
 * `stages[2].name` or `workflows[0].stages[2].name`, a workflow's stages as a whole, a workflow's
 * name, the workflows beside the default as a whole, or a list like `moveTo`.
 */
const fieldName = (path: readonly PropertyKey[]) => {
  const [first, at, field, index, detail] = path;

  if (first === 'workflows') {
    if (typeof at !== 'number') return 'workflows';

    return field === 'stages'
      ? stageFieldName(stagesBase(at), index, detail)
      : `workflows[${at}].${String(field)}`;
  }

  const [own, ownIndex, ownDetail] = first === 'workflow' ? path.slice(1) : path;

  if (own === 'stages') return stageFieldName('stages', ownIndex, ownDetail);

  return own === 'jira' ? String(ownIndex) : String(own);
};

/** The first problem with one field of the draft, named as the form names it, like `moveTo`. */
export const workflowFieldError = (draft: WorkflowDraft, name: string) =>
  parseWorkflowDraft(draft).error?.issues.find((issue) => fieldName(issue.path) === name)?.message;

/** Why the draft can't save: what's wrong with it, or that it's what's saved already. */
export const workflowProblem = (draft: WorkflowDraft, saved: WorkflowDraft) => {
  const parsed = parseWorkflowDraft(draft);

  if (!parsed.success) return issueText(parsed.error, draftValue(draft));

  return same(parsed.data, parseWorkflowDraft(saved).data) ? 'Change the workflow.' : undefined;
};

/** The largest file Import reads: a saved workflow is far smaller, even spaced out. */
export const WORKFLOW_FILE_LIMIT = 64 * 1024;

export const WORKFLOW_FILE_TOO_BIG =
  'That file is too big for a workflow, which fits in 64 KB. Pick a workflow file, like the example in the docs.';

/** A workflow file's contents, or why it isn't one. */
export const readWorkflowFile = (
  text: string,
): { workflow: WorkflowConfig } | { error: string } => {
  let json: unknown;

  try {
    json = JSON.parse(text);
  } catch {
    return { error: "That file isn't JSON. Pick a workflow file, like the example in the docs." };
  }

  const parsed = WorkflowConfigSchema.safeParse(json);

  return parsed.success
    ? { workflow: parsed.data }
    : { error: `That file isn't a Visor workflow. ${issueText(parsed.error, json)}` };
};

/**
 * The workflow at `at` as a workflow file, which Import reads back. One beside the default takes
 * the default's Jira and pull request rules, so the file is a whole workflow.
 */
export const workflowFile = (draft: WorkflowDraft, at?: WorkflowSlot) =>
  `${JSON.stringify(workflowValue(draft, at), null, 2)}\n`;

// Eight random letters and digits, so an id is never one an earlier stage had.
const randomPart = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => (byte % 36).toString(36)).join(
    '',
  );

/**
 * An id for a new stage that no other has. It doesn't come from the name, so a stage removed and
 * saved never comes back under its old id for work still planned with it.
 */
export const newStageId = (taken: readonly string[], part = randomPart) => {
  for (;;) {
    const id = `stage-${part()}`;

    if (!taken.includes(id)) return id;
  }
};

// The longest name a stage or a workflow takes.
const NAME_LIMIT = 40;

// A name none of `names` has, ignoring case, like "New stage 2", cut to fit with its number.
const freeName = (name: string, names: readonly string[]) => {
  const taken = new Set(names.map((each) => each.trim().toLowerCase()));

  for (let count = 1; ; count++) {
    const number = count === 1 ? '' : ` ${count}`;
    const candidate = `${name.slice(0, NAME_LIMIT - number.length).trim()}${number}`;

    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
};

const stageNames = (stages: readonly StageDraft[]) => stages.map((stage) => stage.name);

const blankStage = (id: string, name: string): StageDraft => ({
  id,
  name,
  instructions: '',
  commands: '',
  enabled: true,
  readOnly: false,
  skippable: false,
  requiresPullRequest: false,
  movesJira: false,
  returnsTo: [],
});

/** Adds a stage at the end, with a free name and an id of its own. */
export const addStage = (stages: readonly StageDraft[]) => {
  const name = freeName('New stage', stageNames(stages));

  const stage = blankStage(newStageId(stages.map((each) => each.id)), name);

  return { stages: [...stages, stage], id: stage.id };
};

/** Puts a copy of the stage after it, under a name and id of its own. */
export const duplicateStage = (stages: readonly StageDraft[], id: string) => {
  const at = stages.findIndex((stage) => stage.id === id);
  const original = stages[at];

  // The split lane has one of each of its stages, so they aren't copied.
  if (!original || original.lane) return { stages: [...stages], id };

  const name = freeName(`${original.name.trim()} copy`, stageNames(stages));
  // Without a place of its own, the canvas puts the copy beside the original, not on top of it.
  const { position: _position, ...rest } = original;

  const copy: StageDraft = {
    ...rest,
    id: newStageId(stages.map((stage) => stage.id)),
    name,
    returnsTo: [...original.returnsTo],
  };

  return { stages: stages.toSpliced(at + 1, 0, copy), id: copy.id };
};

// Somewhere a stage can go back to: one that changes files, or the one that starts runs, which
// sends a part back to its run.
const reachable = (stage: StageDraft) => !stage.readOnly || stage.kind === 'runs';

// Every stage going back only to earlier ones that can change files, as the workflow allows.
const keepReturns = (stages: readonly StageDraft[]) =>
  stages.map((stage, index) => {
    const earlier = stages.slice(0, index).filter(reachable);
    const returnsTo = stage.returnsTo.filter((id) => earlier.some((other) => other.id === id));

    return returnsTo.length === stage.returnsTo.length ? stage : { ...stage, returnsTo };
  });

/**
 * Removes the stage, and from where other stages go back to and a run hands back after. The split
 * lane's stages stay: turning its Split stage off is how a workflow stops splitting.
 */
export const removeStage = (stages: readonly StageDraft[], id: string) => {
  if (stages.some((stage) => stage.id === id && stage.lane)) return [...stages];

  return stages
    .filter((stage) => stage.id !== id)
    .map(({ handsBackAfter, ...stage }) => ({
      ...stage,
      returnsTo: stage.returnsTo.filter((target) => target !== id),
      ...(handsBackAfter && handsBackAfter !== id ? { handsBackAfter } : {}),
    }));
};

/**
 * Whether moving the stage `by` places keeps it in its own lane: a split lane stage stops at the
 * lane's ends.
 */
export const canMove = (stages: readonly StageDraft[], id: string, by: -1 | 1) => {
  const from = stages.findIndex((stage) => stage.id === id);
  const next = stages[from + by];

  return Boolean(stages[from]?.lane ? next?.lane : next);
};

// Where a stage moving `by` places from `from` goes once taken out: the next place, or for one
// outside the split lane that would land in it, past the whole lane.
const moveTarget = (stages: readonly StageDraft[], from: number, by: -1 | 1) => {
  const into = from + by;

  if (stages[from]?.lane || !stages[into]?.lane) return into;

  const lane = stages.flatMap((stage, index) => (stage.lane && index !== from ? [index] : []));

  // Taken out from before the lane, every lane stage sits a place earlier.
  return by === 1 ? (lane.at(-1) ?? into) : (lane[0] ?? into);
};

/**
 * Moves the stage `by` places, dropping where stages went back to that's no longer earlier. A
 * split lane stage moves within the lane; another stage moves past the whole lane, never into it.
 */
export const moveStage = (stages: readonly StageDraft[], id: string, by: -1 | 1) => {
  const from = stages.findIndex((stage) => stage.id === id);
  const moving = stages[from];

  if (!moving || !canMove(stages, id, by)) return [...stages];

  const rest = stages.toSpliced(from, 1);

  return keepReturns(rest.toSpliced(moveTarget(stages, from, by), 0, moving));
};

/**
 * Whether the stage can go directly after `after`: a split lane stage only after another, and any
 * other stage not inside the lane.
 */
export const canPlaceAfter = (stages: readonly StageDraft[], id: string, after: string) => {
  const moving = stages.find((stage) => stage.id === id);
  const rest = stages.filter((stage) => stage.id !== id);
  const at = rest.findIndex((stage) => stage.id === after);

  if (!moving || at < 0) return false;

  return moving.lane ? Boolean(rest[at]?.lane) : !(rest[at]?.lane && rest[at + 1]?.lane);
};

/**
 * Puts the stage directly after `after`, as drawing the canvas's next line to it does, dropping
 * where stages went back to that's no longer earlier. Nothing moves into or out of the split lane.
 */
export const placeAfter = (stages: readonly StageDraft[], id: string, after: string) => {
  if (!canPlaceAfter(stages, id, after)) return [...stages];

  const moving = stages.find((stage) => stage.id === id);
  const rest = stages.filter((stage) => stage.id !== id);
  const at = rest.findIndex((stage) => stage.id === after);

  return moving ? keepReturns(rest.toSpliced(at + 1, 0, moving)) : [...stages];
};

/**
 * What a split lane stage does; the work itself is none. Only one that starts runs hands back, and
 * only the work runs a council.
 */
export const setStageKind = (stages: readonly StageDraft[], id: string, kind: StageDraft['kind']) =>
  keepReturns(
    stages.map((stage) => {
      if (stage.id !== id) return stage;

      const { kind: _kind, handsBackAfter, council, ...rest } = stage;

      return {
        ...rest,
        ...(kind ? { kind } : { ...(council ? { council } : {}) }),
        ...(kind === 'runs' && handsBackAfter ? { handsBackAfter } : {}),
      };
    }),
  );

/** The stage a run hands back after, or none for the last stage the split lane stands in for. */
export const setHandsBackAfter = (
  stages: readonly StageDraft[],
  id: string,
  after: string | undefined,
) =>
  stages.map((stage) => {
    if (stage.id !== id) return stage;

    const { handsBackAfter: _after, ...rest } = stage;

    return after ? { ...rest, handsBackAfter: after } : rest;
  });

/** The council Visor proposes when work reaches the stage, or none. */
export const setStageCouncil = (
  stages: readonly StageDraft[],
  id: string,
  council: string | undefined,
) =>
  stages.map((stage) => {
    if (stage.id !== id) return stage;

    const { council: _council, ...rest } = stage;

    return council ? { ...rest, council } : rest;
  });

export type StageRule =
  'enabled' | 'readOnly' | 'skippable' | 'requiresPullRequest' | 'requiresApproval' | 'movesJira';

/** The stage's rules: a read-only one stops being somewhere others can go back to. */
export const setStageRule = (
  stages: readonly StageDraft[],
  id: string,
  rule: StageRule,
  value: boolean,
) =>
  keepReturns(
    stages.map((stage) => {
      if (stage.id !== id) return stage;

      if (rule === 'requiresApproval' && !value) {
        const { requiresApproval: _requiresApproval, ...rest } = stage;

        return rest;
      }

      return { ...stage, [rule]: value };
    }),
  );

/** Earlier stages that can change files, which the stage at `index` may go back to. */
export const returnChoices = (stages: readonly StageDraft[], index: number) =>
  stages.slice(0, index).filter(reachable);

/**
 * Lets the stage go back to `target`, or stops it, in the order the stages run. Only an earlier
 * stage that can change files can be one.
 */
export const setReturn = (
  stages: readonly StageDraft[],
  id: string,
  target: string,
  on: boolean,
) => {
  const index = stages.findIndex((stage) => stage.id === id);
  const choices = returnChoices(stages, index).map((stage) => stage.id);

  return stages.map((stage) =>
    stage.id === id
      ? {
          ...stage,
          returnsTo: choices.filter((each) =>
            each === target ? on : stage.returnsTo.includes(each),
          ),
        }
      : stage,
  );
};

// The furthest a stage can sit from the canvas's middle, as the workflow allows.
const CANVAS_LIMIT = 100_000;

const canvasNumber = (value: number) =>
  Math.min(CANVAS_LIMIT, Math.max(-CANVAS_LIMIT, Math.round(value)));

/** Each stage at the place given for it on the canvas, in whole numbers, and the rest as they were. */
export const placeStages = (
  stages: readonly StageDraft[],
  places: ReadonlyMap<string, { x: number; y: number }>,
) =>
  stages.map((stage) => {
    const place = places.get(stage.id);

    return place
      ? { ...stage, position: { x: canvasNumber(place.x), y: canvasNumber(place.y) } }
      : stage;
  });

/** Every stage back in the canvas's own layout, as Tidy up does. */
export const tidyStages = (stages: readonly StageDraft[]) =>
  stages.map(({ position: _position, ...stage }) => stage);

export type StageTag = { label: string; kind?: 'worktree' };

const KIND_TAGS = { split: 'Waits for Start', runs: 'Starts runs' } as const;

// The rules a stage's tags show, in the order they show.
const RULE_TAGS = [
  ['readOnly', 'Read-only'],
  ['skippable', 'Can skip'],
  ['requiresApproval', 'Approval'],
  ['requiresPullRequest', 'Needs PR'],
  ['movesJira', 'Jira'],
] as const;

/**
 * Whether the stage is where the worktree is made: the first that can change files on the way
 * through the fork its lane is on, or either way for a stage that runs both ways.
 */
export const makesWorktree = (stages: readonly StageDraft[], index: number) => {
  const stage = stages[index];
  const lanes = stageLanes(stages);
  const ways: StageLane[] = lanes[index] ? [lanes[index]] : ['here', 'split'];

  return ways.some(
    (way) =>
      stages.find((each, at) => (lanes[at] ?? way) === way && each.enabled && !each.readOnly) ===
      stage,
  );
};

/** The short tags the stage list shows for a stage's rules. */
export const stageTags = (stages: readonly StageDraft[], index: number): StageTag[] => {
  const stage = stages[index];

  if (!stage) return [];

  const checks = lines(stage.commands).length;

  const labels = [
    stage.kind && KIND_TAGS[stage.kind],
    !stage.enabled && 'Off',
    ...RULE_TAGS.map(([rule, label]) => stage[rule] && label),
    stage.council && 'Council',
    checks > 0 && (checks === 1 ? '1 check' : `${checks} checks`),
  ];

  return [
    ...labels.flatMap((label) => (label ? [{ label }] : [])),
    ...(makesWorktree(stages, index) ? [{ label: 'Worktree', kind: 'worktree' as const }] : []),
  ];
};

/** What the stage list calls a stage, even one the owner hasn't named yet. */
export const stageLabel = (stage: StageDraft) => stage.name.trim() || fallbackStageName(stage.id);

/** The stage the form opens on: the first that runs. */
export const firstPicked = (stages: readonly StageDraft[]) =>
  (stages.find((stage) => stage.enabled) ?? stages[0] ?? DEFAULT_WORKFLOW.stages[0])?.id;

// Room after the name for a hyphen and the random part.
const RANDOM_ROOM = 9;

/**
 * An id for a new workflow: its name, readable, then a random part. Jira keys, projects and work
 * name a workflow by it, so one removed and saved never comes back under its id for them.
 */
export const workflowId = (name: string, taken: readonly string[], part = randomPart) => {
  const base =
    name
      .normalize('NFKD')
      // Accents come apart from their letters, which stay.
      .replaceAll(/\p{M}/gu, '')
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replace(/^[^a-z]+/, '')
      .slice(0, STAGE_ID_LIMIT - RANDOM_ROOM)
      .replace(/-+$/, '') || 'workflow';

  for (;;) {
    const id = `${base}-${part()}`;

    if (id !== DEFAULT_WORKFLOW_ID && !taken.includes(id)) return id;
  }
};

const workflowNames = (workflows: readonly NamedWorkflowDraft[]) => [
  DEFAULT_WORKFLOW_NAME,
  ...workflows.map((workflow) => workflow.name),
];

// A workflow under a free name, with an id of its own, after the one at `after`.
const placeWorkflow = (
  {
    workflows,
    stages,
    name,
    after,
  }: Omit<NamedWorkflowDraft, 'id'> & {
    workflows: readonly NamedWorkflowDraft[];
    after: number;
  },
  saved: readonly string[],
) => {
  const free = freeName(name, workflowNames(workflows));

  const workflow: NamedWorkflowDraft = {
    id: workflowId(free, [...workflows.map((each) => each.id), ...saved]),
    name: free,
    stages: stages.map((stage) => ({ ...stage, returnsTo: [...stage.returnsTo] })),
  };

  return { workflows: workflows.toSpliced(after, 0, workflow), id: workflow.id };
};

/**
 * Adds a workflow at the end, named "New workflow" or the next free one, starting with the
 * default's stages.
 */
export const addWorkflow = (draft: WorkflowDraft, saved: readonly string[] = []) =>
  placeWorkflow(
    {
      workflows: draft.workflows,
      name: 'New workflow',
      stages: draft.stages,
      after: draft.workflows.length,
    },
    saved,
  );

/** Puts a copy of the workflow at `at` after it, named "<name> copy" or the next free one. */
export const duplicateWorkflow = (
  draft: WorkflowDraft,
  at: WorkflowSlot,
  saved: readonly string[] = [],
) => {
  const name = at === undefined ? DEFAULT_WORKFLOW_NAME : (draft.workflows[at]?.name.trim() ?? '');

  return placeWorkflow(
    {
      workflows: draft.workflows,
      name: `${name} copy`,
      stages: stagesOf(draft, at),
      after: at === undefined ? 0 : at + 1,
    },
    saved,
  );
};

const SHIPPED_STAGES = SHIPPED_WORKFLOWS[0]?.stages ?? DEFAULT_WORKFLOW.stages;

/** Why the workflow at `at` can't take this name, like another one having it. */
export const renameProblem = (
  workflows: readonly NamedWorkflowDraft[],
  at: number,
  name: string,
) => {
  // Only the names matter here, so each workflow stands on the shipped one's stages, which are
  // always valid, and a problem with its own stages can't hide one with a name.
  const standIns = workflows.map((workflow, index) => ({
    id: workflow.id,
    name: index === at ? name : workflow.name,
    stages: SHIPPED_STAGES,
  }));

  return WorkflowsSchema.safeParse(standIns).error?.issues.find((issue) => issue.path[1] === 'name')
    ?.message;
};

/** The workflow Visor ships under this id, which its own reset button restores. */
export const shippedWorkflow = (id: string): NamedWorkflow | undefined =>
  SHIPPED_WORKFLOWS.find((workflow) => workflow.id === id);
