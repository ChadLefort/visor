import { foldedRanges, getIndentUnit } from '@codemirror/language';
import { RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';

import { guidesOn } from './guide-depth';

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
