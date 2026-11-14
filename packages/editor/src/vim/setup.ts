import { history } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import { EditorState, Prec, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { type CodeMirror, getCM, Vim, vim } from '@replit/codemirror-vim';
import { type Chord, held, parseSequence } from '@visor/shared/keybindings';
import { chordMatches, isMac, keysFor } from '@visor/ui/keys/keymap';
import { VIM_ATTRIBUTE } from '@visor/ui/vim/dom';
import type { VimModeName } from '@visor/ui/vim/VimMode';

import { lineAfterMove } from '../file-editor/folds';
import { followVimMappings } from './mappings';
import { findTextObject, TEXT_OBJECTS } from './vim-text-objects';

// Vim's setup that every CodeMirror editor with Vim shares, the file editor and the composer alike.

type VimRegisters = {
  pushText: (
    name: string,
    operator: string,
    text: string,
    linewise?: boolean,
    ...rest: unknown[]
  ) => void;
};

export const viewOf = (cm: CodeMirror) => (cm as unknown as { cm6: EditorView }).cm6;

type Position = { line: number; ch: number };

type VimEditor = CodeMirror & {
  getValue: () => string;
  indexFromPos: (position: Position) => number;
  posFromIndex: (index: number) => Position;
  state: { vim?: { visualMode?: boolean } };
};

type ObjectArgs = { object: string; inner: boolean };

const selectTextObject = (cm: CodeMirror, head: Position, { object, inner }: ObjectArgs) => {
  const editor = cm as VimEditor;

  const range = findTextObject(object, inner, {
    text: editor.getValue(),
    at: editor.indexFromPos(head),
    tree: syntaxTree(viewOf(cm).state),
  });

  if (!range) return null;

  // Visual mode's cursor sits on its last character, and an operator's range ends after it.
  const visual = editor.state.vim?.visualMode && range.to > range.from;

  return [
    editor.posFromIndex(range.from),
    editor.posFromIndex(visual ? range.to - 1 : range.to),
  ] as [Position, Position];
};

const defineTextObjects = () => {
  Vim.defineMotion('miniAi', (cm, head, args) =>
    selectTextObject(cm, head, args as unknown as ObjectArgs),
  );

  for (const object of TEXT_OBJECTS)
    for (const inner of [false, true])
      Vim.mapCommand(`${inner ? 'i' : 'a'}${object}`, 'motion', 'miniAi', { object, inner }, {});
};

// Backspace goes back over line ends, as Vim's own does, where h stops at the start of a line.
const defineBackspace = () => {
  Vim.defineMotion('moveBackOverLines', (cm, head, { repeat }) => {
    const editor = cm as unknown as VimEditor;

    return editor.posFromIndex(Math.max(0, editor.indexFromPos(head) - (repeat ?? 1)));
  });
  Vim.mapCommand('<BS>', 'motion', 'moveBackOverLines', {}, { context: 'normal' });
};

const yankListeners = new WeakMap<EditorView, (text: string) => void>();

// The package's dd on the last line takes the line break before it rather than the line's own, so
// P would put the line back below a blank one. Vim keeps a line with its break at the end.
const asLine = (text: string, linewise?: boolean) =>
  linewise && text.startsWith('\n') && !text.endsWith('\n') ? `${text.slice(1)}\n` : text;

// Yanks reach the system clipboard, as Zed's do, so they paste anywhere, and the agent.
const followRegisters = () => {
  const registers = Vim.getRegisterController() as unknown as VimRegisters;
  const pushText = registers.pushText.bind(registers);

  registers.pushText = (name, operator, text, linewise, ...rest) => {
    pushText(name, operator, asLine(text, linewise), linewise, ...rest);

    if (operator !== 'yank') return;

    void navigator.clipboard?.writeText(text).catch(() => {});

    const editor = document.activeElement?.closest<HTMLElement>('.cm-editor');
    const view = editor && EditorView.findFromDOM(editor);

    if (view) yankListeners.get(view)?.(text);
  };
};

type InsertChanges = ReturnType<
  typeof Vim.getVimGlobalState_
>['macroModeState']['lastInsertModeChanges'];

const insertChanges = new WeakMap<CodeMirror, InsertChanges>();

// Vim keeps each editor's last command for `.`, but what was typed after it once for every editor,
// so `.` in one box could type what went into another. Each editor keeps its own: a key goes to the
// editor it's handled in, and typing, which Vim hears afterwards, to the one with focus.
let typingInto: CodeMirror | undefined;

const switchInsertChanges = (cm: CodeMirror) => {
  let own = insertChanges.get(cm);

  if (!own) {
    own = { changes: [], expectCursorActivityForChange: false };
    insertChanges.set(cm, own);
  }

  Vim.getVimGlobalState_().macroModeState.lastInsertModeChanges = own;
};

const typeInto = (cm: CodeMirror) => {
  typingInto = cm;
  switchInsertChanges(cm);
};

const keepInsertChangesApart = () => {
  const handleKey = Vim.handleKey.bind(Vim);

  Vim.handleKey = (cm, key, origin) => {
    switchInsertChanges(cm);

    try {
      return handleKey(cm, key, origin);
    } finally {
      if (typingInto) switchInsertChanges(typingInto);
    }
  };
};

let configured = false;
const definedOwn = new Set<() => void>();

/**
 * Vim is global to its package, so each set of keys is defined once, in this order: what every
 * editor has, then `own`, the keys of the editor asking, then the owner's mappings over all of them,
 * so theirs go first.
 */
export const configureVim = (own?: () => void) => {
  const shared = !configured;
  const fresh = own !== undefined && !definedOwn.has(own);

  if (!shared && !fresh) return;

  if (shared) {
    configured = true;
    defineTextObjects();
    defineBackspace();
    followRegisters();
    keepInsertChangesApart();
  }

  if (own && fresh) {
    definedOwn.add(own);
    own();
  }

  followVimMappings();
};

// Vim undoes a whole change at once, however long the typing took. An insert that a command started,
// like ciw or o, also joins that command's own edit, which lands while the same key is handled, just
// before the mode changes. Telling them apart by the key rather than by time keeps a slow machine
// from splitting them. Only one editor takes keys at a time, so this follows the one that does,
// which is `view` with a split.
const session: {
  view?: EditorView;
  inserting: boolean;
  first: boolean;
  joinsCommand: boolean;
  keyEdited: boolean;
} = { inserting: false, first: false, joinsCommand: false, keyEdited: false };

const startInsert = (view: EditorView) => {
  session.view = view;
  session.inserting = true;
  session.first = true;
  session.joinsCommand = session.keyEdited;
};

const joinsUndoGroup = () => {
  if (!session.inserting) return false;

  if (!session.first) return true;

  session.first = false;

  return session.joinsCommand;
};

// The history doesn't ask about the first edit it ever holds, which a second pane's often is, so
// this notes that the insert's first has gone by.
const noteEdits = EditorView.updateListener.of((update) => {
  if (!update.docChanged) return;

  session.keyEdited = true;

  if (update.transactions.some((transaction) => transaction.isUserEvent('input')))
    session.first = false;
});

// Moving the cursor isn't a step to undo in Vim, and in the history it would split a change in two.
const movesStayOutOfHistory = EditorState.transactionExtender.of((transaction) =>
  transaction.docChanged ? null : { annotations: Transaction.addToHistory.of(false) },
);

// History only joins typing, so Enter or a paste in the middle of an insert would otherwise split
// what one `u` undoes.
const insertsJoin = EditorState.transactionFilter.of((transaction) => {
  if (!session.inserting || !transaction.isUserEvent('input')) return transaction;

  // Taken for typing, a completion that was just picked would open the menu again.
  if (transaction.isUserEvent('input.type') || transaction.isUserEvent('input.complete'))
    return transaction;

  return {
    changes: transaction.changes,
    selection: transaction.selection,
    effects: transaction.effects,
    scrollIntoView: transaction.scrollIntoView,
    userEvent: 'input.type',
  };
});

export const isInserting = () => session.inserting;

/** Undo as Vim has it, on its own so that it can start over. */
export const vimHistory = () =>
  history({ newGroupDelay: Number.MAX_SAFE_INTEGER, joinToEvent: joinsUndoGroup });

/** Vim itself, and how its changes go into the history. */
export const vimEditing = () => [
  vim(),
  heldLeaveKeysFirst,
  noteEdits,
  movesStayOutOfHistory,
  insertsJoin,
];

type VimState = {
  vim?: {
    visualMode?: boolean;
    lastHPos?: number;
    inputState?: {
      motion?: string | null;
      keyBuffer?: string[];
      operator?: string | null;
      operatorShortcut?: string;
    };
  };
};

/** Vim's own state for this editor, which the package's types only partly describe. */
export const vimStateOf = (cm: CodeMirror) => (cm.state as unknown as VimState).vim;

// Vim moves by screen lines and takes a longer jump to mean a fold. A comment among the lines looks
// like one, and j would land far past it. So j and its count go by lines, with a real fold as one
// line, whatever's between them or however they wrap, and only gj and scrolling go by screen lines.
const keepLineMovesExact = (cm: CodeMirror) => {
  const findPosV = cm.findPosV.bind(cm);

  cm.findPosV = (start, amount, unit, goalColumn) => {
    if (unit !== 'line') return findPosV(start, amount, unit, goalColumn);

    const state = vimStateOf(cm);
    const line = lineAfterMove(viewOf(cm).state, start.line + 1, Math.round(amount)) - 1;

    if (state?.inputState?.motion !== 'moveByLines') {
      const found = findPosV(start, amount, unit, goalColumn);

      if (amount > 0 ? found.line <= line : found.line >= line) return found;
    }

    const ch = Math.min(state?.lastHPos ?? start.ch, cm.getLine(line).length);

    return { line, ch } as ReturnType<typeof findPosV>;
  };
};

// Vim's names for the keys whose names in the keymap differ.
const VIM_KEY_NAMES: Record<string, string> = {
  ' ': 'Space',
  Enter: 'CR',
  Escape: 'Esc',
  Backspace: 'BS',
  Delete: 'Del',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
};

// A plain character is typed until the rest of its keys follow, as Vim types the first j of jj.
const isTyped = (chord: Chord) => chord.key.length === 1 && !held(chord);

// A key in Vim's notation, like <C-j> or <S-F2>.
const vimKeyOf = (chord: Chord) => {
  if (isTyped(chord)) return chord.key === ' ' ? '<Space>' : chord.key;

  const command = chord.mod && isMac();

  const modifiers = [
    (chord.ctrl || (chord.mod && !command)) && 'C-',
    chord.alt && 'A-',
    command && 'M-',
    chord.shift && 'S-',
  ];

  return `<${modifiers.filter(Boolean).join('')}${VIM_KEY_NAMES[chord.key] ?? chord.key}>`;
};

let insertLeaveKeys: string[] = [];
let heldLeaveChords: Chord[] = [];

// The owner's keys out of insert mode, like jj, from the keymap. Read as an editor connects, so a
// change in Settings applies from the next one. Vim takes a map starting with : for a command line.
const mapInsertLeave = () => {
  for (const keys of insertLeaveKeys) Vim.unmap(keys, 'insert');

  const sequences = keysFor('insert.leave').flatMap((text) => {
    const chords = parseSequence(text);

    return chords ? [chords] : [];
  });

  insertLeaveKeys = sequences
    .map((chords) => chords.map(vimKeyOf).join(''))
    .filter((keys) => !keys.startsWith(':'));
  heldLeaveChords = sequences.flat().filter((chord) => !isTyped(chord));

  for (const keys of insertLeaveKeys) Vim.map(keys, '<Esc>', 'insert');
};

// A held or named key goes to Vim under the name it's mapped by, once the keymap matches it, since
// what Vim would call the press itself changes with macOS's Option and with AltGr.
const heldLeaveKeysFirst = Prec.high(
  EditorView.domEventHandlers({
    keydown: (event, view) => {
      const cm = getCM(view);

      if (!cm?.state.vim?.insertMode) return false;

      const chord = heldLeaveChords.find((leave) => chordMatches(leave, event));

      if (!chord || !Vim.handleKey(cm, vimKeyOf(chord), 'user')) return false;

      event.preventDefault();

      return true;
    },
  }),
);

/** The modes an editor's Vim reports. Search and command lines are the file editor's own. */
export type VimEditorMode = Exclude<VimModeName, 'search' | 'command'>;

const MODES: Record<string, VimEditorMode> = {
  normal: 'normal',
  insert: 'insert',
  replace: 'insert',
  visual: 'visual',
};

type VimEditorHost = {
  mode: (mode: VimEditorMode) => void;
  /** After each key Vim takes, and once a command's done. */
  key: (cm: CodeMirror) => void;
  /** Yanked, so also on the clipboard. */
  yank?: (text: string) => void;
};

/** Follows one editor's Vim: its mode, keys and yanks. Returns what to call when it closes. */
export const connectVimEditor = (view: EditorView, host: VimEditorHost) => {
  const cm = getCM(view);

  if (!cm) return () => {};

  keepLineMovesExact(cm);

  if (host.yank) yankListeners.set(view, host.yank);

  const onMode = ({ mode, subMode }: { mode: string; subMode?: string }) => {
    // Replace mode's typing is one change too.
    if (mode === 'insert' || mode === 'replace') startInsert(view);
    else if (session.view === view) session.inserting = false;

    host.mode(subMode === 'linewise' ? 'visual-line' : (MODES[mode] ?? 'normal'));
  };

  // In the middle of a command, like f or r, Space is what it's waiting for, not the leader.
  const onKey = () => {
    const { keyBuffer, operator } = vimStateOf(cm)?.inputState ?? {};

    view.contentDOM.toggleAttribute(VIM_ATTRIBUTE.pending, Boolean(keyBuffer?.length || operator));
    host.key(cm);
  };

  // Each pane keeps its own mode, and the keys and typing that come next are for this one's.
  const onFocus = () => {
    session.view = view;
    session.inserting = Boolean(cm.state.vim?.insertMode);
    session.first = false;
    typeInto(cm);
  };

  // Each key starts clean, so only its own edit joins the insert it starts.
  const onKeyStart = () => {
    session.keyEdited = false;
  };

  if (view.hasFocus) typeInto(cm);

  view.contentDOM.addEventListener('keydown', onKeyStart, { capture: true });
  view.contentDOM.addEventListener('focus', onFocus);
  cm.on('vim-mode-change', onMode);
  cm.on('vim-keypress', onKey);
  cm.on('vim-command-done', onKey);
  mapInsertLeave();

  return () => {
    view.contentDOM.removeEventListener('keydown', onKeyStart, { capture: true });
    view.contentDOM.removeEventListener('focus', onFocus);
    cm.off('vim-mode-change', onMode);
    cm.off('vim-keypress', onKey);
    cm.off('vim-command-done', onKey);
    yankListeners.delete(view);

    if (session.view === view) session.inserting = false;

    if (typingInto === cm) typingInto = undefined;
  };
};
