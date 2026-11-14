import {
  DEFAULT_WORKFLOW,
  fallbackStageName,
  type WorkflowConfig,
  WorkflowConfigSchema,
  type WorkflowStage,
} from '@visor/shared/workflow-config';
import type * as z from 'zod/mini';

/** A stage as the Settings form edits it, with its commands as lines of text. */
export type StageDraft = Omit<WorkflowStage, 'commands'> & { commands: string };

/** The workflow as the Settings form edits it, with each stage's commands as lines of text. */
export type WorkflowDraft = { stages: StageDraft[]; moveTo: string[]; draft: boolean };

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

export const workflowDraft = (workflow: WorkflowConfig): WorkflowDraft => ({
  stages: workflow.stages.map(stageDraft),
  moveTo: [...workflow.jira.moveTo],
  draft: workflow.pullRequests.draft,
});

/** The draft in the shape a workflow file and the setting have, whether or not it's valid yet. */
export const workflowValue = (draft: WorkflowDraft) => ({
  stages: draft.stages.map(({ commands, ...stage }) => ({ ...stage, commands: lines(commands) })),
  jira: { moveTo: [...draft.moveTo] },
  pullRequests: { draft: draft.draft },
});

export const parseWorkflowDraft = (draft: WorkflowDraft) =>
  WorkflowConfigSchema.safeParse(workflowValue(draft));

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
  movesJira: '"Jira tickets can move here"',
  returnsTo: '"Can go back to"',
  position: 'place on the canvas',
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

// Names the setting an issue is about, like "Review instructions" or "Statuses tickets can move to".
const fieldLabel = (path: readonly PropertyKey[], input: unknown) => {
  const [field, index, detail] = path;

  if (field === 'stages' && typeof index === 'number')
    return `${stageTitle(input, index)} ${STAGE_FIELDS[String(detail)] ?? 'settings'}`;

  return FIELDS[`${String(field)}.${String(index)}`] ?? FIELDS[String(field)];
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

/**
 * The form field an issue is about, by the name the form gives it: a stage's own field, like
 * `stages[2].name`, the stages as a whole, or a list like `moveTo`.
 */
const fieldName = ([field, index, detail]: readonly PropertyKey[]) => {
  if (field === 'stages')
    return typeof index === 'number' && detail !== undefined
      ? `stages[${index}].${String(detail)}`
      : 'stages';

  return field === 'jira' ? String(index) : String(field);
};

/** The first problem with one field of the draft, named as the form names it, like `moveTo`. */
export const workflowFieldError = (draft: WorkflowDraft, name: string) =>
  parseWorkflowDraft(draft).error?.issues.find((issue) => fieldName(issue.path) === name)?.message;

/** Why the draft can't save: what's wrong with it, or that it's what's saved already. */
export const workflowProblem = (draft: WorkflowDraft, saved: WorkflowDraft) => {
  const parsed = parseWorkflowDraft(draft);

  if (!parsed.success) return issueText(parsed.error, workflowValue(draft));

  return JSON.stringify(parsed.data) === JSON.stringify(parseWorkflowDraft(saved).data)
    ? 'Change the workflow.'
    : undefined;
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

/** The draft as a workflow file, which Import reads back. */
export const workflowFile = (draft: WorkflowDraft) =>
  `${JSON.stringify(workflowValue(draft), null, 2)}\n`;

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

// A name no other stage has, ignoring case, like "New stage 2".
const freeName = (name: string, stages: readonly StageDraft[]) => {
  const taken = new Set(stages.map((stage) => stage.name.trim().toLowerCase()));

  for (let count = 1; ; count++) {
    const candidate = count === 1 ? name : `${name} ${count}`;

    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
};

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

/** Adds a stage at the end, with a free name and an id made from it. */
export const addStage = (stages: readonly StageDraft[]) => {
  const name = freeName('New stage', stages);

  const stage = blankStage(newStageId(stages.map((each) => each.id)), name);

  return { stages: [...stages, stage], id: stage.id };
};

/** Puts a copy of the stage after it, under a name and id of its own. */
export const duplicateStage = (stages: readonly StageDraft[], id: string) => {
  const at = stages.findIndex((stage) => stage.id === id);
  const original = stages[at];

  if (!original) return { stages: [...stages], id };

  const name = freeName(`${original.name.trim()} copy`.slice(0, 40), stages);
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

// Every stage going back only to earlier ones that can change files, as the workflow allows.
const keepReturns = (stages: readonly StageDraft[]) =>
  stages.map((stage, index) => {
    const earlier = stages.slice(0, index).filter((other) => !other.readOnly);
    const returnsTo = stage.returnsTo.filter((id) => earlier.some((other) => other.id === id));

    return returnsTo.length === stage.returnsTo.length ? stage : { ...stage, returnsTo };
  });

/** Removes the stage, and from where other stages go back to. */
export const removeStage = (stages: readonly StageDraft[], id: string) =>
  stages
    .filter((stage) => stage.id !== id)
    .map((stage) =>
      stage.returnsTo.includes(id)
        ? { ...stage, returnsTo: stage.returnsTo.filter((target) => target !== id) }
        : stage,
    );

/** Moves the stage `by` places, dropping where stages went back to that's no longer earlier. */
export const moveStage = (stages: readonly StageDraft[], id: string, by: -1 | 1) => {
  const from = stages.findIndex((stage) => stage.id === id);
  const to = from + by;
  const moving = stages[from];

  if (!moving || to < 0 || to >= stages.length) return [...stages];

  return keepReturns(stages.toSpliced(from, 1).toSpliced(to, 0, moving));
};

/**
 * Puts the stage directly after `after`, as drawing the canvas's next line to it does, dropping
 * where stages went back to that's no longer earlier.
 */
export const placeAfter = (stages: readonly StageDraft[], id: string, after: string) => {
  const moving = stages.find((stage) => stage.id === id);
  const rest = stages.filter((stage) => stage.id !== id);
  const at = rest.findIndex((stage) => stage.id === after);

  if (!moving || at < 0) return [...stages];

  return keepReturns(rest.toSpliced(at + 1, 0, moving));
};

/** The stage's rules: a read-only one stops being somewhere others can go back to. */
export const setStageRule = (
  stages: readonly StageDraft[],
  id: string,
  rule: 'enabled' | 'readOnly' | 'skippable' | 'requiresPullRequest' | 'movesJira',
  value: boolean,
) => keepReturns(stages.map((stage) => (stage.id === id ? { ...stage, [rule]: value } : stage)));

/** Earlier stages that can change files, which the stage at `index` may go back to. */
export const returnChoices = (stages: readonly StageDraft[], index: number) =>
  stages.slice(0, index).filter((stage) => !stage.readOnly);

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

/** The short tags the stage list shows for a stage's rules. */
export const stageTags = (stages: readonly StageDraft[], index: number): StageTag[] => {
  const stage = stages[index];

  if (!stage) return [];

  const worktree = stages.find((each) => each.enabled && !each.readOnly);
  const checks = lines(stage.commands).length;

  return [
    ...(stage.enabled ? [] : [{ label: 'Off' }]),
    ...(stage.readOnly ? [{ label: 'Read-only' }] : []),
    ...(stage.skippable ? [{ label: 'Can skip' }] : []),
    ...(stage.requiresPullRequest ? [{ label: 'Needs PR' }] : []),
    ...(stage.movesJira ? [{ label: 'Jira' }] : []),
    ...(checks ? [{ label: checks === 1 ? '1 check' : `${checks} checks` }] : []),
    ...(worktree?.id === stage.id ? [{ label: 'Worktree', kind: 'worktree' as const }] : []),
  ];
};

/** What the stage list calls a stage, even one the owner hasn't named yet. */
export const stageLabel = (stage: StageDraft) => stage.name.trim() || fallbackStageName(stage.id);

/** The stage the form opens on: the first that runs. */
export const firstPicked = (draft: WorkflowDraft) =>
  (draft.stages.find((stage) => stage.enabled) ?? draft.stages[0] ?? DEFAULT_WORKFLOW.stages[0])
    ?.id;
