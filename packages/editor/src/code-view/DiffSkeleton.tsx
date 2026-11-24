import { Bone, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import { CodeLinesSkeleton } from './CodeLinesSkeleton';
import { TreeSkeleton } from './TreeSkeleton';
import './assets/diff.css';

const FileSkeleton: FC<{ index: number; lines: number }> = ({ index, lines }) => (
  <section className="diff-file-skeleton" style={wave(index * 4)}>
    <header className="diff-file-skeleton-header">
      <Bone width={14} height={14} className="bone-icon" />
      <Bone width={index ? 200 : 150} />
      <Bone width={44} className="diff-file-skeleton-stat" />
      <Bone width={84} height={30} className="bone-box" />
    </header>
    <CodeLinesSkeleton lines={lines} />
  </section>
);

type DiffSkeletonProps = {
  label: string;
  /** The changed-file tree beside the files, unless the page lists them somewhere else. */
  tree?: boolean;
  /** What the loaded diff shows above its files, like a commit's header. */
  lead?: ReactNode;
};

/** A diff on its way: the changed-file tree beside each file's header and lines. */
export const DiffSkeleton: FC<DiffSkeletonProps> = ({ label, tree = true, lead }) => (
  <div className="diff-content diff-skeleton" data-tree={tree || undefined} {...skeleton(label)}>
    {tree && (
      <>
        <div className="diff-file-tree-pane">
          <TreeSkeleton rows={6} />
        </div>
        <span />
      </>
    )}
    <div className="diff-skeleton-main">
      {lead}
      <div className="diff-skeleton-files">
        <FileSkeleton index={0} lines={10} />
        <FileSkeleton index={1} lines={6} />
      </div>
    </div>
  </div>
);
