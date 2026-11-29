import { foldedRanges, getIndentUnit } from '@codemirror/language';
import { countColumn, RangeSetBuilder } from '@codemirror/state';
import type { EditorState, Line } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';

const BLANK_REACH = 50;

const columnsOf = (text: string, tabSize: number) => {
  const start = text.search(/\S/);

  return start < 0 ? undefined : countColumn(text.slice(0, start), tabSize);
};

const nearestColumns = ({ doc, tabSize }: EditorState, line: number, step: 1 | -1) => {
  for (let at = line + step, left = BLANK_REACH; left > 0; at += step, left -= 1) {
    if (at < 1 || at > doc.lines) return 0;

    const columns = columnsOf(doc.line(at).text, tabSize);

    if (columns !== undefined) return columns;
  }

  return 0;
};

export const guidesOn = (state: EditorState, line: Line) => {
  const columns =
    columnsOf(line.text, state.tabSize) ??
    Math.min(nearestColumns(state, line.number, -1), nearestColumns(state, line.number, 1));

  return Math.floor(columns / getIndentUnit(state));
};

const decorations = new Map<string, Decoration>();

const guidesDecoration = (guides: number, unit: number) => {
  const style = `--indent-guides: ${guides}; --indent-unit: ${unit}`;
  const found = decorations.get(style);

  if (found) return found;

  const decoration = Decoration.line({ class: 'cm-indent-guides', attributes: { style } });

  decorations.set(style, decoration);

  return decoration;
};

const buildGuides = ({ state, visibleRanges }: EditorView) => {
  const builder = new RangeSetBuilder<Decoration>();
  const unit = getIndentUnit(state);
  let next = 0;

  for (const { from, to } of visibleRanges) {
    for (let at = Math.max(from, next); at <= to; at = next) {
      const line = state.doc.lineAt(at);
      const guides = guidesOn(state, line);

      if (guides > 0 && line.from >= next) {
        builder.add(line.from, line.from, guidesDecoration(guides, unit));
      }

      next = line.to + 1;
    }
  }

  return builder.finish();
};

const guidesChanged = ({
  docChanged,
  viewportChanged,
  startState,
  state,
  transactions,
}: ViewUpdate) =>
  docChanged ||
  viewportChanged ||
  foldedRanges(startState) !== foldedRanges(state) ||
  transactions.some((transaction) => transaction.reconfigured);

export const indentGuideLines = [
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = buildGuides(view);
      }

      update(update: ViewUpdate) {
        if (guidesChanged(update)) this.decorations = buildGuides(update.view);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  ),
  EditorView.theme({
    '.cm-indent-guides': {
      backgroundImage:
        'repeating-linear-gradient(to right, var(--border-subtle) 0 1px, transparent 1px calc(var(--indent-unit) * 1ch))',
      backgroundSize: 'calc(var(--indent-guides) * var(--indent-unit) * 1ch) 100%',
      backgroundRepeat: 'no-repeat',
      backgroundOrigin: 'content-box',
    },
  }),
];
