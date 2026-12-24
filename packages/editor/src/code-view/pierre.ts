import { DEFAULT_CODE_VIEW_FILE_METRICS } from '@pierre/diffs';
import type { WorkerInitializationRenderOptions, WorkerPoolOptions } from '@pierre/diffs/worker';
import DiffWorker from '@pierre/diffs/worker/worker.js?worker';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';

import './diff-themes';

const diffPoolSize = () => {
  const cores = typeof navigator === 'undefined' ? 4 : navigator.hardwareConcurrency || 4;

  return Math.min(4, Math.max(2, Math.floor(cores / 2)));
};

export const WORKER_OPTIONS = {
  workerFactory: () => new DiffWorker(),
  poolSize: diffPoolSize(),
  mainThreadMaxCharacters: 50_000,
} satisfies WorkerPoolOptions;

export const highlightOptions = (theme: SyntaxTheme): WorkerInitializationRenderOptions => ({
  theme,
  preferredHighlighter: 'highlights',
  lineDiffType: 'word-alt',
});

// CodeView's own metrics move the drawn window a line at a time. The standalone file metrics move
// it 50 lines at once, which a phone draws in one hitch as it scrolls into them. Lines are 23px, as
// `--diffs-line-height` in diff.css, and a file's header is a line and three 8px gaps.
const LINE_HEIGHT = 23;

export const METRICS = {
  ...DEFAULT_CODE_VIEW_FILE_METRICS,
  lineHeight: LINE_HEIGHT,
  diffHeaderHeight: LINE_HEIGHT + 3 * 8,
};

export const markCodePreview = (node: HTMLDivElement | null) =>
  node?.setAttribute('data-code-preview', '');
