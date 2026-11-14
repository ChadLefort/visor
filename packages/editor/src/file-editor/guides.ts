import { foldedRanges, getIndentUnit } from '@codemirror/language';
import { countColumn, type EditorState, type Line, RangeSetBuilder } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';

// How far a blank line looks for code to take its guides from.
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

/** How many guides a line has. A blank line carries those of the code around it, so they join up. */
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

// Only what's on screen, so a file's size doesn't matter, and scrolling only asks again when
// CodeMirror draws more of it.
const buildGuides = ({ state, visibleRanges }: EditorView) => {
  const builder = new RangeSetBuilder<Decoration>();
  const unit = getIndentUnit(state);
  let next = 0;

  for (const { from, to } of visibleRanges) {
    for (let at = Math.max(from, next); at <= to; at = next) {
      const line = state.doc.lineAt(at);
      const guides = guidesOn(state, line);

      if (guides > 0 && line.from >= next)
        builder.add(line.from, line.from, guidesDecoration(guides, unit));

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

/** Thin lines at each level of indentation. Drawn behind a line, so they never move its text. */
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
    // Hard stops, so each is a line rather than a gradient, and as wide as the indentation it's on.
    '.cm-indent-guides': {
      backgroundImage:
        'repeating-linear-gradient(to right, var(--border-subtle) 0 1px, transparent 1px calc(var(--indent-unit) * 1ch))',
      backgroundSize: 'calc(var(--indent-guides) * var(--indent-unit) * 1ch) 100%',
      backgroundRepeat: 'no-repeat',
      backgroundOrigin: 'content-box',
    },
  }),
];
