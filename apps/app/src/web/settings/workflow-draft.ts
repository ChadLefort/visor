import type { SettingsValues } from '@visor/shared/settings';
import {
  DEFAULT_WORKFLOW,
  DEFAULT_WORKFLOW_NAME,
  effectiveStages,
  namedWorkflows,
  WorkflowConfigSchema,
  type WorkflowSettings,
  WorkflowsSchema,
  type WorkflowStage,
} from '@visor/shared/workflow-config';
import * as z from 'zod/mini';

import { same } from './draft';
import { freeName, workflowId } from './workflow-names';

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

export const lines = (text: string) =>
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

/** Stages as the form edits them. */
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
export const workflowValue = (draft: WorkflowDraft, at?: WorkflowSlot) => ({
  stages: stagesValue(stagesOf(draft, at)),
  jira: { moveTo: [...draft.moveTo] },
  pullRequests: { draft: draft.draft },
});

export const draftValue = (draft: WorkflowDraft) => ({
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

type Orchestrator = Pick<WorkflowSettings, 'orchestrator'>;

// A stage's ways back as saved, with the ones to the hidden lane put back in their saved order.
const returnsWith = (
  stage: WorkflowStage,
  saved: WorkflowStage | undefined,
  lane: ReadonlySet<string>,
  earlier: ReadonlySet<string>,
) => {
  const back = (saved?.returnsTo ?? []).filter((id) => lane.has(id) && earlier.has(id));

  if (!saved || back.every((id) => stage.returnsTo.includes(id))) return stage;

  const keep = new Set([...stage.returnsTo, ...back]);

  return {
    ...stage,
    returnsTo: [
      ...saved.returnsTo.filter((id) => keep.has(id)),
      ...stage.returnsTo.filter((id) => !saved.returnsTo.includes(id)),
    ],
  };
};

/**
 * The stages to save, with the split lane the saved ones have and Orchestrator off hides put back:
 * before the stage that followed it, or at the end once that one's gone, with the ways back to it.
 */
export const withHiddenLane = (
  stages: WorkflowStage[],
  saved: readonly WorkflowStage[],
  settings: Orchestrator,
): WorkflowStage[] => {
  const hidden = saved.filter((stage) => stage.lane);

  if (settings.orchestrator || !hidden.length || stages.some((stage) => stage.lane)) return stages;

  const next = saved
    .slice(saved.findLastIndex((stage) => stage.lane) + 1)
    .find((stage) => stages.some((other) => other.id === stage.id));

  const at = next ? stages.findIndex((stage) => stage.id === next.id) : stages.length;
  const ids = new Set([...stages, ...hidden].map((stage) => stage.id));

  // A run can't hand back after a stage removed while the lane was hidden.
  const lane = hidden.map(({ handsBackAfter, ...stage }) =>
    handsBackAfter && ids.has(handsBackAfter) ? { ...stage, handsBackAfter } : stage,
  );

  const all = [...stages.slice(0, at), ...lane, ...stages.slice(at)];
  const laneIds = new Set(lane.map((stage) => stage.id));

  return all.map((stage, index) =>
    stage.lane
      ? stage
      : returnsWith(
          stage,
          saved.find((other) => other.id === stage.id),
          laneIds,
          new Set(all.slice(0, index).map((other) => other.id)),
        ),
  );
};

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

/** The stage the form opens on: the first that runs. */
export const firstPicked = (stages: readonly StageDraft[]) =>
  (stages.find((stage) => stage.enabled) ?? stages[0] ?? DEFAULT_WORKFLOW.stages[0])?.id;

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
