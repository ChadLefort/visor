import type { SyntheticEvent } from 'react';

export type DraftForm = { state: { canSubmit: boolean }; handleSubmit: () => Promise<void> };

type DraftCheck<T> = (value: T, saved: T) => string | undefined;

type CheckProps<T> = { value: T; formApi: { options: { defaultValues?: T } } };

// Validate on mount as well as change so canSubmit starts false on an incomplete draft (including SSR).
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

export const draftProblem = (
  state: { isDirty: boolean; submissionAttempts: number },
  problem: string | undefined,
) => (state.isDirty || state.submissionAttempts > 0 ? problem : undefined);

type ResettableForm<T> = {
  reset: (values?: T) => void;
  validate: (cause: 'mount') => unknown;
};

// TanStack Form's reset clears errors; re-validate on mount so an empty draft keeps canSubmit false.
export const resetDraft = <T>(form: ResettableForm<T>, values?: T) => {
  form.reset(values);
  void form.validate('mount');
};

export const submitDraft = (form: DraftForm) => {
  if (!form.state.canSubmit) return;

  void form.handleSubmit().catch(() => undefined);
};

export const onDraftSubmit = (form: DraftForm) => (event: SyntheticEvent<HTMLFormElement>) => {
  // A form in a dialog opened from this one submits through it in React's tree, not on the page.
  if (event.target !== event.currentTarget) return;

  event.preventDefault();
  submitDraft(form);
};
