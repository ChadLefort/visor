import { type WorkflowConfig, WorkflowConfigSchema } from '@visor/shared/workflow-config';

import { type WorkflowDraft, type WorkflowSlot, workflowValue } from './workflow-draft';
import { issueText } from './workflow-problems';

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
