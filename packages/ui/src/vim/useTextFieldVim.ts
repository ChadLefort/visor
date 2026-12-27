import { useState } from 'react';
import type { FocusEvent, KeyboardEvent } from 'react';

import { hasShortcut } from '../commands/registry';
import { createKeyReader } from '../keys/keymap';
import { MODAL, VIM_ATTRIBUTE, VIM_SELECTOR } from './dom';
import { useVimPreference } from './preference';
import { isPromptKey, promptKeyName, usePromptInput, writeValue } from './usePromptInput';

const KEEPS_ESCAPE = `${MODAL}, [data-trigger], ${VIM_SELECTOR.scope}, [role="combobox"]`;

// The kinds of input that keep a text selection, which draws the cursor in normal mode.
const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'password']);

const takesVim = (input: HTMLInputElement) =>
  TEXT_TYPES.has(input.type) && !input.closest(KEEPS_ESCAPE);

type LeaveReader = ReturnType<typeof createKeyReader<'insert.leave'>>;

type PromptEdit = ReturnType<typeof usePromptInput>['edit'];

const tryLeaveInsert = (
  input: HTMLInputElement,
  event: KeyboardEvent<HTMLInputElement>,
  readLeave: LeaveReader,
  edit: PromptEdit,
) => {
  const typed = readLeave.presses().length;

  if (readLeave(event.nativeEvent) !== 'insert.leave') return false;

  event.preventDefault();
  event.stopPropagation();

  const at = input.selectionStart ?? input.value.length;
  const from = Math.max(0, at - typed);

  if (from < at && !input.readOnly) {
    writeValue(input, input.value.slice(0, from) + input.value.slice(at));
    input.setSelectionRange(from, from);
  }

  edit(input, 'Escape', () => {});

  return true;
};

// Capture runs before a search field's own Esc, which would clear it.
const handleFieldKeyDown = (
  event: KeyboardEvent<HTMLInputElement>,
  mode: string,
  readLeave: LeaveReader,
  edit: PromptEdit,
) => {
  if (!isPromptKey(event)) return;

  const input = event.currentTarget;
  const key = promptKeyName(event);

  if (!key || (key.startsWith('<C-') && hasShortcut(event.nativeEvent))) return readLeave.reset();

  if (mode === 'insert' && tryLeaveInsert(input, event, readLeave, edit)) return;

  edit(input, key, () => {
    event.preventDefault();
    event.stopPropagation();
  });
};

export const useTextFieldVim = (enabled = true) => {
  const vim = useVimPreference() && enabled;
  const [active, setActive] = useState(false);
  const { mode, pending, prompt, show, land, edit, paste, cut } = usePromptInput('field');
  const [readLeave] = useState(() => createKeyReader(['insert.leave'] as const));
  const on = vim && active;

  const onKeyDownCapture = (event: KeyboardEvent<HTMLInputElement>) => {
    if (on) handleFieldKeyDown(event, prompt.current.mode, readLeave, edit);
  };

  const onFocus = (event: FocusEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const takes = vim && takesVim(input);

    setActive(takes);
    readLeave.reset();

    if (!takes || land(input) || prompt.current.mode === 'insert') return;

    const { value, selectionStart } = input;

    show(input, {
      text: value,
      cursor: selectionStart ?? value.length,
      mode: 'insert',
      pending: '',
    });
  };

  return {
    mode: on ? mode : undefined,
    inputProps: {
      ...(on
        ? {
            [VIM_ATTRIBUTE.editor]: mode,
            [VIM_ATTRIBUTE.pending]: pending || undefined,
            onPaste: paste,
            onCut: cut,
          }
        : {}),
      onKeyDownCapture,
      onFocus,
    },
    insert: (input: HTMLInputElement | null) => {
      if (on && input) {
        show(input, {
          text: input.value,
          cursor: input.value.length,
          mode: 'insert',
          pending: '',
        });
      }
    },
  };
};

export type TextFieldVim = ReturnType<typeof useTextFieldVim>;
