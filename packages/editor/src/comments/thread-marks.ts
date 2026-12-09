import { RangeSet, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state';
import { GutterMarker } from '@codemirror/view';
import type { EditorView } from '@codemirror/view';

export type ThreadMark = { id: string; line: number; resolved: boolean };

const setThreadMarks = StateEffect.define<ThreadMark[]>();

export const markThreads = (marks: ThreadMark[]) => setThreadMarks.of(marks);

class ThreadMarker extends GutterMarker {
  constructor(
    readonly ids: readonly string[],
    readonly resolved: boolean,
  ) {
    super();
  }

  override eq(other: ThreadMarker) {
    return other.resolved === this.resolved && other.ids.join() === this.ids.join();
  }

  override toDOM() {
    const dot = document.createElement('span');

    dot.className = this.resolved
      ? 'cm-thread-marker cm-thread-marker-resolved'
      : 'cm-thread-marker';

    return dot;
  }
}

const markersFor = (marks: ThreadMark[], lines: number, lineStart: (line: number) => number) => {
  const byLine = new Map<number, ThreadMark[]>();

  for (const mark of marks) {
    const line = Math.min(Math.max(mark.line, 1), lines);

    byLine.set(line, [...(byLine.get(line) ?? []), mark]);
  }

  const builder = new RangeSetBuilder<ThreadMarker>();

  for (const [line, here] of [...byLine].toSorted(([a], [b]) => a - b)) {
    const at = lineStart(line);

    builder.add(
      at,
      at,
      new ThreadMarker(
        here.map(({ id }) => id),
        here.every(({ resolved }) => resolved),
      ),
    );
  }

  return builder.finish();
};

export const threadMarks = StateField.define<RangeSet<ThreadMarker>>({
  create: () => RangeSet.empty,
  update: (marks, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setThreadMarks));

    if (!set?.is(setThreadMarks)) return marks.map(transaction.changes);

    const doc = transaction.newDoc;

    return markersFor(set.value, doc.lines, (line) => doc.line(line).from);
  },
});

export const threadsAt = (view: Pick<EditorView, 'state'>, from: number) => {
  let ids: readonly string[] = [];

  view.state.field(threadMarks).between(from, from, (_from, _to, marker) => {
    ids = marker.ids;
  });

  return ids;
};
