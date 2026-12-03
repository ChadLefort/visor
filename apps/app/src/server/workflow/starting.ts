import type { SettingsValues } from '@visor/shared/settings/settings';
import { startingWorkflow, workflowChoices } from '@visor/shared/workflow/workflow-config';

export const workflowStart = (
  settings: Pick<SettingsValues, 'workflow' | 'workflows' | 'jiraWorkflows'>,
  work: Parameters<typeof startingWorkflow>[1],
) => {
  const workflow = startingWorkflow(settings, work);

  return { ...(workflow ? { workflow } : {}), workflowChoices: workflowChoices(settings) };
};
