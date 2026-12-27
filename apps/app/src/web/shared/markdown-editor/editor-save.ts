import { errorText } from '@visor/ui/api';
import { submitDraft } from '@visor/ui/forms/form';
import type { DraftForm } from '@visor/ui/forms/form';
import { matchesAction } from '@visor/ui/keys/keymap';
import type { KeyboardEvent } from 'react';

export type EditorSave = {
  run: () => void;
  pending: boolean;
  canSave: boolean;
  status?: string;
  error?: string;
};

type DraftSave = {
  form: DraftForm;
  pending: boolean;
  canSave: boolean;
  error?: unknown;
  problem?: string;
};

export const draftSave = ({ form, pending, canSave, error, problem }: DraftSave): EditorSave => ({
  run: () => submitDraft(form),
  pending,
  canSave: canSave && !pending,
  error: error ? errorText(error) : problem,
});

type SaveKeys = { save: EditorSave | undefined; focused: boolean };

export const onSaveKey = (event: KeyboardEvent, { save, focused }: SaveKeys) => {
  const formKey = focused && save !== undefined && matchesAction(event, 'edit.save');

  if (!formKey && !matchesAction(event, 'editor.save')) return;

  event.preventDefault();
  event.stopPropagation();

  if (save?.canSave) save.run();
};
