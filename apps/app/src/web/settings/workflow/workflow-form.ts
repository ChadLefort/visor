import { useForm, useSelector } from '@tanstack/react-form';
import { effectiveStages } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig, WorkflowStage } from '@visor/shared/workflow/workflow-config';
import { draftForm, resetDraft } from '@visor/ui/forms/form';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect, useEffectEvent } from 'react';

import type { SectionProps } from '../sections';
import { useSaveSettings } from '../useSettings';
import {
  parseWorkflowDraft,
  savingProblem,
  stagesBase,
  stagesDraft,
  withWorkflows,
  workflowDraft,
  workflowFieldError,
  workflowProblem,
} from './workflow-draft';
import type { NamedWorkflowDraft, StageDraft, WorkflowSlot } from './workflow-draft';

// What Discard and the leave guard both read. `useForm`'s own `options` is a copy from the first
// render, so it never sees what a save starts the form over from; the form's state does.
const edited = ({ state }: { state: { isDefaultValue: boolean } }) => !state.isDefaultValue;

export const useWorkflowForm = ({ snapshot, value, onEditingChange }: SectionProps) => {
  const save = useSaveSettings();

  const form = useForm({
    // What saves is checked too, with any split lane Orchestrator hides put back.
    ...draftForm(
      workflowDraft(snapshot.settings),
      (draft, saved) => workflowProblem(draft, saved) ?? savingProblem(draft, snapshot.settings),
    ),
    // An edit here lives outside the page's draft, so it counts as unsaved until saved or discarded.
    listeners: { onChange: ({ formApi }) => onEditingChange(edited(formApi)) },
    onSubmit: async ({ value: draft, formApi }) => {
      const parsed = parseWorkflowDraft(draft);

      if (!parsed.success) return;

      const saved = await save.mutateAsync(
        { revision: snapshot.revision, settings: withWorkflows(snapshot.settings, parsed.data) },
        { onError: (error) => toast.error("Couldn't save the workflow", { error }) },
      );

      resetDraft(formApi, workflowDraft(saved.settings));
      onEditingChange(false);
    },
  });

  const changed = useSelector(form.store, (state) => edited({ state }));
  const editingGone = useEffectEvent(() => onEditingChange(false));

  useEffect(() => () => editingGone(), []);

  // Saving writes every setting, so it waits while the page has other unsaved changes.
  const pageDraft = JSON.stringify(value) !== JSON.stringify(snapshot.settings);

  const shown = (stages: WorkflowStage[]) =>
    stagesDraft(effectiveStages(stages, snapshot.settings));

  /**
   * Fills the workflow at `at` from a file or what Visor ships, which Save then keeps: the
   * default's stages and its rules, or only the stages of one beside it, which follows the
   * default's rules. Without one, starts the whole form over.
   */
  const fill = (workflow?: WorkflowConfig, at?: WorkflowSlot) => {
    if (!workflow) {
      resetDraft(form);
    } else if (at !== undefined) {
      form.setFieldValue(stagesBase(at), shown(workflow.stages));
    } else {
      form.setFieldValue('stages', shown(workflow.stages));
      form.setFieldValue('moveTo', [...workflow.jira.moveTo]);
      form.setFieldValue('draft', workflow.pullRequests.draft);
    }

    onEditingChange(edited(form));
  };

  // A change to a workflow's stages as a whole, like adding or moving one, is an edit like any
  // other. Filling or changing fields directly says so itself.
  const setStages = (at: WorkflowSlot, stages: StageDraft[]) => {
    form.setFieldValue(stagesBase(at), stages);
    onEditingChange(edited(form));
  };

  const setWorkflows = (workflows: NamedWorkflowDraft[]) => {
    form.setFieldValue('workflows', workflows);
    onEditingChange(edited(form));
  };

  return { form, fill, setStages, setWorkflows, save, changed, pageDraft };
};

export type WorkflowFormState = ReturnType<typeof useWorkflowForm>;

export type WorkflowForm = WorkflowFormState['form'];

export type SetStages = (stages: StageDraft[]) => void;

export const useFieldError = (form: WorkflowForm, name: string) =>
  useSelector(form.store, ({ values }) => workflowFieldError(values, name));
