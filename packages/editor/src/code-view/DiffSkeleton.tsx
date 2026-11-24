import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import './assets/diff.css';

// A folder and its files, by depth, like the changed-file tree.
const TREE = [0, 1, 2, 1, 2, 2];

/** The file tree beside a diff or the code: folders and files stepping in by depth. */
export const TreeSkeleton: FC = () => (
  <div className="tree-skeleton">
    {TREE.map((depth, index) => (
      <div
        // oxlint-disable-next-line react-doctor/no-array-index-as-key -- Static skeleton rows.
        key={index}
        className="tree-skeleton-row"
        style={{ ...wave(index), paddingLeft: `${12 + depth * 20}px` }}
      >
        <Bone width={14} height={14} className="bone-icon" />
        <Bone width={`${60 - depth * 10}%`} />
      </div>
    ))}
  </div>
);

// Code lines by indent and length, so the block reads as code rather than prose.
const CODE = [
  [0, 46],
  [0, 0],
  [0, 62],
  [1, 48],
  [1, 70],
  [2, 38],
  [1, 22],
  [0, 8],
  [0, 0],
  [0, 54],
];

/** Lines of code with their numbers, in the code view's face and line height. */
export const CodeLinesSkeleton: FC<{ lines?: number }> = ({ lines = CODE.length }) => (
  <div className="code-lines-skeleton">
    {range(lines).map((line) => {
      const [indent = 0, width = 0] = CODE[line % CODE.length] ?? [];

      return (
        <div key={line} className="code-line-skeleton" style={wave(line)}>
          <span className="code-line-skeleton-number">{line + 1}</span>
          <span className="code-line-skeleton-text" style={{ paddingLeft: `${indent * 2}ch` }}>
            {width > 0 && <Bone width={`${width}%`} />}
          </span>
        </div>
      );
    })}
  </div>
);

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
          <TreeSkeleton />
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
