import {
  closeCompletion,
  completeAnyWord,
  type Completion,
  type CompletionContext,
  insertCompletionText,
  pickedCompletion,
  startCompletion,
} from '@codemirror/autocomplete';
import { Prec } from '@codemirror/state';
import { type EditorView, keymap } from '@codemirror/view';
import { getCM } from '@replit/codemirror-vim';

import { isInserting } from '../vim/setup';
import { completionMenu } from './completion-menu';

// Taken as typing, since history won't join a picked suggestion to the insert it's part of, and one
// `u` undoes the whole insert. Nothing here opens on typing, so it can't bring the menu back.
const insertWord = (view: EditorView, completion: Completion, from: number, to: number) => {
  closeCompletion(view);
  view.dispatch({
    ...insertCompletionText(view.state, completion.label, from, to),
    annotations: pickedCompletion.of(completion),
    userEvent: 'input.type',
  });
};

const vimInserting = (view: EditorView) => Boolean(getCM(view)) && isInserting();

const words = async (context: CompletionContext) => {
  const { state, view } = context;

  if (state.readOnly || (view && getCM(view) && !isInserting())) return null;

  const found = await completeAnyWord(context);

  if (!found) return null;

  return { ...found, options: found.options.map((word) => ({ ...word, apply: insertWord })) };
};

// With the menu shut, Vim's own key for this. Ctrl-Space is the menu's, for every file.
const openWithCtrlN = Prec.highest(
  keymap.of([{ key: 'Ctrl-n', run: (view) => vimInserting(view) && startCompletion(view) }]),
);

/** Words from the file, on request, for a file with no language server to ask. */
export const wordCompletion = [
  completionMenu({ override: [words], activateOnTyping: false }),
  openWithCtrlN,
];
