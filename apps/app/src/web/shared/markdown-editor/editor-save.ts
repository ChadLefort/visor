import { errorText } from '@visor/ui/api';
import { type DraftForm, submitDraft } from '@visor/ui/form';
import { matchesAction } from '@visor/ui/keys/keymap';
import type { KeyboardEvent } from 'react';

/**
 * The host's own save, which the save key runs with the editor's text, in focus mode or out of it.
 * It's the host's Save button as it reads now, so focus mode can show it without leaving.
 */
export type EditorSave = {
  /** The host's save: its form's submit, with the form's checks and errors. */
  run: () => void;
  /** Saving now. */
  pending: boolean;
  /** Whether Save can be pressed now: there's something to save and nothing in the way. */
  canSave: boolean;
  /** What the host says about the last save, like "Saved". */
  status?: string;
  /** Why the save failed, or what's wrong elsewhere in the form, while the editor fills the window. */
  error?: string;
};

type DraftSave = {
  form: DraftForm;
  pending: boolean;
  /** What the form allows, before `pending` turns it off. */
  canSave: boolean;
  /** The save's own failure, shown before `problem`. */
  error?: unknown;
  /** Why the draft can't save yet. */
  problem?: string;
};

/**
 * A draft form's Save, for its own Save button and the editor's save key alike. Save is off while
 * anything the form waits on is saving, not only its own submit.
 */
export const draftSave = ({ form, pending, canSave, error, problem }: DraftSave): EditorSave => ({
  run: () => submitDraft(form),
  pending,
  canSave: canSave && !pending,
  error: error ? errorText(error) : problem,
});

type SaveKeys = { save: EditorSave | undefined; focused: boolean };

/**
 * The app's save key, Save in Settings, Keyboard, which saves a file in the code editor: here it
 * runs the host's save, and never reaches the browser's own Save Page. While the editor fills the
 * window it also takes the form's save key, which the form can't hear from there.
 */
export const onSaveKey = (event: KeyboardEvent, { save, focused }: SaveKeys) => {
  const formKey = focused && save !== undefined && matchesAction(event, 'edit.save');

  if (!formKey && !matchesAction(event, 'editor.save')) return;

  event.preventDefault();
  event.stopPropagation();

  if (save?.canSave) save.run();
};
