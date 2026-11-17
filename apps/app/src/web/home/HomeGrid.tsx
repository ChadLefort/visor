import type { HomeCard } from '@visor/shared/home-cards';
import { inReadingOrder, phoneHeight, placeHomeCards } from '@visor/shared/home-grid';
import { type ComponentProps, type FC, type ReactNode, useState } from 'react';

import { HOME_GAP, HOME_ROW, HOME_WIDE, type HomeCardSize } from './home-card-size';

// Before the grid is measured, as in a test without layout: Home's widest.
const UNMEASURED = 1200;

/**
 * Each card in reading order with its size. Wide, a card takes its box on 12 columns; narrower, it
 * takes the whole width at its phone height, so the cards stack as they read.
 */
const homeLayout = (cards: readonly HomeCard[], measured: number) => {
  const width = measured || UNMEASURED;
  const wide = width >= HOME_WIDE;
  const column = wide ? (width - 11 * HOME_GAP) / 12 : (width + HOME_GAP) / 12 - HOME_GAP;
  const cell = { width: column + HOME_GAP, height: HOME_ROW + HOME_GAP };

  return {
    wide,
    cards: inReadingOrder(placeHomeCards(cards)).map((card) => ({
      card,
      size: (wide
        ? {
            w: card.w,
            h: card.h,
            cell,
            area: `${card.y + 1} / ${card.x + 1} / span ${card.h} / span ${card.w}`,
          }
        : { w: 12, h: phoneHeight(card), cell }) satisfies HomeCardSize,
    })),
  };
};

type HomeGridProps = Omit<ComponentProps<'div'>, 'children'> & {
  cards: readonly HomeCard[];
  children: (card: HomeCard, size: HomeCardSize) => ReactNode;
};

/** Home's cards on its grid, in reading order, so Tab, Vim's panes and screen readers follow it. */
export const HomeGrid: FC<HomeGridProps> = ({ cards, children, ...props }) => {
  const [width, setWidth] = useState(0);
  const layout = homeLayout(cards, width);

  // Its width before the first paint and on every resize, so the cards know their cells' size.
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
