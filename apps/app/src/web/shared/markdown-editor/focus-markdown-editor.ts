import type { EditorView } from '@codemirror/view';

const FOCUS_WAIT_MS = 2_000;

const focusable = (view: EditorView) =>
  view.dom.isConnected && !view.dom.closest('[inert], [hidden]');

/**
 * Focuses a CodeMirror view as soon as it can take focus: once it's in the page, as a widget's
 * slot attaches it after React mounts it, and out of an inert or hidden Preview, once React has
 * drawn the switch back to Write. `atEnd` puts the caret after the text. Returns a cancel.
 */
export const focusWhenMounted = (view: EditorView, { atEnd = false } = {}) => {
  const focus = () => {
    view.focus();

    if (atEnd)
      view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true });
  };

  if (focusable(view)) {
    focus();

    return () => {};
  }

  const stop = () => {
    clearTimeout(giveUp);
    observer.disconnect();
  };

  const observer = new MutationObserver(() => {
    if (!focusable(view)) return;

    stop();
    focus();
  });

  // A view that never shows, like one unmounted first, mustn't take focus much later.
  const giveUp = setTimeout(stop, FOCUS_WAIT_MS);

  observer.observe(view.dom.ownerDocument, {
    subtree: true,
    childList: true,
    attributeFilter: ['inert', 'hidden'],
  });

  return stop;
};

/** Focuses the loaded editor inside `root` with the caret at the end of its text. */
export const focusMarkdownEditor = (root: HTMLElement | null) => {
  const content = root?.querySelector<HTMLElement>('.cm-content');

  if (!content) return;

  // Preview leaves the text inert, so go back to Write, the first tab, before focusing it.
  const write = root?.querySelector<HTMLElement>('.markdown-editor-tabs > :first-child');

  if (write && !write.hasAttribute('data-selected')) write.click();

  // Already loaded with the editor, so this keeps CodeMirror out of the page's own bundle.
  void import('@codemirror/view').then(({ EditorView }) => {
    const view = EditorView.findFromDOM(content);

    if (view) focusWhenMounted(view, { atEnd: true });
  });
};
