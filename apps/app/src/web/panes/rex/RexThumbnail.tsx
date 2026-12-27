import type { RexWindow } from '@visor/shared/rex/rex';
import { rexFrames, rexStacked } from '@visor/shared/rex/rex-layout';
import './assets/rex-row.css';

const SIZE = { width: 30, height: 20 };
const ROOM = { x: 1, y: 1, width: SIZE.width - 2, height: SIZE.height - 2 };
const GAP = 1.5;

export const RexThumbnail = ({ window }: { window: RexWindow }) => {
  const frames = rexFrames(window, ROOM, GAP);

  return (
    <svg className="rex-thumbnail" {...SIZE} aria-hidden="true">
      {rexStacked(window).map(({ id }) => {
        const frame = frames[id];

        return frame && <rect key={id} {...frame} rx={2} />;
      })}
    </svg>
  );
};
