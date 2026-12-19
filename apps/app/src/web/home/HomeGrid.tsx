import type { HomeCard } from '@visor/shared/home/home-cards';
import {
  clampHomeBox,
  homeBoxOf,
  inReadingOrder,
  phoneHeight,
  placeHomeCards,
} from '@visor/shared/home/home-grid';
import type { HomeBox } from '@visor/shared/home/home-grid';
import { HOME_WIDE, HOME_WIDEST } from '@visor/shared/layout/desktop-layout';
import { useState } from 'react';
import type { ComponentProps, FC, ReactNode } from 'react';

import { homeCell } from './home-card-size';
import type { HomeCardSize } from './home-card-size';

const closeUp = (shown: readonly HomeBox[], hidden: readonly HomeCard[]) => {
  const empty = new Set(
    hidden.flatMap((card) => {
      const box = homeBoxOf(card);

      if (!box) return [];

      const { y, h } = clampHomeBox(box);

      return Array.from({ length: h }, (_, index) => y + index).filter(
        (row) => !shown.some((other) => row >= other.y && row < other.y + other.h),
      );
    }),
  );

  return (row: number) => [...empty].filter((gone) => gone < row).length;
};

const homeLayout = (cards: readonly HomeCard[], hidden: readonly HomeCard[], measured: number) => {
  // oxlint-disable-next-line visor/comments -- tests without layout measure zero
  // Before the grid is measured, as in a test without layout, it lays out at Home's widest.
  const width = measured || HOME_WIDEST;
  const wide = width >= HOME_WIDE;
  const cell = homeCell(width);

  const placed = placeHomeCards(cards);
  const lift = closeUp(placed, hidden);

  return {
    wide,
    cards: inReadingOrder(placed).map((card) => ({
      card: { ...card, y: card.y - lift(card.y) },
      size: (wide
        ? {
            w: card.w,
            h: card.h,
            cell,
            area: `${card.y - lift(card.y) + 1} / ${card.x + 1} / span ${card.h} / span ${card.w}`,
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
  const [width, setWidth] = useState(0);
  const layout = homeLayout(cards, hiddenCards, width);

  const measure = (grid: HTMLDivElement) => {
    const read = () => setWidth(grid.getBoundingClientRect().width);

    read();

    if (typeof ResizeObserver !== 'function') return;

    const observer = new ResizeObserver(read);

    observer.observe(grid);

    return () => observer.disconnect();
  };

  return (
    <div
      ref={measure}
      className="home-cards"
      data-layout={layout.wide ? 'grid' : 'stack'}
      {...props}
    >
      {layout.cards.map(({ card, size }) => children(card, size))}
    </div>
  );
};
