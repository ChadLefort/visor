import { CODE_SKELETON } from '@visor/shared/code/code-skeleton';
import { Bone, range, wave } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import { rowsToFill } from './rows-to-fill';
import './assets/diff.css';

const TREE_ROW = 30;
const TREE = CODE_SKELETON.tree;

const NO_ROW = { depth: 0, directory: false, length: 8 };

export const TreeSkeleton: FC<{ rows?: number }> = ({ rows = rowsToFill(TREE_ROW) }) => (
  <div className="tree-skeleton">
    {range(rows).map((row) => {
      const { depth, directory, length } = TREE[row % TREE.length] ?? NO_ROW;

      return (
        <div
          key={row}
          className="tree-skeleton-row"
          style={{ ...wave(row), paddingLeft: `${8 + depth * 22}px` }}
        >
          {directory && (
            <span className="tree-skeleton-chevron">
              <Bone width={8} height={8} />
            </span>
          )}
          <Bone width={16} height={16} className="bone-icon" />
          <Bone width={`${length}ch`} />
        </div>
      );
    })}
  </div>
);
