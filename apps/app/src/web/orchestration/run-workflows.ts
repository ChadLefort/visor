import { chatRunWorkflows, stopName, stoppedAfter } from '@visor/shared/orchestration';
import type { Project } from '@visor/shared/types';
import {
  DEFAULT_WORKFLOW_ID,
  DEFAULT_WORKFLOW_NAME,
  storedWorkflowId,
  workflowChoices,
  type WorkflowSettings,
} from '@visor/shared/workflow-config';

import { useDashboardPart } from '~/web/data/dashboard';
import { useSettings } from '~/web/settings/useSettings';

import type { RunStops } from './runs';

const runWorkflowsOf = (settings: WorkflowSettings, projects: readonly Project[]) => {
  const of = chatRunWorkflows(settings);
  const choices = workflowChoices(settings);

  const name = (id?: string) =>
    choices.find((choice) => choice.id === (id ?? DEFAULT_WORKFLOW_ID))?.name ??
    DEFAULT_WORKFLOW_NAME;

  return {
    of,
    /** The workflow a project's runs follow unless their line says, by id; none is the default. */
    projectWorkflow: (path: string | undefined) =>
      storedWorkflowId(settings, projects.find((project) => project.path === path)?.workflow),
    /** A chat's run's workflow and where it stops, by name, for its line in the Runs panel. */
    stops: (run: {
      workflow?: string;
      stopsAfter?: string;
      stoppedAt?: string;
      instance?: unknown;
    }): RunStops | undefined => {
      const after = stoppedAfter(run);

      // Another instance follows its own plan, so a run there shows no stop of this one's.
      return after && !run.instance
        ? { workflow: name(run.workflow), after: stopName(of(run.workflow), after) }
        : undefined;
    },
  };
};

export type RunWorkflows = ReturnType<typeof runWorkflowsOf>;

export const useRunWorkflows = (): RunWorkflows | undefined => {
  const settings = useSettings().data?.settings;
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];

  return settings && runWorkflowsOf(settings, projects);
};
