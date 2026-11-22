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

// The line a finger is on, which shows the plus a pointer's hover would.
const setTouched = StateEffect.define<number | null>();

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

const touched = StateField.define<number | null>({
  create: () => null,
  update: (line, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setTouched));

    return set?.is(setTouched) ? set.value : line;
  },
});

const numberMarker = new (class extends GutterMarker {
  override elementClass = 'cm-comment-drag-number';
})();

const touchedMarker = new (class extends GutterMarker {
  override elementClass = 'cm-comment-drag-number cm-comment-drag-touched';
})();

const draggedNumbers = gutterLineClass.compute([dragged, touched], (state) => {
  const builder = new RangeSetBuilder<GutterMarker>();
  const finger = state.field(touched);

  for (let cursor = state.field(dragged).iter(); cursor.value; cursor.next()) {
    const marker =
      finger !== null && state.doc.lineAt(cursor.from).number === finger
        ? touchedMarker
        : numberMarker;

    builder.add(cursor.from, cursor.from, marker);
  }

  return builder.finish();
});

export const commentDrag: Extension = [dragged, touched, draggedNumbers];

const EDGE_PX = 24;
const EDGE_STEP_PX = 18;

// The line a drag is over, scrolling on when it's near an edge.
const lineUnder = (view: EditorView, clientY: number) => {
  const { top, bottom } = view.scrollDOM.getBoundingClientRect();

  if (clientY < top + EDGE_PX) view.scrollDOM.scrollBy({ top: -EDGE_STEP_PX });
  else if (clientY > bottom - EDGE_PX) view.scrollDOM.scrollBy({ top: EDGE_STEP_PX });

  const y = Math.min(Math.max(clientY, top), bottom - 1);

  return view.state.doc.lineAt(view.lineBlockAtHeight(y - view.documentTop).from).number;
};

/** The mouse, or the finger that started the drag, by its touch's identifier. */
export type DragInput = { mouse: true } | { touch: number };

type DragEvent = MouseEvent | TouchEvent;

// The mouse's own events, or the touch events of the finger that started the drag. Touch rather than
// pointer events, since WebKit cancels a finger's pointer once it moves even where nothing scrolls.
const dragEvents = (input: DragInput) =>
  'touch' in input
    ? ({
        move: 'touchmove',
        up: 'touchend',
        finger: true,
        yOf: (event: DragEvent) =>
          'changedTouches' in event
            ? Array.from(event.changedTouches).find(({ identifier }) => identifier === input.touch)
                ?.clientY
            : undefined,
      } as const)
    : ({
        move: 'mousemove',
        up: 'mouseup',
        finger: false,
        yOf: (event: DragEvent) => ('clientY' in event ? event.clientY : undefined),
      } as const);

/**
 * Selecting lines to comment on by dragging over their numbers, as a diff's gutter does. It ends
 * with the lines, or without them on Esc or when the browser takes a finger's touch back.
 */
export const dragCommentLines = (
  view: EditorView,
  anchor: number,
  input: DragInput,
  finish: (first: number, last: number) => void,
  cancelled: () => void,
) => {
  let reached = anchor;

  const { move, up, finger, yOf } = dragEvents(input);
  const listening = new AbortController();
  const { signal } = listening;

  const range = () => ({ first: Math.min(anchor, reached), last: Math.max(anchor, reached) });

  const show = () =>
    view.dispatch({
      effects: [setDragged.of(range()), ...(finger ? [setTouched.of(reached)] : [])],
    });

  const end = (lines?: LineRange) => {
    listening.abort();
    view.dispatch({ effects: [setDragged.of(null), setTouched.of(null)] });

    if (lines) finish(lines.first, lines.last);
    else cancelled();
  };

  const onMove = (event: DragEvent) => {
    const y = yOf(event);
    const next = y === undefined ? reached : lineUnder(view, y);

    if (next === reached) return;

    reached = next;
    show();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;

    event.preventDefault();
    event.stopPropagation();
    end();
  };

  window.addEventListener(move, onMove, { signal });
  window.addEventListener(up, (event) => yOf(event) !== undefined && end(range()), { signal });
  window.addEventListener('touchcancel', (event) => yOf(event) !== undefined && end(), { signal });
  window.addEventListener('keydown', onKey, { capture: true, signal });
  show();
};
