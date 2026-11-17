import { type Extension, Prec } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { type CodeMirror, getCM, Vim } from '@replit/codemirror-vim';
import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';

import {
  configureVim,
  connectVimEditor,
  viewOf,
  vimEditing,
  type VimEditorMode,
  vimHistory,
} from './setup';

/** What a box that isn't a file, like the composer, hears from its Vim. */
export type FieldVimHost = {
  mode: (mode: VimEditorMode) => void;
  /** The keys of a command that waits for more, or nothing once none does. */
  pending: (typed: string) => void;
  /** Normal mode's keys, by Vim's names like <CR>, that the box takes for its own actions. */
  keys: Readonly<Record<string, () => void>>;
};

const hosts = new WeakMap<EditorView, FieldVimHost>();

// Vim's keys are global, but these belong to one box, and the file editor keeps Enter and Ctrl-D as
// Vim has them. So each goes in under a character nothing types, which only that box presses.
const FIRST_KEY = 0xe200;

const ownKeys = new Map<string, string>();

const ownKey = (name: string) => {
  const known = ownKeys.get(name);

  if (known) return known;

  const key = String.fromCharCode(FIRST_KEY + ownKeys.size);
  const action = `field ${name}`;

  ownKeys.set(name, key);
  Vim.defineAction(action, (cm: CodeMirror) => hosts.get(viewOf(cm))?.keys[name]?.());
  Vim.mapCommand(key, 'action', action, {}, { context: 'normal' });

  return key;
};

// Only in normal mode, and with nothing waiting but a count, so f and Enter or d and Ctrl-D stay
// Vim's. Escape after a count drops the count instead.
const takesKey = (cm: CodeMirror, name: string) => {
  const vim = cm.state.vim;

  if (!vim || vim.insertMode || vim.visualMode || vim.inputState.operator) return false;

  const { keyBuffer } = vim.inputState;

  if (name === '<Esc>') return keyBuffer.length === 0;

  return keyBuffer.every((key) => /^\d$/.test(key));
};

const ownKeysFirst = Prec.high(
  EditorView.domEventHandlers({
    keydown: (event, view) => {
      const cm = getCM(view);
      const vim = cm?.state.vim;
      const name = vim ? Vim.vimKeyFromEvent(event, vim) : undefined;

      if (!cm || !name || !hosts.get(view)?.keys[name] || !takesKey(cm, name)) return false;

      event.preventDefault();
      Vim.handleKey(cm, ownKey(name), 'user');

      return true;
    },
  }),
);

// What's typed of a command, as Vim shows it. Insert mode's, like the first j of jj, is typing.
const typedOf = (cm: CodeMirror) => {
  const vim = cm.state.vim;

  if (!vim || vim.insertMode) return '';

  const { keyBuffer, operator } = vim.inputState;

  return keyBuffer.length || operator ? vim.status : '';
};

// Leaves whatever's half typed or selected, so `i` starts typing rather than an object.
const enterInsert = (view: EditorView) => {
  const cm = getCM(view);

  if (!cm || cm.state.vim?.insertMode) return;

  Vim.handleKey(cm, '<Esc>', 'user');
  Vim.handleKey(cm, 'i', 'user');
};

// Arriving from another pane with Ctrl+J and the like starts in normal mode, as a Neovim window
// does; i types.
const enterNormal = (view: EditorView) => {
  const cm = getCM(view);

  if (cm?.state.vim?.insertMode) Vim.handleKey(cm, '<Esc>', 'user');
};

/**
 * Vim for a box that isn't a file, with the file editor's objects, undo, keys out of insert mode
 * and the owner's mappings. It starts in insert mode, ready to type.
 */
export const fieldVim = (host: FieldVimHost) => {
  let current: EditorView | undefined;

  configureVim();

  const connection = ViewPlugin.define((view) => {
    current = view;
    hosts.set(view, host);

    const disconnect = connectVimEditor(view, {
      mode: host.mode,
      key: (cm) => host.pending(typedOf(cm)),
    });

    const arrive = () => enterNormal(view);

    view.dom.addEventListener('vimpanefocus', arrive);
    // Vim starts out in normal mode, and changing it can't wait inside this update.
    queueMicrotask(() => enterInsert(view));

    return {
      destroy: () => {
        view.dom.removeEventListener('vimpanefocus', arrive);
        disconnect();
        hosts.delete(view);

        if (current === view) current = undefined;
      },
    };
  });

  const extension: Extension = [
    vimHistory(),
    vimEditing(),
    connection,
    ownKeysFirst,
    // Where focus lands moving into a marked pane with the box in it, like the composer's.
    EditorView.contentAttributes.of({ [VIM_ATTRIBUTE.paneFocus]: '' }),
  ];

  return {
    extension,
    /** Back to typing where the cursor is. */
    insert: () => {
      if (current) enterInsert(current);
    },
  };
};
