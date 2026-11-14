import { LSPPlugin } from '@codemirror/lsp-client';
import { StateEffect, StateField, type Text } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { Debouncer } from '@tanstack/pacer/debouncer';
import { subscribeTo } from '@visor/ui/state/persisted';

import { editorSettings } from '../settings/store';
import { offsetOf } from './position';
import { requestResult } from './session-client';

const hintsOn = () => editorSettings.getState().inlayHints;

export const toggleInlayHints = () => {
  editorSettings.setState({ inlayHints: !hintsOn() });

  return hintsOn();
};

/** One hint as the server reports it. A `kind` of 2 is a parameter's name, before its argument. */
export type InlayHint = {
  position: { line: number; character: number };
  label: string | { value: string }[];
  kind?: number;
  paddingLeft?: boolean;
  paddingRight?: boolean;
};

// A type can run to thousands of characters, and this is only ever a reminder of it.
const MAX_LABEL = 60;

export const hintLabel = ({ label }: Pick<InlayHint, 'label'>) => {
  const text = typeof label === 'string' ? label : label.map(({ value }) => value).join('');

  return text.length > MAX_LABEL ? `${text.slice(0, MAX_LABEL - 1)}…` : text;
};

class HintWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }

  override eq(other: HintWidget) {
    return other.text === this.text;
  }

  override toDOM() {
    const dom = document.createElement('span');

    dom.className = 'cm-inlay-hint';
    dom.textContent = this.text;

    return dom;
  }
}

/** Hints as the editor draws them. The server doesn't always list them in order. */
export const hintDecorations = (doc: Text, hints: readonly InlayHint[]) =>
  Decoration.set(
    hints.map((hint) => {
      const text = `${hint.paddingLeft ? ' ' : ''}${hintLabel(hint)}${hint.paddingRight ? ' ' : ''}`;

      return Decoration.widget({
        widget: new HintWidget(text),
        side: hint.kind === 2 ? -1 : 1,
      }).range(offsetOf(doc, hint.position));
    }),
    true,
  );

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

      const result = await requestResult<unknown, InlayHint[] | null>(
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
