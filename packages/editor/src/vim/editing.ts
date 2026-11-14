import { moveLineDown, moveLineUp, toggleComment } from '@codemirror/commands';
import { ChangeSet, type Transaction } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { Vim } from '@replit/codemirror-vim';

type VimOperator = Parameters<typeof Vim.defineOperator>[1];

type VimAction = Parameters<typeof Vim.defineAction>[1];

// Vim's own gc only knows line comments, which CSS and HTML don't have. Without any kind, or in a
// read-only file, this does nothing.
const toggleComments: VimOperator = (cm, _args, _ranges, oldAnchor) => {
  const view: EditorView = cm.cm6;
  const first = cm.posFromIndex(view.state.selection.main.from);
  const { visualMode } = cm.state.vim;

  toggleComment(view);

  if (visualMode) return first;

  // Taking a comment away can leave the line shorter than where the cursor was.
  const last = Math.max(cm.getLine(oldAnchor.line).length - 1, 0);

  return { ...oldAnchor, ch: Math.min(oldAnchor.ch, last) };
};

// All at once, so a count is one step to undo. A count can run out of file partway.
const moveLines = (view: EditorView, down: boolean, count: number) => {
  const move = down ? moveLineDown : moveLineUp;
  let { state } = view;
  let changes = ChangeSet.empty(state.doc.length);
  let moved = 0;

  const dispatch = (transaction: Transaction) => {
    ({ state } = transaction);
    changes = changes.compose(transaction.changes);
  };

  while (moved < count && move({ state, dispatch })) moved += 1;

  if (moved)
    view.dispatch({
      changes,
      selection: state.selection,
      scrollIntoView: true,
      userEvent: 'move.line',
    });

  return { moved, changes };
};

// A move in the middle of an insert isn't typing, but Vim would take the lines for text that `.`
// types again. It skips this many of a change's parts, less one.
const leaveOutOfRepeat = (changes: ChangeSet) => {
  let parts = 1;

  changes.iterChanges(() => {
    parts += 1;
  }, true);
  Vim.getVimGlobalState_().macroModeState.lastInsertModeChanges.ignoreCount = parts;
};

const moveAction =
  (down: boolean): VimAction =>
  (cm, { repeat }, vim) => {
    const { moved, changes } = moveLines(cm.cm6, down, repeat ?? 1);

    if (!moved) return;

    if (vim.insertMode) leaveOutOfRepeat(changes);

    // Vim keeps its own idea of a selection, and won't take a change made during a command as new.
    if (vim.visualMode) {
      const lines = down ? moved : -moved;

      vim.sel.anchor.line += lines;
      vim.sel.head.line += lines;
    }
  };

/** Global to the Vim package, like the rest of its keys. */
export const defineEditingKeys = () => {
  Vim.defineOperator('toggleComment', toggleComments);

  Vim.defineAction('moveLinesDown', moveAction(true));
  Vim.defineAction('moveLinesUp', moveAction(false));
};
