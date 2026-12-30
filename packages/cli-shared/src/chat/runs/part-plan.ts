import { defaultStopsAfter, opensPullRequest } from '@visor/shared/workflow/orchestration';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import type { WorkflowsForRuns } from '@visor/shared/workflow/run-workflows';
import { enabledStages } from '@visor/shared/workflow/workflow-config';

import { splitTitle, titledText } from '../window/titled-text';

type PartPlan = {
  workflow: string;
  stops: readonly { id: string; name: string }[];
  stop?: { id: string; name: string };
  publishes?: boolean;
};

type PlanOptions = { workflows?: WorkflowsForRuns; home?: string; chat: boolean };

export const partPlan = (line: SplitLine, { workflows, home, chat }: PlanOptions): PartPlan => {
  const project = line.project ?? home;

  if (line.chat) return { workflow: 'Chat', stops: [] };

  if (!workflows) return { workflow: "Project's workflow", stops: [] };

  if (line.instance) {
    const workflow = line.workflow ? workflows.name(line.workflow) : 'Its own workflow';

    return { workflow, stops: [] };
  }

  const id = line.workflow ?? workflows.projectWorkflow(project);
  const workflow = workflows.name(id);

  if (!chat || !project) return { workflow, stops: [] };

  const config = workflows.of(id);
  const stops = enabledStages(config);
  const after = line.stopsAfter ?? defaultStopsAfter(config);

  return {
    workflow,
    stops,
    stop: stops.find((stage) => stage.id === after),
    publishes: after !== undefined && opensPullRequest(config, after),
  };
};

export const partText = ({ title, brief }: Pick<SplitLine, 'title' | 'brief'>) =>
  titledText(title, brief);

export const partFrom = (text: string) => {
  const { title, body } = splitTitle(text);

  return { title, brief: body };
};
