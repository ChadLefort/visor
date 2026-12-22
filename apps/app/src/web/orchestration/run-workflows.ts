import { workflowsForRuns } from '@visor/shared/workflow/run-workflows';
import type { WorkflowsForRuns } from '@visor/shared/workflow/run-workflows';

import { useDashboardPart } from '~/web/data/dashboard';
import { useSettings } from '~/web/settings/useSettings';

export const useRunWorkflows = (): WorkflowsForRuns | undefined => {
  const settings = useSettings().data?.settings;
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];

  return settings && workflowsForRuns(settings, projects);
};
