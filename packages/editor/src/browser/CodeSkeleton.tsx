import { skeleton } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { CodeLinesSkeleton, TreeSkeleton } from '../code-view/DiffSkeleton';
import { CodeSidebar } from './CodeSidebar';

import './assets/code.css';

export const CodeFileSkeleton: FC<{ label: string }> = ({ label }) => (
  <div className="code-file-skeleton" {...skeleton(label)}>
    <CodeLinesSkeleton lines={20} />
  </div>
);

/** A folder on its way: the tree beside the open file, as the code browser lays them out. */
export const CodeContentSkeleton: FC<{ label: string }> = ({ label }) => (
  <div className="diff-content code-content code-content-skeleton">
    <CodeSidebar>
      <TreeSkeleton />
    </CodeSidebar>
    <span />
    <div className="code-file-pane" {...skeleton(label)} data-code-file-pane>
      <div className="code-file-skeleton">
        <CodeLinesSkeleton lines={20} />
      </div>
    </div>
  </div>
);
