import { preloadable } from '@visor/ui/preloadable';

// oxlint-disable-next-line visor/comments -- CodeMirror's bundle size
// The editor brings CodeMirror and its Markdown preview, with the renderer, so it loads when a box
// first shows rather than with the page around it.
export const MarkdownEditorCode = preloadable(() =>
  import('./MarkdownEditor').then((module) => module.MarkdownEditor),
);
