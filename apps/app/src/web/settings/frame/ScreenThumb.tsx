import { clockText } from '@visor/frame-shared/devices/format';
import { centerOffset, entityDomain } from '@visor/frame-shared/layout/layout';
import type { FrameCard } from '@visor/frame-shared/wire/frame';
import type { FC } from 'react';

import { useNow } from '~/web/shared/useNow';

import { cardPlace } from './layout-editor';

type ThumbProps = {
  cards: readonly FrameCard[];
  header: boolean;
  kind: 'photos' | 'night' | 'tab';
  center?: boolean;
  photo?: string;
};

const HEADER = { x: 0, y: 0, w: 16, h: 1 };

const NightClock: FC = () => (
  <span className="sb-night-clock">{clockText(new Date(useNow()))}</span>
);

const tint = (card: FrameCard) => {
  if (card.kind === 'camera') return 'camera';

  const domain = entityDomain(card.entity ?? '');

  return domain === 'climate' || domain === 'light' ? domain : undefined;
};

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
