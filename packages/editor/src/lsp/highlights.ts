import { LSPPlugin } from '@codemirror/lsp-client';
import { StateEffect, StateField, type Text } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';

import { offsetOf } from './position';
import { requestResult } from './session-client';

type Place = { line: number; character: number };

/** One use of a symbol as the server reports it. A `kind` of 3 is a write. */
export type Highlight = { range: { start: Place; end: Place }; kind?: number };

const READ = Decoration.mark({ class: 'cm-lsp-use' });
const WRITE = Decoration.mark({ class: 'cm-lsp-use-write' });

/** Marks for a symbol's uses. One alone is only the cursor's, with nothing else to show. */
export const highlightMarks = (doc: Text, highlights: readonly Highlight[]) => {
  const marks = highlights.flatMap(({ range, kind }) => {
    const from = offsetOf(doc, range.start);
    const to = offsetOf(doc, range.end);

    return from < to ? [(kind === 3 ? WRITE : READ).range(from, to)] : [];
  });

  return marks.length > 1 ? Decoration.set(marks, true) : Decoration.none;
};

const setUses = StateEffect.define<DecorationSet>();

const touches = (marks: DecorationSet, pos: number) => {
  let found = false;

  marks.between(pos, pos, () => {
    found = true;

    return false;
  });

  return found;
};

const uses = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (marks, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setUses));

    if (set?.is(setUses)) return set.value;

    if (transaction.docChanged) return Decoration.none;

    if (!transaction.selection) return marks;

    const { empty, head } = transaction.newSelection.main;

    return empty && touches(marks, head) ? marks : Decoration.none;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const DELAY_MS = 200;

const askForUses = ViewPlugin.fromClass(
  class {
    askLater = new Debouncer(() => void this.ask(), { wait: DELAY_MS });
    turn = 0;

    constructor(readonly view: EditorView) {}

    update({ docChanged, selectionSet }: ViewUpdate) {
      if (!docChanged && !selectionSet) return;

      this.turn += 1;

      if (docChanged) this.askLater.cancel();
      else this.askLater.maybeExecute();
    }

    async ask() {
      const { state } = this.view;
      const { empty, head } = state.selection.main;
      const plugin = LSPPlugin.get(this.view);

      if (!plugin || !empty || state.field(uses).size || !state.wordAt(head)) return;

      const { turn } = this;

      plugin.client.sync();

      const result = await requestResult<unknown, Highlight[] | null>(
        plugin.client,
        'textDocument/documentHighlight',
        {
          textDocument: { uri: plugin.uri },
          position: plugin.toPosition(head),
        },
      );

      if (!result.ok) return;

      const found = result.value;

      if (turn !== this.turn || !found?.length || !this.view.dom.isConnected) return;

      const marks = highlightMarks(state.doc, found);

      if (marks.size) this.view.dispatch({ effects: setUses.of(marks) });
    }

    destroy() {
      this.turn += 1;
      this.askLater.cancel();
    }
  },
);

export const lspHighlights = [
  uses,
  askForUses,
  EditorView.theme({
    '.cm-lsp-use': { backgroundColor: 'color-mix(in srgb, var(--text) 12%, transparent)' },
    '.cm-lsp-use-write': { backgroundColor: 'color-mix(in srgb, var(--blue) 26%, transparent)' },
  }),
];
