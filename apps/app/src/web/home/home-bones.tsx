import { Bone, lineWidth, range, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import { inlineReading, rowsThatFit, useHomeCardSize } from './home-card-size';

// Bones the cards that load on their own share with Home's skeleton. Nothing here draws an icon, so
// those cards' chunks don't change which pages Lucide's icons load with.

// A card that's loaded holds a few bones while one source catches up.
const ALONE_ROWS = 3;

type CardBonesProps = {
  card: number;
  lead: ReactNode;
  /** As many as the card lists once loaded. */
  rows: number;
  /** On its own in a card that's loaded, so it waits a beat before showing, as a skeleton does. */
  alone?: boolean;
};

// Home's skeleton fills each card with as many rows as it lists, so it reads the same loading or
// loaded.
export const CardBones: FC<CardBonesProps> = ({ card, lead, rows, alone }) => (
  <ul className="home-rows" aria-hidden="true" data-skeleton={alone ? '' : undefined}>
    {range(Math.max(0, alone ? Math.min(ALONE_ROWS, rows) : rows)).map((row) => (
      <li key={row} className="home-row-bone" style={wave(card + row)}>
        {lead}
        <span className="home-row-text">
          <Bone width={lineWidth(card * 5 + row)} />
        </span>
      </li>
    ))}
  </ul>
);

export const Round: FC<{ size?: number }> = ({ size = 16 }) => (
  <Bone width={size} height={size} className="bone-round" />
);

/** A reading's place while it loads: the number and a line, on one line where the reading is. */
export const ReadingBones: FC = () => {
  const inline = inlineReading(useHomeCardSize());

  return (
    <div className="home-reading" data-inline={inline || undefined} aria-hidden="true">
      <Bone width="3em" height={inline ? undefined : 28} />
      <Bone width="8em" />
    </div>
  );
};

/** A server's or the containers' lines before Beszel answers. */
export const ServerBones: FC = () => (
  <CardBones card={4} rows={rowsThatFit(useHomeCardSize(), 'line')} lead={<Round size={10} />} />
);
