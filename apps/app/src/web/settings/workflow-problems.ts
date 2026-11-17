import type * as z from 'zod/mini';

import { same } from './draft';
import { STAGE_LABELS } from './stage-labels';
import {
  draftValue,
  parseWorkflowDraft,
  type StagesBase,
  stagesBase,
  type WorkflowDraft,
} from './workflow-draft';

// A stage's settings as the form labels them.
const STAGE_FIELDS: Record<string, string> = {
  id: 'id',
  name: 'name',
  instructions: 'instructions',
  commands: 'commands',
  enabled: `"${STAGE_LABELS.enabled}"`,
  readOnly: `"${STAGE_LABELS.readOnly}"`,
  skippable: `"${STAGE_LABELS.skippable}"`,
  requiresPullRequest: `"${STAGE_LABELS.requiresPullRequest}"`,
  movesJira: `"${STAGE_LABELS.movesJira}"`,
  returnsTo: `"${STAGE_LABELS.returnsTo}"`,
  position: 'place on the canvas',
  kind: `"${STAGE_LABELS.kind}"`,
  lane: 'place in the split lane',
  handsBackAfter: `"${STAGE_LABELS.handsBackAfter}"`,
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
export const issueText = ({ issues: [issue] }: z.core.$ZodError, input: unknown) => {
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
