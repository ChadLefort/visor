import { LSPPlugin } from '@codemirror/lsp-client';
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';
import { subscribeTo } from '@visor/ui/state/persisted';
import type { InlayHint } from 'vscode-languageserver-protocol';

import { editorSettings } from '../settings/store';
import { hintDecorations } from './hint-decorations';
import { requestResult } from './session-client';

const hintsOn = () => editorSettings.getState().inlayHints;

export const toggleInlayHints = () => {
  editorSettings.setState({ inlayHints: !hintsOn() });

  return hintsOn();
};

const setHints = StateEffect.define<DecorationSet>();

const hints = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (marks, transaction) => {
    const set = transaction.effects.find((effect) => effect.is(setHints));

    return set?.is(setHints) ? set.value : marks.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

const DELAY_MS = 400;

const askForHints = ViewPlugin.fromClass(
  class {
    askLater = new Debouncer(() => void this.ask(), { wait: DELAY_MS });
    turn = 0;
    last = '';

    stopFollowing = subscribeTo(
      editorSettings,
      (state) => state.inlayHints,
      (on) => {
        if (on) this.schedule();
        else this.clear();
      },
    );

    constructor(readonly view: EditorView) {
      if (hintsOn()) this.schedule();
    }

    update({ docChanged, viewportChanged }: ViewUpdate) {
      if (hintsOn() && (docChanged || viewportChanged)) this.schedule();
    }

    schedule() {
      this.turn += 1;
      this.askLater.maybeExecute();
    }

    clear() {
      this.turn += 1;
      this.last = '';
      this.askLater.cancel();
      this.view.dispatch({ effects: setHints.of(Decoration.none) });
    }

    async ask() {
      const plugin = LSPPlugin.get(this.view);

      if (!plugin) return;

      const { doc } = this.view.state;
      const { from, to } = this.view.viewport;
      const { turn } = this;

      plugin.client.sync();

      const result = await requestResult<InlayHint[] | null>(
        plugin.client,
        'textDocument/inlayHint',
        {
          textDocument: { uri: plugin.uri },
          range: { start: plugin.toPosition(from), end: plugin.toPosition(to) },
        },
      );

      if (!result.ok) return;

      const found = result.value;

      if (turn !== this.turn || found === undefined || !this.view.dom.isConnected) return;

      const reply = JSON.stringify(found);

      if (reply === this.last) return;

      this.last = reply;
      this.view.dispatch({ effects: setHints.of(hintDecorations(doc, found ?? [])) });
    }

    destroy() {
      this.turn += 1;
      this.askLater.cancel();
      this.stopFollowing();
    }
  },
);

export const lspInlayHints = [
  hints,
  askForHints,
  EditorView.theme({ '.cm-inlay-hint': { color: 'var(--dim)' } }),
];
