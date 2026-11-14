import type { EditorView } from '@codemirror/view';
import { Vim } from '@replit/codemirror-vim';

import { SURROUND_READ, SURROUND_READ_TAG } from './editor-keys';
import {
  addSurrounding,
  asksForTag,
  changeSurrounding,
  deleteSurrounding,
  type Delimiters,
  delimitersOf,
  findSurrounding,
  renameSurroundingTag,
  type SurroundEdit,
  type Surrounding,
  tagDelimiters,
} from './surround-text';

type VimOperator = Parameters<typeof Vim.defineOperator>[1];

type VimMotion = Parameters<typeof Vim.defineMotion>[1];

type VimAction = Parameters<typeof Vim.defineAction>[1];

type Editor = Parameters<VimOperator>[0];

/** What was typed for the new delimiters. A tag ended with Enter keeps the old one's attributes. */
type Chosen = Delimiters & { renameTo?: string };

type Reader = (key: string) => void;

let say: (view: EditorView, text: string) => void = () => {};

const tell = (cm: Editor, text: string) => say(cm.cm6, text);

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

// One change, so one `u`, and nothing at all in a read-only file.
const apply = (cm: Editor, { changes, cursor }: SurroundEdit) => {
  const view = cm.cm6;

  if (!view || view.state.readOnly) return;

  view.dispatch({ changes });
  cm.setCursor(cm.posFromIndex(cursor));
};

const readTag = (cm: Editor, done: (chosen: Chosen) => void) => {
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

const readDelimiters = (cm: Editor, done: (chosen: Chosen) => void) =>
  readKey(cm, SURROUND_READ, (key) => {
    const chosen = delimitersOf(key);

    if (asksForTag(key)) readTag(cm, done);
    else if (chosen) done(chosen);
    else tell(cm, `${key} can’t surround anything`);
  });

const surroundingAt = (cm: Editor, key: string) =>
  findSurrounding(key, cm.getValue(), cm.indexFromPos(cm.getCursor()));

const editAround = (key: string, edit: (found: Surrounding) => SurroundEdit) => (cm: Editor) => {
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

const startDelete = (cm: Editor, args: object) =>
  readKey(cm, SURROUND_READ, (key) => runAndKeep(cm, args, editAround(key, deleteSurrounding)));

const startChange = (cm: Editor, args: object) =>
  readKey(cm, SURROUND_READ, (key) => {
    if (surroundingAt(cm, key))
      readDelimiters(cm, (chosen) => runAndKeep(cm, args, editAround(key, replacement(chosen))));
    else tell(cm, `No ${key} around here`);
  });

// `s` after an operator. It changes nothing itself, so it returns no place for the operator to act
// on, and `y` carries on as an operator that wants a motion of its own.
const surroundMotion: VimMotion = (cm, _head, args, vim, { operator }) => {
  const again = repeats.get(args);

  if (again) again(cm);
  else if (Vim.getVimGlobalState_().macroModeState.isPlaying) return undefined;
  else if (operator === 'delete') startDelete(cm, args);
  else if (operator === 'change') startChange(cm, args);
  else if (operator === 'yank') {
    vim.inputState.operator = 'surroundAdd';
    vim.inputState.operatorArgs = {};
    vim.inputState.operatorShortcut = 'ys';
  }

  return undefined;
};

const surroundOperator: VimOperator = (cm, args, ranges, oldAnchor) => {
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

  readDelimiters(cm, (chosen) => {
    delimiters.set(args, chosen);
    wrap(chosen);
  });

  return cm.state.vim?.visualMode ? cm.posFromIndex(place.from) : oldAnchor;
};

/** vim-surround's keys, since `gs` here adds to the next message. Global, like the rest of Vim's. */
export const defineSurroundKeys = (sayInEditor: typeof say) => {
  say = sayInEditor;
  Vim.defineAction('surroundRead', readAction);
  Vim.mapCommand(`${SURROUND_READ}<character>`, 'action', 'surroundRead', {}, {});
  Vim.mapCommand(`${SURROUND_READ_TAG}<character>`, 'action', 'surroundRead', {}, {});
  Vim.defineMotion('surroundTarget', surroundMotion);
  Vim.mapCommand('s', 'motion', 'surroundTarget', {}, { context: 'operatorPending' });
  Vim.defineOperator('surroundAdd', surroundOperator);
};
