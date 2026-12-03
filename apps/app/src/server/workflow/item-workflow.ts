import { splitStage, withSplitLane } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig, WorkflowOf } from '@visor/shared/workflow/workflow-config';

/**
 * The workflow an item follows. Work on the split lane keeps the lane whatever the Orchestrator
 * switch says now, so a split under way still waits on its runs and goes on through Combine.
 */
export const itemWorkflow = (
  workflowOf: WorkflowOf,
  item: { workflow?: string; lane?: 'split' },
): WorkflowConfig => {
  const workflow = workflowOf(item.workflow);

  return item.lane && !splitStage(workflow)
    ? { ...workflow, stages: withSplitLane(workflow.stages) }
    : workflow;
};
