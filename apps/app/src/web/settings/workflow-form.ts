import { useForm, useSelector } from '@tanstack/react-form';
import type { WorkflowConfig } from '@visor/shared/workflow-config';
import { draftForm, resetDraft } from '@visor/ui/form';
import { toast } from '@visor/ui/toast';
import { useEffect, useEffectEvent } from 'react';

import type { SectionProps } from './sections';
import { useSaveSettings } from './useSettings';
import {
  parseWorkflowDraft,
  type WorkflowDraft,
  workflowDraft,
  workflowFieldError,
  workflowProblem,
} from './workflow-draft';

// What Discard and the leave guard both read. `useForm`'s own `options` is a copy from the first
// render, so it never sees what a save starts the form over from; the form's state does.
const edited = ({ state }: { state: { isDefaultValue: boolean } }) => !state.isDefaultValue;

/** The workflow's own form, which saves apart from the rest of the page. */
export const useWorkflowForm = ({ snapshot, value, onEditingChange }: SectionProps) => {
  const save = useSaveSettings();

  const form = useForm({
    ...draftForm(workflowDraft(snapshot.settings.workflow), workflowProblem),
    // An edit here lives outside the page's draft, so it counts as unsaved until saved or discarded.
    listeners: { onChange: ({ formApi }) => onEditingChange(edited(formApi)) },
    onSubmit: async ({ value: draft, formApi }) => {
      const parsed = parseWorkflowDraft(draft);

      if (!parsed.success) return;

      const saved = await save.mutateAsync(
        { revision: snapshot.revision, settings: { ...snapshot.settings, workflow: parsed.data } },
        // The draft stays in the form, so Save workflow is there for another go.
        { onError: (error) => toast.error("Couldn't save the workflow", { error }) },
      );

      resetDraft(formApi, workflowDraft(saved.settings.workflow));
      onEditingChange(false);
    },
  });

  const changed = useSelector(form.store, (state) => edited({ state }));
  const editingGone = useEffectEvent(() => onEditingChange(false));

  useEffect(() => () => editingGone(), []);

  // Saving writes every setting, so it waits while the page has other unsaved changes.
  const pageDraft = JSON.stringify(value) !== JSON.stringify(snapshot.settings);

  // Filling the form or starting it over sets fields directly, so it says so itself.
  const fill = (workflow?: WorkflowConfig) => {
    if (workflow) {
      const draft = workflowDraft(workflow);

      form.setFieldValue('stages', draft.stages);
      form.setFieldValue('moveTo', draft.moveTo);
      form.setFieldValue('draft', draft.draft);
    } else {
      resetDraft(form);
    }

    onEditingChange(edited(form));
  };

  // A change to the stages as a whole, like adding or moving one, is an edit like any other.
  const setStages = (stages: WorkflowDraft['stages']) => {
    form.setFieldValue('stages', stages);
    onEditingChange(edited(form));
  };

  return { form, fill, setStages, save, changed, pageDraft };
};

export type WorkflowFormState = ReturnType<typeof useWorkflowForm>;

export type WorkflowForm = WorkflowFormState['form'];

/** What's wrong with one field, shown under it, while the notice by Save names the first problem. */
export const useFieldError = (form: WorkflowForm, name: string) =>
  useSelector(form.store, ({ values }) => workflowFieldError(values, name));
