import type { EditorView } from '@codemirror/view';
import { Vim } from '@replit/codemirror-vim';

import { SURROUND_READ, SURROUND_READ_TAG } from './editor-keys';
import { viewOf } from './setup';
import {
  addSurrounding,
  asksForTag,
  changeSurrounding,
  deleteSurrounding,
  delimitersOf,
  findSurrounding,
  renameSurroundingTag,
  tagDelimiters,
} from './surround-text';
import type { Delimiters, SurroundEdit, Surrounding } from './surround-text';

type VimOperator = Parameters<typeof Vim.defineOperator>[1];

type VimMotion = Parameters<typeof Vim.defineMotion>[1];

type VimAction = Parameters<typeof Vim.defineAction>[1];

type Editor = Parameters<VimOperator>[0];

type Chosen = Delimiters & { renameTo?: string };

type Reader = (key: string) => void;

type Tell = (cm: Editor, text: string) => void;

// Vim only reads the next key for a command that says so up front, and `ds` doesn't know it wants
// one until `s`. So a key only this file uses waits in its buffer, and whatever comes next finishes
// the command. Esc, or a key with no character, drops it, as in `f`. Each editor waits on its own.
const readers = new WeakMap<Editor, Reader>();

const readKey = (cm: Editor, prompt: string, next: Reader) => {
  readers.set(cm, next);
  cm.state.vim?.inputState.keyBuffer.push(prompt);
};

const readAction: VimAction = (cm, { selectedCharacter }) => {
  const next = readers.get(cm);

  readers.delete(cm);

  if (selectedCharacter) next?.(selectedCharacter);
};

const apply = (cm: Editor, { changes, cursor }: SurroundEdit) => {
  const view = viewOf(cm);

  if (!view || view.state.readOnly) return;

  view.dispatch({ changes });
  cm.setCursor(cm.posFromIndex(cursor));
};

const readTag = (cm: Editor, tell: Tell, done: (chosen: Chosen) => void) => {
  let typed = '';

  const next: Reader = (key) => {
    if (key === '>' || key === '\n') {
      const tag = tagDelimiters(typed);

      if (tag) done({ ...tag, ...(key === '\n' ? { renameTo: typed.trim() } : {}) });
      else tell(cm, 'That isn’t a tag');

      return;
    }

    if (key !== '<' || typed) typed += key;

    tell(cm, `<${typed}`);
    readKey(cm, SURROUND_READ_TAG, next);
  };

  tell(cm, '<');
  readKey(cm, SURROUND_READ_TAG, next);
};

const readDelimiters = (cm: Editor, tell: Tell, done: (chosen: Chosen) => void) =>
  readKey(cm, SURROUND_READ, (key) => {
    const chosen = delimitersOf(key);

    if (asksForTag(key)) readTag(cm, tell, done);
    else if (chosen) done(chosen);
    else tell(cm, `${key} can’t surround anything`);
  });

const surroundingAt = (cm: Editor, key: string) =>
  findSurrounding(key, cm.getValue(), cm.indexFromPos(cm.getCursor()));

const editAround =
  (tell: Tell, key: string, edit: (found: Surrounding) => SurroundEdit) => (cm: Editor) => {
    const found = surroundingAt(cm, key);

    if (found) apply(cm, edit(found));
    else tell(cm, `No ${key} around here`);
  };

const replacement = (chosen: Chosen) => (found: Surrounding) =>
  chosen.renameTo && found.name
    ? renameSurroundingTag(found, chosen.renameTo)
    : changeSurrounding(found, chosen);

// `.` plays the same operator and motion again, with the same arguments, so what was typed is kept
// against them rather than asked for again.
const repeats = new WeakMap<object, (cm: Editor) => void>();
const delimiters = new WeakMap<object, Delimiters>();

const runAndKeep = (cm: Editor, args: object, run: (cm: Editor) => void) => {
  repeats.set(args, run);
  run(cm);
};

const startDelete = (cm: Editor, tell: Tell, args: object) =>
  readKey(cm, SURROUND_READ, (key) =>
    runAndKeep(cm, args, editAround(tell, key, deleteSurrounding)),
  );

const startChange = (cm: Editor, tell: Tell, args: object) =>
  readKey(cm, SURROUND_READ, (key) => {
    if (surroundingAt(cm, key)) {
      readDelimiters(cm, tell, (chosen) =>
        runAndKeep(cm, args, editAround(tell, key, replacement(chosen))),
      );
    } else tell(cm, `No ${key} around here`);
  });

// `s` after an operator. It changes nothing itself, so it returns no place for the operator to act
// on, and `y` carries on as an operator that wants a motion of its own.
const surroundMotion =
  (tell: Tell): VimMotion =>
  (cm, _head, args, vim, { operator }) => {
    const again = repeats.get(args);

    if (again) again(cm);
    else if (Vim.getVimGlobalState_().macroModeState.isPlaying) return undefined;
    else if (operator === 'delete') startDelete(cm, tell, args);
    else if (operator === 'change') startChange(cm, tell, args);
    else if (operator === 'yank') {
      vim.inputState.operator = 'surroundAdd';
      vim.inputState.operatorArgs = {};
      vim.inputState.operatorShortcut = 'ys';
    }

    return undefined;
  };

const surroundOperator =
  (tell: Tell): VimOperator =>
  (cm, args, ranges, oldAnchor) => {
    const [range] = ranges;

    if (!range) return oldAnchor;

    const ends = [cm.indexFromPos(range.anchor), cm.indexFromPos(range.head)];
    const place = { from: Math.min(...ends), to: Math.max(...ends) };

    const wrap = (chosen: Delimiters) =>
      apply(cm, addSurrounding(cm.getValue(), place, chosen, args.linewise));

    const remembered = delimiters.get(args);

    if (remembered) {
      wrap(remembered);

      return cm.getCursor();
    }

    readDelimiters(cm, tell, (chosen) => {
      delimiters.set(args, chosen);
      wrap(chosen);
    });

    return cm.state.vim?.visualMode ? cm.posFromIndex(place.from) : oldAnchor;
  };

export const defineSurroundKeys = (say: (view: EditorView, text: string) => void) => {
  const tell: Tell = (cm, text) => say(viewOf(cm), text);

  Vim.defineAction('surroundRead', readAction);
  Vim.mapCommand(`${SURROUND_READ}<character>`, 'action', 'surroundRead', {}, {});
  Vim.mapCommand(`${SURROUND_READ_TAG}<character>`, 'action', 'surroundRead', {}, {});
  Vim.defineMotion('surroundTarget', surroundMotion(tell));
  Vim.mapCommand('s', 'motion', 'surroundTarget', {}, { context: 'operatorPending' });
  Vim.defineOperator('surroundAdd', surroundOperator(tell));
};
