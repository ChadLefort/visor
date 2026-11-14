import { DEFAULT_CODE_VIEW_FILE_METRICS } from '@pierre/diffs';
import type { WorkerInitializationRenderOptions, WorkerPoolOptions } from '@pierre/diffs/worker';
import DiffWorker from '@pierre/diffs/worker/worker.js?worker';

// Diffs and code previews use one-worker pools with the same line height and initial Dark Plus theme.
// WorkerSyntaxTheme keeps each pool on the current theme.
export const WORKER_OPTIONS = {
  workerFactory: () => new DiffWorker(),
  poolSize: 1,
} satisfies WorkerPoolOptions;

export const HIGHLIGHT_OPTIONS = {
  theme: 'dark-plus',
  preferredHighlighter: 'shiki-js',
  lineDiffType: 'word-alt',
} satisfies WorkerInitializationRenderOptions;

// CodeView's own metrics move the drawn window a line at a time. The standalone file metrics move
// it 50 lines at once, which a phone draws in one hitch as it scrolls into them. Lines are 23px, as
// `--diffs-line-height` in diff.css, and a file's header is a line and three 8px gaps.
const LINE_HEIGHT = 23;

export const METRICS = {
  ...DEFAULT_CODE_VIEW_FILE_METRICS,
  lineHeight: LINE_HEIGHT,
  diffHeaderHeight: LINE_HEIGHT + 3 * 8,
};

/** Marks Pierre's scrolling container, which does not forward DOM props. */
export const markCodePreview = (node: HTMLDivElement | null) =>
  node?.setAttribute('data-code-preview', '');
