import { cssVars } from '@visor/shared/appearance/css-vars';
import { CODE_SKELETON } from '@visor/shared/code/code-skeleton';
import { Bone, range, wave } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import { rowsToFill } from './rows-to-fill';
import './assets/diff.css';

const { lineHeight, gutter, numberEnd, tab, lines: CODE } = CODE_SKELETON;

const SIZES = cssVars({
  '--code-line-height': `${lineHeight}px`,
  '--code-gutter': `${gutter}px`,
  '--code-number-room': `${gutter - numberEnd}px`,
});

export const CodeLinesSkeleton: FC<{ lines?: number }> = ({ lines }) => (
  <div className="code-lines-skeleton" data-fill={lines === undefined || undefined} style={SIZES}>
    {range(lines ?? rowsToFill(lineHeight)).map((line) => {
      const { indent, length } = CODE[line % CODE.length] ?? { indent: 0, length: 0 };

      return (
        <div key={line} className="code-line-skeleton" style={wave(line)}>
          <span className="code-line-skeleton-number" aria-hidden="true">
            {line + 1}
          </span>
          <span className="code-line-skeleton-text" style={{ paddingLeft: `${indent * tab}ch` }}>
            {length > 0 && <Bone width={`${length}ch`} />}
          </span>
        </div>
      );
    })}
  </div>
);
