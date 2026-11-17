import { DEFAULT_WORKFLOW, type WorkflowStage } from '@visor/shared/workflow-config';

import { type StageDraft, workflowDraft } from './workflow-draft';
import { addWorkflow } from './workflow-names';

export const draft = () => workflowDraft({ workflow: DEFAULT_WORKFLOW });
export const ids = (stages: readonly { id: string }[]) => stages.map((stage) => stage.id);

export const back = (stages: readonly StageDraft[], id: string) =>
  stages.find((stage) => stage.id === id)?.returnsTo;

// The draft with a workflow of the owner's own beside the default, named Hotfix.
export const withHotfix = () => {
  const added = addWorkflow(draft());

  return {
    ...draft(),
    workflows: added.workflows.map((workflow) =>
      workflow.id === added.id ? { ...workflow, id: 'hotfix', name: 'Hotfix' } : workflow,
    ),
  };
};

// The default's stages with Visor's split lane, as Settings shows them with Orchestrator on.
export const forked = () => workflowDraft({ workflow: DEFAULT_WORKFLOW, orchestrator: true });

export const named = (stages: readonly (StageDraft | WorkflowStage)[], id: string) =>
  stages.find((s) => s.id === id);
