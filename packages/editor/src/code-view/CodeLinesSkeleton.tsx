import { Bone, range, wave } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { rowsToFill } from './rows-to-fill';
import './assets/diff.css';

// CodeMirror's line, in pixels.
const CODE_LINE = 23;

// Code by indent and length in characters, 0 for a blank line: imports, a type, and functions
// with nested blocks, so the page reads as a source file.
const CODE: readonly (readonly [number, number])[] = [
  [0, 38],
  [0, 44],
  [0, 31],
  [0, 0],
  [0, 26],
  [1, 18],
  [1, 24],
  [1, 15],
  [0, 2],
  [0, 0],
  [0, 52],
  [1, 34],
  [1, 0],
  [1, 22],
  [2, 41],
  [2, 29],
  [1, 1],
  [1, 0],
  [1, 46],
  [2, 33],
  [3, 27],
  [2, 2],
  [1, 18],
  [0, 2],
  [0, 0],
  [0, 40],
  [1, 57],
  [1, 30],
  [0, 2],
  [0, 0],
];

/**
 * Lines of code with their numbers in the code view's face. `lines` of them, or, in the editor's
 * line height and gutter, as many as fill the window.
 */
export const CodeLinesSkeleton: FC<{ lines?: number }> = ({ lines }) => (
  <div className="code-lines-skeleton" data-fill={lines === undefined || undefined}>
    {range(lines ?? rowsToFill(CODE_LINE)).map((line) => {
      const [indent, length] = CODE[line % CODE.length] ?? [0, 0];

      return (
        <div key={line} className="code-line-skeleton" style={wave(line)}>
          <span className="code-line-skeleton-number" aria-hidden="true">
            {line + 1}
          </span>
          <span className="code-line-skeleton-text" style={{ paddingLeft: `${indent * 2}ch` }}>
            {length > 0 && <Bone width={`${length}ch`} />}
          </span>
        </div>
      );
    })}
  </div>
);
