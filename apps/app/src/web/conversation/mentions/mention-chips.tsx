// oxlint-disable-next-line react-doctor/prefer-dynamic-import -- The composer is on screen at once, so CodeMirror loads eagerly.
import { Decoration, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet, EditorView, ViewUpdate } from '@codemirror/view';
import { findMentions } from '@visor/shared/composer/mentions';
import type { Mention, MentionSources } from '@visor/shared/composer/mentions';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

import { InlineMention } from './InlineMention';

const roots = new WeakMap<HTMLElement, Root>();

class MentionChip extends WidgetType {
  constructor(
    readonly mention: Mention,
    readonly text: string,
  ) {
    super();
  }

  eq(other: MentionChip) {
    return (
      other.text === this.text && JSON.stringify(other.mention) === JSON.stringify(this.mention)
    );
  }

  toDOM() {
    const host = document.createElement('span');
    const root = createRoot(host);

    host.className = 'cm-mention';
    root.render(<InlineMention mention={this.mention} />);
    roots.set(host, root);

    return host;
  }

  // Clicking a chip puts the caret there, which shows the mention as typed.
  ignoreEvent() {
    return false;
  }

  destroy(dom: HTMLElement) {
    const root = roots.get(dom);

    // Unmounting while CodeMirror is still updating would be React's work inside its own.
    queueMicrotask(() => root?.unmount());
  }
}

// Like Markdown's markers, a mention shows as typed while the caret is on it, so it can be edited.
const chips = (view: EditorView, sources: MentionSources) => {
  const { state } = view;

  const touched = (from: number, to: number) =>
    view.hasFocus && state.selection.ranges.some((range) => range.from <= to && range.to >= from);

  return Decoration.set(
    findMentions(state.doc.toString(), sources)
      .filter(({ from, to }) => !touched(from, to))
      .map(({ from, to, mention }) =>
        Decoration.replace({ widget: new MentionChip(mention, state.sliceDoc(from, to)) }).range(
          from,
          to,
        ),
      ),
  );
};

export const mentionChips = (sources: MentionSources) =>
  ViewPlugin.define(
    (view) => ({
      decorations: chips(view, sources),
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.focusChanged) {
          this.decorations = chips(update.view, sources);
        }
      },
    }),
    { decorations: (plugin): DecorationSet => plugin.decorations },
  );
