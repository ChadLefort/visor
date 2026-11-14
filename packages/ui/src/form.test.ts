import { expect, it } from 'bun:test';

import { FormApi } from '@tanstack/react-form';
import { eventually } from '@visor/testing/eventually.fixture';

import { draftForm, draftProblem, onDraftSubmit, resetDraft, submitDraft } from './form';

const nameForm = (onSubmit: () => Promise<void> = async () => {}) => {
  const form = new FormApi({
    ...draftForm({ name: '' }, ({ name }, saved) =>
      name.trim() && name !== saved.name ? undefined : 'Name it.',
    ),
    onSubmit,
  });

  return form;
};

it('keeps an incomplete draft from saving before the form mounts, and after a reset', () => {
  const form = nameForm();

  expect(form.state.canSubmit).toBe(false);
  form.mount();
  form.setFieldValue('name', 'Visor');
  expect(form.state.canSubmit).toBe(true);
  resetDraft(form);
  expect(form.state.canSubmit).toBe(false);
  resetDraft(form, { name: 'Visor' });
  expect(form.state.values.name).toBe('Visor');
  expect(form.state.canSubmit).toBe(false);
});

it('saves only a complete draft, once at a time, and keeps a failed save to itself', async () => {
  let saves = 0;
  let fail: (reason: Error) => void = () => {};

  const form = nameForm(() => {
    saves += 1;

    return new Promise((_, reject) => {
      fail = reject;
    });
  });

  form.mount();
  submitDraft(form);
  expect(saves).toBe(0);
  form.setFieldValue('name', 'Visor');
  submitDraft(form);
  await eventually(() => saves === 1);
  // A second submit while the first is saving doesn't start another; one that did would take
  // `fail`, leaving the first saving for good.
  submitDraft(form);
  expect(form.state.isSubmitting).toBe(true);
  fail(new Error('Offline'));
  await eventually(() => !form.state.isSubmitting);
  expect(saves).toBe(1);
  expect(form.state.values.name).toBe('Visor');
  expect(form.state.canSubmit).toBe(true);
});

it("leaves a dialog's form to itself when its submit reaches the form that opened it", async () => {
  let saves = 0;

  const form = nameForm(async () => {
    saves += 1;
  });

  form.mount();
  form.setFieldValue('name', 'Visor');

  const outer = {};
  const submit = onDraftSubmit(form);
  let prevented = false;

  // The nested form's submit, bubbling through React's tree to the outer form's handler.
  submit({
    target: {},
    currentTarget: outer,
    preventDefault: () => (prevented = true),
  } as never);
  expect(prevented).toBe(false);
  submit({
    target: outer,
    currentTarget: outer,
    preventDefault: () => (prevented = true),
  } as never);
  await eventually(() => saves > 0);
  expect(saves).toBe(1);
  expect(prevented).toBe(true);
});

it('keeps a fresh draft quiet until the owner changes it or tries to save', () => {
  const problem = 'Give the to-do a title.';

  expect(draftProblem({ isDirty: false, submissionAttempts: 0 }, problem)).toBeUndefined();
  expect(draftProblem({ isDirty: true, submissionAttempts: 0 }, problem)).toBe(problem);
  expect(draftProblem({ isDirty: false, submissionAttempts: 1 }, problem)).toBe(problem);
  expect(draftProblem({ isDirty: true, submissionAttempts: 0 }, undefined)).toBeUndefined();
});
