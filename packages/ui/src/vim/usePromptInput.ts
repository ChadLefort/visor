import { PROMPT_KEYS } from '@visor/shared/vim/prompt-vim';
import type { PromptMode } from '@visor/shared/vim/prompt-vim';
import { useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent } from 'react';

import { promptKey, promptSelection } from './prompt-keys';
import type { PromptAction, PromptKind, PromptState } from './prompt-keys';
import { isPaneLanding } from './regions';

type Snapshot = { text: string; cursor: number };

type History = { undo: Snapshot[]; redo: Snapshot[] };

export type PromptOutcome = Extract<PromptAction, { kind: 'move' | 'close' }>;

export const writeValue = (input: HTMLInputElement, text: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const NAMED_KEYS = new Set<string>([
  PROMPT_KEYS.escape,
  PROMPT_KEYS.enter,
  PROMPT_KEYS.backspace,
  PROMPT_KEYS.down,
  PROMPT_KEYS.up,
  PROMPT_KEYS.left,
  PROMPT_KEYS.right,
]);

// WebKit sends the keydown that ends a composition after compositionend, so only its keyCode
// marks it as the input method's, as Esc cancelling a Japanese or Chinese composition.
const IME_KEY_CODE = 229;

export const isPromptKey = ({ nativeEvent }: KeyboardEvent<HTMLElement>) =>
  nativeEvent.isTrusted &&
  !nativeEvent.isComposing &&
  // oxlint-disable-next-line typescript/no-deprecated -- Safari sends an IME's keydown with keyCode 229 and isComposing still false
  nativeEvent.keyCode !== IME_KEY_CODE;

export const promptKeyName = (event: KeyboardEvent<HTMLElement>) => {
  if (event.metaKey || event.altKey) return undefined;

  if (event.ctrlKey) return event.key.length === 1 ? `<C-${event.key.toLowerCase()}>` : undefined;

  return event.key.length === 1 || NAMED_KEYS.has(event.key) ? event.key : undefined;
};

const copy = (text: string) => void navigator.clipboard?.writeText(text).catch(() => {});

const travel = (history: History, action: 'undo' | 'redo', now: Snapshot) => {
  const [from, to] =
    action === 'undo' ? [history.undo, history.redo] : [history.redo, history.undo];

  const snapshot = from.pop();

  if (snapshot) to.push(now);

  return snapshot;
};

export const usePromptInput = (kind: PromptKind) => {
  const [mode, setMode] = useState<PromptMode>('insert');
  const [pending, setPending] = useState(false);

  // Outside insert mode the input's selection only draws the cursor, so the prompt keeps its own.
  const prompt = useRef<Omit<PromptState, 'text'>>({
    cursor: 0,
    pending: '',
    mode: 'insert',
  });

  const history = useRef<History>({ undo: [], redo: [] });

  const show = (input: HTMLInputElement, state: PromptState) => {
    prompt.current = {
      cursor: state.cursor,
      pending: state.pending,
      mode: state.mode,
      anchor: state.anchor,
    };
    setMode(state.mode);
    setPending(Boolean(state.pending));
    input.setSelectionRange(...promptSelection(state));
  };

  const land = (input: HTMLInputElement) => {
    if (!isPaneLanding(input)) return false;

    const cursor = Math.max(0, (input.selectionStart ?? input.value.length) - 1);

    show(input, { text: input.value, cursor, mode: 'normal', pending: '' });

    return true;
  };

  const travelTo = (action: 'undo' | 'redo', input: HTMLInputElement, before: Snapshot) => {
    const snapshot = travel(history.current, action, before);

    if (!snapshot) return;

    writeValue(input, snapshot.text);
    show(input, { ...snapshot, mode: 'normal', pending: '' });
  };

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

    const next = input.readOnly ? { ...state, text } : state;

    if (next.text !== text || (!typing && next.mode === 'insert')) {
      history.current.undo.push(before);
      history.current.redo = [];
    }

    if (next.text !== text) writeValue(input, next.text);

    show(input, next);

    if (action?.kind === 'undo' || action?.kind === 'redo') travelTo(action.kind, input, before);
    else if (action?.kind === 'yank') copy(action.text);
    else if (action) onOutcome?.(action);
  };

  // Outside insert mode the selection is the cursor's block, which a paste or cut would replace.
  // A paste goes in at the cursor instead, as the composer's Vim puts it, and a cut takes nothing.
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const current = prompt.current;

    if (current.mode === 'insert') return;

    event.preventDefault();

    const input = event.currentTarget;
    const pasted = event.clipboardData.getData('text/plain').replaceAll(/\r?\n/g, ' ');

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

  return { mode, pending, prompt, show, land, edit, paste, cut };
};
