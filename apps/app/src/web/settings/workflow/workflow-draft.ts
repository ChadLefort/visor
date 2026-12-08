import type { SettingsValues } from '@visor/shared/settings/settings';
import {
  DEFAULT_WORKFLOW,
  DEFAULT_WORKFLOW_ID,
  DEFAULT_WORKFLOW_NAME,
  effectiveStages,
  fallbackStageName,
  namedWorkflows,
  SHIPPED_WORKFLOWS,
  STAGE_ID_LIMIT,
  stageLanes,
  WORKFLOW_NAME_LIMIT,
  WorkflowConfigSchema,
  WorkflowsSchema,
} from '@visor/shared/workflow/workflow-config';
import type {
  NamedWorkflow,
  StageLane,
  WorkflowConfig,
  WorkflowSettings,
  WorkflowStage,
} from '@visor/shared/workflow/workflow-config';
import * as z from 'zod/mini';

import { withHiddenLane } from './stage-lanes';

export type StageDraft = Omit<WorkflowStage, 'commands'> & { commands: string };

export type NamedWorkflowDraft = { id: string; name: string; stages: StageDraft[] };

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

export type WorkflowSlot = number | undefined;

export type StagesBase = 'stages' | `workflows[${number}].stages`;

export const stagesBase = (at: WorkflowSlot): StagesBase =>
  at === undefined ? 'stages' : `workflows[${at}].stages`;

export const stagesOf = (draft: WorkflowDraft, at: WorkflowSlot) =>
  at === undefined ? draft.stages : (draft.workflows[at]?.stages ?? []);

const stagesValue = (stages: readonly StageDraft[]) =>
  stages.map(({ commands, ...stage }) => ({ ...stage, commands: lines(commands) }));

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

export const savingProblem = (draft: WorkflowDraft, settings: SettingsValues) => {
  const parsed = parseWorkflowDraft(draft);

  if (!parsed.success || settings.orchestrator) return undefined;

  const saving = withWorkflows(settings, parsed.data);

  const issue =
    WorkflowConfigSchema.safeParse(saving.workflow).error?.issues[0] ??
    WorkflowsSchema.safeParse(saving.workflows ?? []).error?.issues[0];

  return issue && `With the split lane Orchestrator hides put back: ${issue.message}`;
};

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

const stageTitle = (input: unknown, index: number) => {
  const name = valueAt(input, ['stages', index, 'name']);

  return typeof name === 'string' && name.trim() ? name.trim() : `Stage ${index + 1}`;
};

const workflowTitle = (input: unknown, index: number) => {
  const name = valueAt(input, ['workflows', index, 'name']);

  return typeof name === 'string' && name.trim() ? name.trim() : `Workflow ${index + 2}`;
};

const ownLabel = (path: readonly PropertyKey[], input: unknown) => {
  const [field, index, detail] = path;

  if (field === 'stages' && typeof index === 'number') {
    return `${stageTitle(input, index)} ${STAGE_FIELDS[String(detail)] ?? 'settings'}`;
  }

  return FIELDS[`${String(field)}.${String(index)}`] ?? FIELDS[String(field)];
};

const fieldLabel = (path: readonly PropertyKey[], input: unknown) => {
  const [first, at, ...rest] = path;

  if (first === 'workflow') return ownLabel(path.slice(1), valueAt(input, ['workflow']));

  if (first !== 'workflows') return ownLabel(path, input);

  if (typeof at !== 'number') return undefined;

  const title = workflowTitle(input, at);
  const [field] = rest;

  if (field === 'name' || field === 'id') return `${title} ${field}`;

  const label = ownLabel(rest, valueAt(input, ['workflows', at]));

  return label && `${label} in ${title}`;
};

const issueText = ({ issues: [issue] }: z.core.$ZodError, input: unknown) => {
  if (!issue) return 'Check the workflow.';

  const name = fieldLabel(issue.path, input);

  if (!name) return issue.message;

  if (issue.code !== 'invalid_type') return `${name}: ${issue.message}`;

  return valueAt(input, issue.path) === undefined
    ? `It has no ${name}.`
    : `${name} should be ${KINDS[issue.expected] ?? 'something else'}.`;
};

const stageFieldName = (
  base: StagesBase,
  index: PropertyKey | undefined,
  detail: PropertyKey | undefined,
) =>
  typeof index === 'number' && detail !== undefined ? `${base}[${index}].${String(detail)}` : base;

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

export const workflowFieldError = (draft: WorkflowDraft, name: string) =>
  parseWorkflowDraft(draft).error?.issues.find((issue) => fieldName(issue.path) === name)?.message;

export const workflowProblem = (draft: WorkflowDraft, saved: WorkflowDraft) => {
  const parsed = parseWorkflowDraft(draft);

  if (!parsed.success) return issueText(parsed.error, draftValue(draft));

  return same(parsed.data, parseWorkflowDraft(saved).data) ? 'Change the workflow.' : undefined;
};

export const WORKFLOW_FILE_LIMIT = 64 * 1024;

export const WORKFLOW_FILE_TOO_BIG =
  'That file is too big for a workflow, which fits in 64 KB. Pick a workflow file, like the example in the docs.';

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

export const workflowFile = (draft: WorkflowDraft, at?: WorkflowSlot) =>
  `${JSON.stringify(workflowValue(draft, at), null, 2)}\n`;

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

const freeName = (name: string, names: readonly string[]) => {
  const taken = new Set(names.map((each) => each.trim().toLowerCase()));

  for (let count = 1; ; count++) {
    const number = count === 1 ? '' : ` ${count}`;
    const candidate = `${name.slice(0, WORKFLOW_NAME_LIMIT - number.length).trim()}${number}`;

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

export const addStage = (stages: readonly StageDraft[]) => {
  const name = freeName('New stage', stageNames(stages));

  const stage = blankStage(newStageId(stages.map((each) => each.id)), name);

  return { stages: [...stages, stage], id: stage.id };
};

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

const keepReturns = (stages: readonly StageDraft[]) =>
  stages.map((stage, index) => {
    const earlier = stages.slice(0, index).filter(reachable);
    const returnsTo = stage.returnsTo.filter((id) => earlier.some((other) => other.id === id));

    return returnsTo.length === stage.returnsTo.length ? stage : { ...stage, returnsTo };
  });

/** The split lane's stages stay: turning its Split stage off is how a workflow stops splitting. */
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

export const canMove = (stages: readonly StageDraft[], id: string, by: -1 | 1) => {
  const from = stages.findIndex((stage) => stage.id === id);
  const next = stages[from + by];

  return Boolean(stages[from]?.lane ? next?.lane : next);
};

const moveTarget = (stages: readonly StageDraft[], from: number, by: -1 | 1) => {
  const into = from + by;

  if (stages[from]?.lane || !stages[into]?.lane) return into;

  const lane = stages.flatMap((stage, index) => (stage.lane && index !== from ? [index] : []));

  // Taken out from before the lane, every lane stage sits a place earlier.
  return by === 1 ? (lane.at(-1) ?? into) : (lane[0] ?? into);
};

export const moveStage = (stages: readonly StageDraft[], id: string, by: -1 | 1) => {
  const from = stages.findIndex((stage) => stage.id === id);
  const moving = stages[from];

  if (!moving || !canMove(stages, id, by)) return [...stages];

  const rest = stages.toSpliced(from, 1);

  return keepReturns(rest.toSpliced(moveTarget(stages, from, by), 0, moving));
};

export const canPlaceAfter = (stages: readonly StageDraft[], id: string, after: string) => {
  const moving = stages.find((stage) => stage.id === id);
  const rest = stages.filter((stage) => stage.id !== id);
  const at = rest.findIndex((stage) => stage.id === after);

  if (!moving || at < 0) return false;

  return moving.lane ? Boolean(rest[at]?.lane) : !(rest[at]?.lane && rest[at + 1]?.lane);
};

export const placeAfter = (stages: readonly StageDraft[], id: string, after: string) => {
  if (!canPlaceAfter(stages, id, after)) return [...stages];

  const moving = stages.find((stage) => stage.id === id);
  const rest = stages.filter((stage) => stage.id !== id);
  const at = rest.findIndex((stage) => stage.id === after);

  return moving ? keepReturns(rest.toSpliced(at + 1, 0, moving)) : [...stages];
};

export const setStageKind = (stages: readonly StageDraft[], id: string, kind: StageDraft['kind']) =>
  keepReturns(
    stages.map((stage) => {
      if (stage.id !== id) return stage;

      const { kind: _kind, handsBackAfter, council, ...rest } = stage;

      return {
        ...rest,
        ...(kind ? { kind } : council ? { council } : {}),
        ...(kind === 'runs' && handsBackAfter ? { handsBackAfter } : {}),
      };
    }),
  );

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

export const returnChoices = (stages: readonly StageDraft[], index: number) =>
  stages.slice(0, index).filter(reachable);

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

const CANVAS_LIMIT = 100_000;

const canvasNumber = (value: number) =>
  Math.min(CANVAS_LIMIT, Math.max(-CANVAS_LIMIT, Math.round(value)));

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

export const tidyStages = (stages: readonly StageDraft[]) =>
  stages.map(({ position: _position, ...stage }) => stage);

export type StageTag = { label: string; kind?: 'worktree' };

const KIND_TAGS = { split: 'Waits for Start', runs: 'Starts runs' } as const;

const RULE_TAGS = [
  ['readOnly', 'Read-only'],
  ['skippable', 'Can skip'],
  ['requiresApproval', 'Approval'],
  ['requiresPullRequest', 'Needs PR'],
  ['movesJira', 'Jira'],
] as const;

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

export const stageLabel = (stage: StageDraft) => stage.name.trim() || fallbackStageName(stage.id);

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

export const shippedWorkflow = (id: string): NamedWorkflow | undefined =>
  SHIPPED_WORKFLOWS.find((workflow) => workflow.id === id);
