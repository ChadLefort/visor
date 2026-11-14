import type { FrameCard } from '@visor/shared/frame';
import { centerOffset, entityDomain } from '@visor/shared/frame-layout';
import type { FC } from 'react';

import { useNow } from '@/web/shared/useNow';

import { cardPlace, clockFace } from './layout-editor';

type ThumbProps = {
  cards: readonly FrameCard[];
  header: boolean;
  kind: 'photos' | 'night' | 'tab';
  /** A tab that centers its cards, drawn centered as the frame draws it. */
  center?: boolean;
  photo?: string;
};

const HEADER = { x: 0, y: 0, w: 16, h: 1 };

const NightClock: FC = () => <span className="sb-night-clock">{clockFace(useNow())}</span>;

// Thermostats, lights and cameras stand out a little, as they do on the frame.
const tint = (card: FrameCard) => {
  if (card.kind === 'camera') return 'camera';

  const domain = entityDomain(card.entity ?? '');

  return domain === 'climate' || domain === 'light' ? domain : undefined;
};

/**
 * A screen in miniature, as the storyboard draws it: the header row and a box for each card, the
 * idle cards over a photo from the album, or night's dim clock.
 */
export const ScreenThumb: FC<ThumbProps> = ({ cards, header, kind, center, photo }) => {
  const offset = kind === 'tab' && center ? centerOffset(cards, 1) : { x: 0, y: 0 };

  return (
    <span
      className="sb-thumb"
      data-kind={kind}
      style={photo ? { backgroundImage: `url("${photo}")` } : undefined}
      aria-hidden="true"
    >
      {kind === 'night' && <NightClock />}
      <span className="sb-cells">
        {header && <span className="sb-box sb-header" style={cardPlace(HEADER)} />}
        {cards.map((card) => (
          <span
            key={card.id}
            className="sb-box"
            data-tint={tint(card)}
            style={cardPlace({ ...card, x: card.x + offset.x, y: card.y + offset.y })}
          />
        ))}
      </span>
    </span>
  );
};
