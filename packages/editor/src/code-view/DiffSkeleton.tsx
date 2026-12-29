import { CODE_SKELETON } from '@visor/shared/code/code-skeleton';
import { Bone, skeleton, wave } from '@visor/ui/feedback/Skeleton';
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
  tree?: boolean;
  lead?: ReactNode;
};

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
        {CODE_SKELETON.diffFiles.map((lines, index) => (
          // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Bones have nothing else to tell them apart.
          <FileSkeleton key={index} index={index} lines={lines} />
        ))}
      </div>
    </div>
  </div>
);
