// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- Only LogEditor uses this, the lazy chunk LogView loads.
import { StateField, Text } from '@codemirror/state';
import type { Range } from '@codemirror/state';
// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- Only LogEditor uses this, the lazy chunk LogView loads.
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { logLineParts } from '@visor/shared/ci/log';

// Lines break only at \n, so the editor's lines match the step's line count.
export const logDocument = (text: string) => Text.of(text.split('\n'));

class LogTime extends WidgetType {
  constructor(readonly timestamp: string) {
    super();
  }

  eq(other: LogTime) {
    return this.timestamp === other.timestamp;
  }

  toDOM() {
    const time = document.createElement('time');

    time.className = 'checks-log-time';
    time.dateTime = this.timestamp;
    time.textContent = this.timestamp.slice(11, 19);
    time.title = this.timestamp;

    return time;
  }
}

const decorateLines = (doc: Text) => {
  const decorations: Range<Decoration>[] = [];

  for (let number = 1; number <= doc.lines; number++) {
    const line = doc.line(number);
    const { timestamp, prefix, marker, markerLength } = logLineParts(line.text);

    if (marker === 'endgroup') {
      decorations.push(Decoration.replace({ block: true }).range(line.from, line.to));
      continue;
    }

    if (marker) {
      decorations.push(
        Decoration.line({ attributes: { 'data-log-kind': marker } }).range(line.from),
      );
    }

    const hidden = prefix + markerLength;

    if (hidden) decorations.push(Decoration.replace({}).range(line.from, line.from + hidden));

    if (timestamp) {
      decorations.push(
        Decoration.widget({ widget: new LogTime(timestamp), side: -1 }).range(line.from + hidden),
      );
    }
  }

  return decorations;
};

// The editor only ever swaps its whole document, so each change decorates it afresh.
export const logDecorations = StateField.define<DecorationSet>({
  create: (state) => Decoration.set(decorateLines(state.doc), true),
  update: (decorations, transaction) =>
    transaction.docChanged ? Decoration.set(decorateLines(transaction.newDoc), true) : decorations,
  provide: (field) => EditorView.decorations.from(field),
});
