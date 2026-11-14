import type { EditorState } from '@codemirror/state';
import type { EditorView, Panel } from '@codemirror/view';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import '../../finder/assets/finder.css';
import '../../finder/assets/replace.css';
import './assets/bars.css';

/** One open file's editor state, for a bar to follow as it changes. */
export type EditorStateSource = {
  subscribe: (listener: () => void) => () => void;
  current: () => EditorState;
};

/**
 * A bar over the code, as React, drawn with the code finder's field rows. It follows the editor
 * it's in through `source`, which a bar reads with `useSyncExternalStore` so its fields keep step
 * with typing.
 */
export const reactBar =
  (render: (view: EditorView, source: EditorStateSource) => ReactNode) =>
  (view: EditorView): Panel => {
    const dom = document.createElement('div');
    const root = createRoot(dom);
    const listeners = new Set<() => void>();
    let state = view.state;

    dom.className = 'file-bar';
    dom.dataset.fileBar = '';

    const source: EditorStateSource = {
      subscribe: (listener) => {
        listeners.add(listener);

        return () => listeners.delete(listener);
      },
      current: () => state,
    };

    root.render(render(view, source));

    return {
      dom,
      top: true,
      update: (update) => {
        state = update.state;

        for (const listener of listeners) listener();
      },
      // Unmounting while CodeMirror is still updating would be React's work inside its own.
      destroy: () => queueMicrotask(() => root.unmount()),
    };
  };

/** Focuses a bar's first field as it opens, ready to type over. Stable, so it runs only then. */
export const focusOnOpen = (input: HTMLInputElement | null) => {
  input?.focus();
  input?.select();
};
