import { Lines, skeleton } from '@visor/ui/Skeleton';
import type * as React from 'react';
import { lazy, Suspense } from 'react';

import { loadLogEditor } from './log-editor-load';
import './assets/checks.css';
import './assets/skeletons.css';

const LogEditor = lazy(() => loadLogEditor().then((module) => ({ default: module.LogEditor })));

/** The most bones a log's stand-in draws; its box still takes every line's room. */
const MOST_BONES = 5;

/**
 * The log's own box while its editor loads, at least as tall as its lines, so the cards below
 * don't rise and fall back. Wrapped lines can only make the log taller, which grows downward.
 */
const LogFallback: React.FC<{ lines: number }> = ({ lines }) => (
  <div className="checks-log log-editor" {...skeleton('Reading the log')}>
    <div className="log-bone" style={{ minBlockSize: `${lines}lh` }}>
      <Lines count={Math.min(lines, MOST_BONES)} />
    </div>
  </div>
);

// A GitHub Actions log: numbered lines, group headings, errors highlighted and timestamps aside.
export const LogView: React.FC<{ text: string; wrap?: boolean }> = ({ text, wrap }) => {
  if (!text) return <p className="checks-note">The job produced no log output.</p>;

  return (
    <Suspense fallback={<LogFallback lines={text.split('\n').length} />}>
      <LogEditor text={text} wrap={wrap} />
    </Suspense>
  );
};
