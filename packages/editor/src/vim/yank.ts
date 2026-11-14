import { StateEffect } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';

type Span = { from: number; to: number };

// As long as LazyVim's.
const HIGHLIGHT_MS = 150;

const highlighted = Decoration.mark({ class: 'cm-yank-highlight' });
const showHighlight = StateEffect.define<readonly Span[]>();

// In the view rather than the state, which is kept with a tab and would bring this back with it.
const highlights = ViewPlugin.define(
  (view) => {
    const hide = new Debouncer(() => view.dispatch({ effects: showHighlight.of([]) }), {
      wait: HIGHLIGHT_MS,
    });

    const show = (spans: readonly Span[]) => {
      if (spans.length) hide.maybeExecute();
      else hide.cancel();

      return Decoration.set(
        spans.map(({ from, to }) => highlighted.range(from, to)),
        true,
      );
    };

    const plugin = {
      decorations: Decoration.none,
      update: (update: ViewUpdate) => {
        plugin.decorations = plugin.decorations.map(update.changes);

        for (const transaction of update.transactions)
          for (const effect of transaction.effects)
            if (effect.is(showHighlight)) plugin.decorations = show(effect.value);
      },
      destroy: hide.cancel,
    };

    return plugin;
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Lights up the selection, which is what Vim's yanking at that moment. */
export const highlightYank = (view: EditorView) => {
  const spans = view.state.selection.ranges.filter((range) => !range.empty);

  if (spans.length) view.dispatch({ effects: showHighlight.of(spans) });
};

export const yankHighlight = [
  highlights,
  EditorView.baseTheme({
    '.cm-yank-highlight': {
      backgroundColor: 'color-mix(in srgb, var(--yellow) 28%, transparent)',
    },
  }),
];
