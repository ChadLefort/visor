import type { HomeCard } from '@visor/shared/home/home-cards';
import { inReadingOrder, phoneHeight, shownHomeCards } from '@visor/shared/home/home-grid';
import { HOME_WIDE, HOME_WIDEST } from '@visor/shared/layout/desktop-layout';
import type { ComponentProps, FC, ReactNode } from 'react';

import { useElementSize } from '~/web/shared/layout/useElementSize';

import { homeCell } from './home-card-size';
import type { HomeCardSize } from './home-card-size';

const homeLayout = (cards: readonly HomeCard[], hidden: readonly HomeCard[], measured: number) => {
  // oxlint-disable-next-line visor/comments -- tests without layout measure zero
  // Before the grid is measured, as in a test without layout, it lays out at Home's widest.
  const width = measured || HOME_WIDEST;
  const wide = width >= HOME_WIDE;
  const cell = homeCell(width);

  return {
    wide,
    cards: inReadingOrder(shownHomeCards(cards, hidden)).map((card) => ({
      card,
      size: (wide
        ? {
            w: card.w,
            h: card.h,
            cell,
            area: `${card.y + 1} / ${card.x + 1} / span ${card.h} / span ${card.w}`,
          }
        : {
            w: 12,
            h: phoneHeight(card),
            cell,
            stacked: true,
            remember: `home:card:${card.id}`,
          }) satisfies HomeCardSize,
    })),
  };
};

type HomeGridProps = Omit<ComponentProps<'div'>, 'children'> & {
  cards: readonly HomeCard[];
  hiddenCards?: readonly HomeCard[];
  children: (card: HomeCard, size: HomeCardSize) => ReactNode;
};

export const HomeGrid: FC<HomeGridProps> = ({ cards, hiddenCards = [], children, ...props }) => {
  const [{ width }, grid] = useElementSize();
  const layout = homeLayout(cards, hiddenCards, width);

  return (
    <div ref={grid} className="home-cards" data-layout={layout.wide ? 'grid' : 'stack'} {...props}>
      {layout.cards.map(({ card, size }) => children(card, size))}
    </div>
  );
};
