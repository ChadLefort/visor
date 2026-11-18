import { afterEach, expect, mock, test } from 'bun:test';

import { setKeybindings } from '@visor/ui/keys/keymap';
import type { KeyboardEvent } from 'react';

import { type EditorSave, onSaveKey } from './editor-save';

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
