import type { SettingsValues } from '@visor/shared/settings';
import { startingWorkflow, workflowChoices } from '@visor/shared/workflow-config';

/**
 * The workflow new staged work starts on, by the id it stores, and every workflow its agent may
 * move it to on the owner's word.
 */
export const workflowStart = (
  settings: Pick<SettingsValues, 'workflow' | 'workflows' | 'jiraWorkflows'>,
  work: Parameters<typeof startingWorkflow>[1],
) => {
  const workflow = startingWorkflow(settings, work);

  return { ...(workflow ? { workflow } : {}), workflowChoices: workflowChoices(settings) };
};
