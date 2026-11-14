import { type ClipboardEvent, type KeyboardEvent, useRef, useState } from 'react';

import {
  type PromptAction,
  promptKey,
  type PromptKind,
  type PromptMode,
  promptSelection,
  type PromptState,
} from './prompt-keys';

type Snapshot = { text: string; cursor: number };

type History = { undo: Snapshot[]; redo: Snapshot[] };

/** What a picker does with the keys that move through its results or close it. */
export type PromptOutcome = Extract<PromptAction, { kind: 'move' | 'close' }>;

/** The native setter and an input event, so React and Autocomplete both see the new text. */
export const writeValue = (input: HTMLInputElement, text: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const NAMED_KEYS = new Set([
  'Escape',
  'Enter',
  'Backspace',
  'ArrowDown',
  'ArrowUp',
  'ArrowLeft',
  'ArrowRight',
]);

/** Vim's name for a key the prompt knows, like <C-r>, or nothing for one it leaves alone. */
export const promptKeyName = (event: KeyboardEvent<HTMLElement>) => {
  if (event.metaKey || event.altKey) return undefined;

  if (event.ctrlKey) return event.key.length === 1 ? `<C-${event.key.toLowerCase()}>` : undefined;

  return event.key.length === 1 || NAMED_KEYS.has(event.key) ? event.key : undefined;
};

// Undo and redo swap the text for the one kept, and leave the cursor where that one had it.
const travel = (history: History, action: 'undo' | 'redo', now: Snapshot) => {
  const [from, to] =
    action === 'undo' ? [history.undo, history.redo] : [history.redo, history.undo];

  const snapshot = from.pop();

  if (snapshot) to.push(now);

  return snapshot;
};

/**
 * The one-line Vim of `prompt-keys` on a real input: its mode, the cursor it draws while not
 * typing, and undo. `kind` says whether results sit under it, as a picker's do.
 */
export const usePromptInput = (kind: PromptKind) => {
  const [mode, setMode] = useState<PromptMode>('insert');
  const [pending, setPending] = useState(false);
  // Outside insert mode the input's selection only draws the cursor, so the prompt keeps its own.
  const prompt = useRef({ cursor: 0, pending: '', mode: 'insert' as PromptMode });
  const history = useRef<History>({ undo: [], redo: [] });

  const show = (input: HTMLInputElement, state: PromptState) => {
    prompt.current = { cursor: state.cursor, pending: state.pending, mode: state.mode };
    setMode(state.mode);
    setPending(Boolean(state.pending));
    input.setSelectionRange(...promptSelection(state));
  };

  const travelTo = (action: 'undo' | 'redo', input: HTMLInputElement, before: Snapshot) => {
    const snapshot = travel(history.current, action, before);

    if (!snapshot) return;

    writeValue(input, snapshot.text);
    show(input, { ...snapshot, mode: 'normal', pending: '' });
  };

  /** One key, claimed through `claim` when it stays here. Moves and closing go to `onOutcome`. */
  const edit = (
    input: HTMLInputElement,
    key: string,
    claim: () => void,
    onOutcome?: (outcome: PromptOutcome) => void,
  ) => {
    const current = prompt.current;
    const text = input.value;
    const typing = current.mode === 'insert';
    const cursor = Math.min(text.length, typing ? (input.selectionStart ?? 0) : current.cursor);
    const result = promptKey({ ...current, text, cursor }, key, kind);

    if (!result) return;

    if (result.claim) claim();

    const { state, action } = result;
    const before = { text, cursor };

    // A field that can't change, like one saving, still moves and changes mode.
    const next = input.readOnly ? { ...state, text } : state;

    if (next.text !== text || (!typing && next.mode === 'insert')) {
      history.current.undo.push(before);
      history.current.redo = [];
    }

    if (next.text !== text) writeValue(input, next.text);

    show(input, next);

    if (action?.kind === 'undo' || action?.kind === 'redo') travelTo(action.kind, input, before);
    else if (action) onOutcome?.(action);
  };

  // Outside insert mode the selection is the cursor's block, which a paste or cut would replace.
  // A paste goes in at the cursor instead, as the composer's Vim puts it, and a cut takes nothing.
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const current = prompt.current;

    if (current.mode === 'insert') return;

    event.preventDefault();

    const input = event.currentTarget;
    // One line, so a pasted line break becomes a space.
    const pasted = event.clipboardData.getData('text/plain').replace(/\r?\n/g, ' ');

    if (!pasted || input.readOnly) return;

    const text = input.value;
    const cursor = Math.min(text.length, current.cursor);
    const next = text.slice(0, cursor) + pasted + text.slice(cursor);

    history.current.undo.push({ text, cursor });
    history.current.redo = [];
    writeValue(input, next);
    show(input, { text: next, cursor: cursor + pasted.length - 1, mode: 'normal', pending: '' });
  };

  const cut = (event: ClipboardEvent<HTMLInputElement>) => {
    if (prompt.current.mode !== 'insert') event.preventDefault();
  };

  return { mode, pending, prompt, show, edit, paste, cut };
};
