import { type FocusEvent, type KeyboardEvent, useState } from 'react';

import { hasShortcut } from '../commands/registry';
import { createKeyReader } from '../keys/keymap';
import { MODAL, VIM_ATTRIBUTE, VIM_SELECTOR } from './dom';
import { useVimPreference } from './preference';
import { isPaneLanding } from './regions';
import { promptKeyName, usePromptInput, writeValue } from './usePromptInput';

// Where Esc already means something a field keeps: closing a dialog or popover or a combo box's
// list, or a view that owns all its keys, like the code browser.
const KEEPS_ESCAPE = `${MODAL}, [data-trigger], ${VIM_SELECTOR.scope}, [role="combobox"]`;

// The kinds of input that keep a text selection, which draws the cursor in normal mode.
const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'password']);

// WebKit sends the keydown that ends a composition after compositionend, so only its keyCode
// marks it as the input method's, as Esc cancelling a Japanese or Chinese composition.
const IME_KEY_CODE = 229;

const takesVim = (input: HTMLInputElement) =>
  TEXT_TYPES.has(input.type) && !input.closest(KEEPS_ESCAPE);

type LeaveReader = ReturnType<typeof createKeyReader<'insert.leave'>>;

type PromptEdit = ReturnType<typeof usePromptInput>['edit'];

// Vim types the first j of jj, so leaving takes back what the keys before the last typed.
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

const focusPrompt = (input: HTMLInputElement, currentMode: string) => {
  const { value, selectionStart } = input;

  if (isPaneLanding(input))
    return {
      text: value,
      cursor: Math.max(0, (selectionStart ?? value.length) - 1),
      mode: 'normal' as const,
      pending: '',
    };

  if (currentMode !== 'insert')
    return {
      text: value,
      cursor: selectionStart ?? value.length,
      mode: 'insert' as const,
      pending: '',
    };

  return undefined;
};

// Capture runs before a search field's own Esc, which would clear it.
const handleFieldKeyDown = (
  event: KeyboardEvent<HTMLInputElement>,
  mode: string,
  readLeave: LeaveReader,
  edit: PromptEdit,
) => {
  const input = event.currentTarget;
  const { nativeEvent } = event;

  if (!nativeEvent.isTrusted || nativeEvent.isComposing || nativeEvent.keyCode === IME_KEY_CODE)
    return;

  const key = promptKeyName(event);

  // An app shortcut on a Ctrl chord, like Ctrl+` for the terminal, runs rather than being nothing
  // in normal mode.
  if (!key || (key.startsWith('<C-') && hasShortcut(nativeEvent))) return readLeave.reset();

  if (mode === 'insert' && tryLeaveInsert(input, event, readLeave, edit)) return;

  edit(input, key, () => {
    event.preventDefault();
    event.stopPropagation();
  });
};

/**
 * The one-line Vim of a picker's prompt for a plain text field, so pane keys can leave it as they
 * leave the composer. It types in insert mode, Esc or the owner's keys out of insert mode, like
 * jj, go to normal mode, where the prompt's motions and operators edit the line and Ctrl+H/J/K/L
 * move between panes, and i, a, I and A type again. Arriving by a pane key starts in normal mode,
 * as the composer does; any other focus types. Enter submits, and Esc in normal mode goes on, so
 * a search field still clears. Fields where Esc closes something, like a dialog, keep their keys.
 */
export const useTextFieldVim = (enabled = true) => {
  const vim = useVimPreference() && enabled;
  const [active, setActive] = useState(false);
  const { mode, pending, prompt, show, edit, paste, cut } = usePromptInput('field');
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

    const next = takes ? focusPrompt(input, prompt.current.mode) : undefined;

    if (next) show(input, next);
  };

  return {
    /** The mode while Vim has the field, for a `VimMode` beside it. */
    mode: on ? mode : undefined,
    /** For the field's input, which shows its mode the way Vim navigation reads a Vim box's. */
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
    /** Back to typing at the end, like the composer after sending. */
    insert: (input: HTMLInputElement | null) => {
      if (on && input)
        show(input, {
          text: input.value,
          cursor: input.value.length,
          mode: 'insert',
          pending: '',
        });
    },
  };
};

export type TextFieldVim = ReturnType<typeof useTextFieldVim>;
