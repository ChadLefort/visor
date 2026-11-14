import type * as React from 'react';
import { lazy, Suspense } from 'react';

import './assets/checks.css';

const LogEditor = lazy(() =>
  import('./LogEditor').then((module) => ({ default: module.LogEditor })),
);

// A GitHub Actions log: numbered lines, group headings, errors highlighted and timestamps aside.
export const LogView: React.FC<{ text: string; wrap?: boolean }> = ({ text, wrap }) => {
  if (!text) return <p className="checks-note">The job produced no log output.</p>;

  return (
    <Suspense fallback={<p className="checks-note">Reading the log…</p>}>
      <LogEditor text={text} wrap={wrap} />
    </Suspense>
  );
};
