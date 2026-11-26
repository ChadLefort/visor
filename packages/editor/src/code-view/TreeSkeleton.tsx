import { Bone, range, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { rowsToFill } from './rows-to-fill';
import './assets/diff.css';

// Pierre's tree row, in pixels.
const TREE_ROW = 30;

const TREE: readonly (readonly [number, boolean, number])[] = [
  [0, true, 7],
  [0, true, 3],
  [1, true, 7],
  [1, true, 5],
  [2, false, 11],
  [2, false, 8],
  [1, false, 9],
  [1, false, 14],
  [1, false, 10],
  [1, false, 7],
  [1, true, 6],
  [2, true, 4],
  [3, false, 12],
  [3, false, 9],
  [2, false, 13],
  [1, false, 8],
  [0, true, 6],
  [1, false, 9],
  [1, false, 12],
  [0, false, 9],
  [0, false, 14],
  [0, false, 12],
  [0, false, 10],
  [0, false, 9],
];

export const TreeSkeleton: FC<{ rows?: number }> = ({ rows = rowsToFill(TREE_ROW) }) => (
  <div className="tree-skeleton">
    {range(rows).map((row) => {
      const [depth, folder, name] = TREE[row % TREE.length] ?? [0, false, 8];

      return (
        <div
          key={row}
          className="tree-skeleton-row"
          style={{ ...wave(row), paddingLeft: `${8 + depth * 22}px` }}
        >
          {folder && (
            <span className="tree-skeleton-chevron">
              <Bone width={8} height={8} />
            </span>
          )}
          <Bone width={16} height={16} className="bone-icon" />
          <Bone width={`${name}ch`} />
        </div>
      );
    })}
  </div>
);
