import { type Extension, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  gutterLineClass,
  GutterMarker,
} from '@codemirror/view';

type LineRange = { first: number; last: number };

const setDragged = StateEffect.define<LineRange | null>();

/** Lights up the lines a comment box is open on, as a diff keeps them lit while it's written. */
export const markCommentLines = (lines: LineRange | null) => setDragged.of(lines);

const line = Decoration.line({ class: 'cm-comment-drag' });

const dragged = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (lines, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setDragged));

    if (!set?.is(setDragged)) return lines.map(transaction.changes);

    if (!set.value) return Decoration.none;

    const builder = new RangeSetBuilder<Decoration>();

    // Clamped, since a box's lines can outlast a file getting shorter on disk.
    const last = Math.min(set.value.last, transaction.newDoc.lines);

    for (let number = set.value.first; number <= last; number += 1) {
      const { from } = transaction.newDoc.line(number);

      builder.add(from, from, line);
    }

    return builder.finish();
  },
  provide: (field) => EditorView.decorations.from(field),
});

const numberMarker = new (class extends GutterMarker {
  override elementClass = 'cm-comment-drag-number';
})();

const draggedNumbers = gutterLineClass.compute([dragged], (state) => {
  const builder = new RangeSetBuilder<GutterMarker>();

  for (let cursor = state.field(dragged).iter(); cursor.value; cursor.next())
    builder.add(cursor.from, cursor.from, numberMarker);

  return builder.finish();
});

export const commentDrag: Extension = [dragged, draggedNumbers];

const EDGE_PX = 24;
const EDGE_STEP_PX = 18;

/**
 * Selecting lines to comment on by dragging over their numbers, as a diff's gutter does. It ends
 * with the lines, or without them on Esc.
 */
export const dragCommentLines = (
  view: EditorView,
  anchor: number,
  finish: (first: number, last: number) => void,
  cancelled: () => void,
) => {
  let reached = anchor;

  const range = () => ({ first: Math.min(anchor, reached), last: Math.max(anchor, reached) });

  const lineAtY = (y: number) =>
    view.state.doc.lineAt(view.lineBlockAtHeight(y - view.documentTop).from).number;

  const stop = () => {
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
    window.removeEventListener('keydown', onKey, true);
    view.dispatch({ effects: setDragged.of(null) });
  };

  const onMove = ({ clientY }: MouseEvent) => {
    const { top, bottom } = view.scrollDOM.getBoundingClientRect();

    if (clientY < top + EDGE_PX) view.scrollDOM.scrollBy({ top: -EDGE_STEP_PX });
    else if (clientY > bottom - EDGE_PX) view.scrollDOM.scrollBy({ top: EDGE_STEP_PX });

    const next = lineAtY(Math.min(Math.max(clientY, top), bottom - 1));

    if (next === reached) return;

    reached = next;
    view.dispatch({ effects: setDragged.of(range()) });
  };

  const onUp = () => {
    const { first, last } = range();

    stop();
    finish(first, last);
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;

    event.preventDefault();
    event.stopPropagation();
    stop();
    cancelled();
  };

  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
  window.addEventListener('keydown', onKey, true);
  view.dispatch({ effects: setDragged.of(range()) });
};
