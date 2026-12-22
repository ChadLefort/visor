import { API_PATHS } from '@visor/shared/api/api-paths';
import { workflowsForRuns } from '@visor/shared/workflow/run-workflows';
import {
  workflowChoices,
  WorkflowConfigSchema,
  WorkflowsSchema,
} from '@visor/shared/workflow/workflow-config';
import * as z from 'zod/mini';

import { useProjects } from '../backend/live';
import { useRead } from '../backend/useRead';

const SettingsSchema = z.object({
  settings: z.object({
    workflow: WorkflowConfigSchema,
    workflows: z.optional(WorkflowsSchema),
    orchestrator: z.optional(z.boolean()),
  }),
});

export const useRunWorkflows = (wanted: boolean) => {
  const projects = useProjects();

  const settings = useRead({
    path: API_PATHS.settings,
    schema: SettingsSchema,
    wanted,
  })?.settings;

  return (
    settings && { ...workflowsForRuns(settings, projects), choices: workflowChoices(settings) }
  );
};
