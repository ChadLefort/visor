import {
  foldAll,
  foldedRanges,
  foldEffect,
  foldGutter,
  forceParsing,
  toggleFold,
} from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

/** The lines one row on screen holds, counting from one: just this line, unless it's in a fold. */
export const rowOf = (state: EditorState, line: number) => {
  const { doc } = state;
  const folds = foldedRanges(state);
  let { from, to } = doc.line(line);

  // Folds can follow each other along a row, as `} else {` has them.
  for (let grew = folds.size > 0; grew;) {
    grew = false;
    folds.between(from, to, (foldFrom, foldTo) => {
      const first = doc.lineAt(foldFrom).from;
      const last = doc.lineAt(foldTo).to;

      if (first >= from && last <= to) return;

      from = Math.min(from, first);
      to = Math.max(to, last);
      grew = true;
    });
  }

  return { first: doc.lineAt(from).number, last: doc.lineAt(to).number };
};

const rowStep = (state: EditorState, line: number, forward: boolean) => {
  const { first, last } = rowOf(state, line);

  if (forward) return last < state.doc.lines ? last + 1 : line;

  return first > 1 ? rowOf(state, first - 1).first : line;
};

/** The line this many rows away, as far as the file goes, where a fold is one row as it is in Vim. */
export const lineAfterMove = (state: EditorState, line: number, amount: number) => {
  if (!foldedRanges(state).size) return Math.min(Math.max(line + amount, 1), state.doc.lines);

  let reached = line;

  for (let step = 0; step < Math.abs(amount); step += 1)
    reached = rowStep(state, reached, amount > 0);

  return reached;
};

/** How many rows apart two lines are, which is the count that moves from one to the other. */
export const rowsBetween = (state: EditorState, one: number, other: number) => {
  const { doc } = state;
  const first = Math.min(one, other);
  const last = Math.max(one, other);
  let hidden = 0;

  foldedRanges(state).between(doc.line(first).from, doc.line(last).to, (from, to) => {
    hidden += Math.min(doc.lineAt(to).number, last) - Math.max(doc.lineAt(from).number, first);
  });

  return last - first - hidden;
};

/**
 * The line a comment on this line sits under. Folded, that's the fold's last, so a comment stays in
 * sight just below its fold, and a box that's being written never goes away.
 */
export const lineBelowFold = (state: EditorState, line: number) =>
  line < 1 ? line : rowOf(state, Math.min(line, state.doc.lines)).last;

const foldedHere = ({ state }: EditorView, at: { from: number; to: number }) => {
  let found = false;

  foldedRanges(state).between(at.from, at.to, () => {
    found = true;
  });

  return found;
};

/** `zc`: closes the fold the cursor's in, unless the cursor's line already is one. */
export const closeFold = (view: EditorView) =>
  foldedHere(view, view.lineBlockAt(view.state.selection.main.head)) || toggleFold(view);

/** `zM`: all of the file, not just as far as it has been read so far. */
export const closeAllFolds = (view: EditorView) => {
  forceParsing(view, view.state.doc.length, 200);

  return foldAll(view);
};

// Vim leaves the cursor on a closed fold's first line. Hidden inside, the next move would open it.
const cursorLeavesFold = EditorState.transactionFilter.of((transaction) => {
  const { head } = transaction.newSelection.main;

  for (const effect of transaction.effects) {
    if (!effect.is(foldEffect) || head <= effect.value.from || head >= effect.value.to) continue;

    const { from } = effect.value;
    const doc = transaction.newDoc;
    const column = head - doc.lineAt(head).from;
    const anchor = Math.min(doc.lineAt(from).from + column, from);

    return [transaction, { selection: { anchor }, sequential: true }];
  }

  return transaction;
});

const foldMarker = (open: boolean) => {
  const marker = document.createElement('span');

  marker.className = open ? 'cm-fold-marker' : 'cm-fold-marker cm-fold-closed';
  marker.textContent = '›';
  marker.title = open ? 'Fold' : 'Unfold';

  return marker;
};

const foldTheme = EditorView.theme({
  '.cm-foldGutter .cm-gutterElement': { padding: '0 0 0 var(--space-1)', cursor: 'pointer' },
  '.cm-fold-marker': { display: 'inline-block', width: '1ch', textAlign: 'center' },
  '.cm-foldGutter span.cm-fold-marker': { padding: '0', opacity: '0' },
  '.cm-foldGutter span.cm-fold-marker:not(.cm-fold-closed)': { transform: 'rotate(90deg)' },
  '.cm-gutters:hover .cm-fold-marker, .cm-foldGutter span.cm-fold-closed': { opacity: '1' },
  // Nothing hovers on a phone, so it's always there.
  '@media (hover: none)': { '.cm-foldGutter span.cm-fold-marker': { opacity: '1' } },
  '.cm-foldPlaceholder': {
    margin: '0 var(--space-1)',
    padding: '0 var(--space-1)',
    border: '0',
    borderRadius: 'var(--radius-xs)',
    backgroundColor: 'color-mix(in srgb, var(--text) 10%, transparent)',
    color: 'var(--muted)',
  },
});

/**
 * Folding, with its own column left of the line numbers: the plus on a number reaches past their
 * right side, where a fold's marker would sit under it.
 */
export const folding: Extension = [
  foldGutter({
    markerDOM: foldMarker,
    // Focus stays in the file, for Vim's keys.
    domEventHandlers: { mousedown: () => true },
  }),
  cursorLeavesFold,
  foldTheme,
];
