import {
  DEFAULT_WORKFLOW,
  DEFAULT_WORKFLOW_ID,
  DEFAULT_WORKFLOW_NAME,
  type NamedWorkflow,
  SHIPPED_WORKFLOWS,
  STAGE_ID_LIMIT,
  WorkflowsSchema,
} from '@visor/shared/workflow-config';

import {
  type NamedWorkflowDraft,
  stagesOf,
  type WorkflowDraft,
  type WorkflowSlot,
} from './workflow-draft';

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
export const freeName = (name: string, names: readonly string[]) => {
  const taken = new Set(names.map((each) => each.trim().toLowerCase()));

  for (let count = 1; ; count++) {
    const number = count === 1 ? '' : ` ${count}`;
    const candidate = `${name.slice(0, NAME_LIMIT - number.length).trim()}${number}`;

    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
};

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
