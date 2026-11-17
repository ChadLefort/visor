import { useSelector } from '@tanstack/react-form';
import type { FormEvent } from 'react';

export type DraftForm = { state: { canSubmit: boolean }; handleSubmit: () => Promise<void> };

type DraftCheck<T> = (value: T, saved: T) => string | undefined;

type CheckProps<T> = { value: T; formApi: { options: { defaultValues?: T } } };

/**
 * `useForm` options for a draft that `check` must pass before it saves. The check returns why it
 * can't, and gets what the form started from to compare with. It runs as the form opens and on
 * every change, so `canSubmit` is false on an incomplete draft from the first render, a server
 * render included, rather than only after an edit.
 */
export const draftForm = <T>(defaultValues: T, check: DraftCheck<T>) => {
  const validate = ({ value, formApi }: CheckProps<T>) =>
    check(value, formApi.options.defaultValues ?? defaultValues);

  const problem = check(defaultValues, defaultValues);

  return {
    defaultValues,
    defaultState: problem ? { errorMap: { onMount: problem } } : {},
    validators: { onMount: validate, onChange: validate },
  };
};

/**
 * Why a draft can't save, once the owner has changed something or tried to save. A fresh draft
 * keeps quiet, since Save is already off and nothing's wrong yet.
 */
export const draftProblem = (
  state: { isDirty: boolean; submissionAttempts: number },
  problem: string | undefined,
) => (state.isDirty || state.submissionAttempts > 0 ? problem : undefined);

type DraftStatusSource = Parameters<
  typeof useSelector<{ isSubmitting: boolean; canSubmit: boolean }>
>[0];

/** Whether the draft is saving, and whether Save can take it now. */
export const useDraftStatus = (form: { store: DraftStatusSource }) => {
  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSave = useSelector(form.store, (state) => state.canSubmit);

  return { pending, canSave };
};

type ResettableForm<T> = {
  reset: (values?: T) => void;
  validate: (cause: 'mount') => unknown;
};

/**
 * Starts the draft over, from `values` when given. A reset drops what the check found, so it
 * checks again, or `canSubmit` would turn true on an empty draft.
 */
export const resetDraft = <T>(form: ResettableForm<T>, values?: T) => {
  form.reset(values);
  void form.validate('mount');
};

/**
 * Saves the draft unless it's incomplete or already saving. A failed save keeps the draft open,
 * and the mutation that threw holds the error to show.
 */
export const submitDraft = (form: DraftForm) => {
  if (!form.state.canSubmit) return;

  void form.handleSubmit().catch(() => undefined);
};

/** React Aria `Form`'s `onSubmit`, which runs once the fields' own validation passes. */
export const onDraftSubmit = (form: DraftForm) => (event: FormEvent<HTMLFormElement>) => {
  // A form in a dialog opened from this one submits through it in React's tree, not on the page.
  if (event.target !== event.currentTarget) return;

  event.preventDefault();
  submitDraft(form);
};
