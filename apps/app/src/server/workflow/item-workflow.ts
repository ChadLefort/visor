import { splitStage, withSplitLane } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig, WorkflowOf } from '@visor/shared/workflow/workflow-config';

export const itemWorkflow = (
  workflowOf: WorkflowOf,
  item: { workflow?: string; lane?: 'split' },
): WorkflowConfig => {
  const workflow = workflowOf(item.workflow);

  return item.lane && !splitStage(workflow)
    ? { ...workflow, stages: withSplitLane(workflow.stages) }
    : workflow;
};
