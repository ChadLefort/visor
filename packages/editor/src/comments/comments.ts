import { StateEffect, StateField, type Text } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';

const remeasureComments = StateEffect.define<null>();

const resizeObservers = new WeakMap<HTMLElement, ResizeObserver>();

// React fills a comment after CodeMirror measures it, and it changes size as it's typed in. Line
// numbers below it come from what was measured, and only a change to the widgets measures again.
const watchSize = (host: HTMLElement, view: EditorView) => {
  if (resizeObservers.has(host)) return;

  const observer = new ResizeObserver(() => view.dispatch({ effects: remeasureComments.of(null) }));

  observer.observe(host);
  resizeObservers.set(host, observer);
};

// React draws into this element through a portal, so scrolling away keeps what's typed in it.
class CommentSlot extends WidgetType {
  constructor(
    readonly id: string,
    readonly host: HTMLElement,
    readonly measure = 0,
  ) {
    super();
  }

  override eq(other: CommentSlot) {
    return other.id === this.id && other.measure === this.measure;
  }

  override toDOM(view: EditorView) {
    watchSize(this.host, view);

    return this.host;
  }

  // Keeping the element is what keeps focus in a box that's being typed in.
  override updateDOM(dom: HTMLElement) {
    return dom === this.host;
  }

  override destroy(dom: HTMLElement) {
    resizeObservers.get(dom)?.disconnect();
    resizeObservers.delete(dom);
  }

  override get estimatedHeight() {
    return 120;
  }
}

export type CommentPlace = { id: string; host: HTMLElement; line: number };

export const setCommentPlaces = StateEffect.define<CommentPlace[]>();

// Line zero is the whole file, whose comments sit above its first line.
const placeDecoration = (doc: Text, { id, host, line }: CommentPlace) => {
  const widget = new CommentSlot(id, host);

  if (line < 1) return Decoration.widget({ widget, block: true, side: -1 }).range(0);

  return Decoration.widget({ widget, block: true, side: 1 }).range(
    doc.line(Math.min(line, doc.lines)).to,
  );
};

const withNewMeasure = (places: DecorationSet) => {
  const ranges = [];

  for (let at = places.iter(); at.value; at.next()) {
    const { widget, side } = at.value.spec as { widget: CommentSlot; side: number };
    const next = new CommentSlot(widget.id, widget.host, widget.measure + 1);

    ranges.push(Decoration.widget({ widget: next, block: true, side }).range(at.from));
  }

  return Decoration.set(ranges, true);
};

/** Holds comments under the last line each is about, following that line as the file changes. */
export const commentPlaces = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (places, transaction) => {
    const effect = transaction.effects.find((item) => item.is(setCommentPlaces));

    if (transaction.effects.some((item) => item.is(remeasureComments)))
      return withNewMeasure(places);

    if (!effect?.is(setCommentPlaces)) return places.map(transaction.changes);

    return Decoration.set(
      effect.value.map((place) => placeDecoration(transaction.newDoc, place)),
      true,
    );
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The lines a selection covers, not counting a line it only ends at the start of. */
export const selectedLines = ({ state }: EditorView) => {
  const { from, to } = state.selection.main;
  const end = to > from && state.doc.lineAt(to).from === to ? to - 1 : to;

  return { first: state.doc.lineAt(from).number, last: state.doc.lineAt(end).number };
};

export const lineText = (doc: Text, first: number, last: number) =>
  doc.sliceString(
    doc.line(Math.min(first, doc.lines)).from,
    doc.line(Math.min(last, doc.lines)).to,
  );
