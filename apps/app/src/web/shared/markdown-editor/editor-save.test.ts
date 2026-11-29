import { afterEach, expect, mock, test } from 'bun:test';

import { setKeybindings } from '@visor/ui/keys/keymap';
import type { KeyboardEvent } from 'react';

import { draftSave, onSaveKey } from './editor-save';
import type { EditorSave } from './editor-save';

afterEach(() => setKeybindings({}));

// A React key event with only what the save key reads, and spies for what it does with it.
const press = (key: string, held: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => {
  const event = {
    key,
    code: '',
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    timeStamp: 0,
    ...held,
    preventDefault: mock(),
    stopPropagation: mock(),
  };

  return { event, react: event as unknown as KeyboardEvent };
};

const hostSave = (canSave = true): EditorSave => ({ run: mock(), pending: false, canSave });

test('the save key runs the host’s save and keeps the browser’s Save Page away', () => {
  const save = hostSave();
  const { event, react } = press('s', { ctrlKey: true });

  onSaveKey(react, { save, focused: false });

  expect(save.run).toHaveBeenCalledTimes(1);
  expect(event.preventDefault).toHaveBeenCalled();
  expect(event.stopPropagation).toHaveBeenCalled();
});

test('with nothing to save, or no save at all, the key still stops at the editor', () => {
  const save = hostSave(false);
  const first = press('s', { ctrlKey: true });

  onSaveKey(first.react, { save, focused: true });
  expect(save.run).not.toHaveBeenCalled();
  expect(first.event.preventDefault).toHaveBeenCalled();

  const second = press('s', { ctrlKey: true });

  onSaveKey(second.react, { save: undefined, focused: false });
  expect(second.event.preventDefault).toHaveBeenCalled();
});

test('the form’s own save key saves only from focus mode, where the form can’t hear it', () => {
  const save = hostSave();
  const outside = press('Enter', { ctrlKey: true });

  onSaveKey(outside.react, { save, focused: false });
  expect(save.run).not.toHaveBeenCalled();
  expect(outside.event.preventDefault).not.toHaveBeenCalled();

  onSaveKey(press('Enter', { ctrlKey: true }).react, { save, focused: true });
  expect(save.run).toHaveBeenCalledTimes(1);
});

test('the key the owner rebinds Save to is the one that saves', () => {
  setKeybindings({ 'editor.save': ['Ctrl+Shift+w'] });

  const save = hostSave();

  onSaveKey(press('s', { ctrlKey: true }).react, { save, focused: true });
  expect(save.run).not.toHaveBeenCalled();

  onSaveKey(press('W', { ctrlKey: true, shiftKey: true }).react, { save, focused: true });
  expect(save.run).toHaveBeenCalledTimes(1);
});

test('other keys pass through untouched', () => {
  const save = hostSave();
  const { event, react } = press('s');

  onSaveKey(react, { save, focused: true });
  expect(save.run).not.toHaveBeenCalled();
  expect(event.preventDefault).not.toHaveBeenCalled();
});

// A draft form with only what Save reads, and a spy for its submit.
const draftForm = (canSubmit = true) => ({
  state: { canSubmit },
  handleSubmit: mock(() => Promise.resolve()),
});

test('a draft’s Save is off while anything it waits on is saving, not only its own submit', () => {
  const form = draftForm();

  expect(draftSave({ form, pending: false, canSave: true }).canSave).toBe(true);
  expect(draftSave({ form, pending: true, canSave: true }).canSave).toBe(false);
  expect(draftSave({ form, pending: false, canSave: false }).canSave).toBe(false);
});

test('a draft’s Save submits the form, unless the form can’t submit', () => {
  const ready = draftForm();

  draftSave({ form: ready, pending: false, canSave: true }).run();
  expect(ready.handleSubmit).toHaveBeenCalledTimes(1);

  const incomplete = draftForm(false);

  draftSave({ form: incomplete, pending: false, canSave: false }).run();
  expect(incomplete.handleSubmit).not.toHaveBeenCalled();
});

test('a failed save says why before what’s wrong with the draft', () => {
  const form = draftForm();
  const failed = { form, pending: false, canSave: true, problem: 'Add a name.' };

  expect(draftSave({ ...failed, error: new Error('Taken') }).error).toBe('Taken');
  expect(draftSave(failed).error).toBe('Add a name.');
  expect(draftSave({ form, pending: false, canSave: true }).error).toBeUndefined();
});
