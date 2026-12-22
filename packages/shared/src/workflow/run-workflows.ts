import type { Project } from '../projects/projects';
import { chatRunWorkflows, stopName, stoppedAfter } from './orchestration';
import type { RunStops } from './runs';
import {
  DEFAULT_WORKFLOW_ID,
  DEFAULT_WORKFLOW_NAME,
  storedWorkflowId,
  workflowChoices,
} from './workflow-config';
import type { WorkflowSettings } from './workflow-config';

type PlannedProject = Pick<Project, 'path' | 'workflow'>;

export const workflowsForRuns = (
  settings: WorkflowSettings,
  projects: readonly PlannedProject[],
) => {
  const of = chatRunWorkflows(settings);
  const choices = workflowChoices(settings);

  const name = (id?: string) =>
    choices.find((choice) => choice.id === (id ?? DEFAULT_WORKFLOW_ID))?.name ??
    DEFAULT_WORKFLOW_NAME;

  return {
    of,
    name,
    projectWorkflow: (path: string | undefined) =>
      storedWorkflowId(settings, projects.find((project) => project.path === path)?.workflow),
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

export type WorkflowsForRuns = ReturnType<typeof workflowsForRuns>;
