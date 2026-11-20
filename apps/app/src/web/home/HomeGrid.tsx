import type { HomeCard } from '@visor/shared/home-cards';
import {
  clampHomeBox,
  type HomeBox,
  homeBoxOf,
  inReadingOrder,
  phoneHeight,
  placeHomeCards,
} from '@visor/shared/home-grid';
import { type ComponentProps, type FC, type ReactNode, useState } from 'react';

import { HOME_GAP, HOME_ROW, HOME_WIDE, type HomeCardSize } from './home-card-size';
import { useHomeShape, useRememberCardHeights } from './home-shape';

// Before the grid is measured, as in a test without layout: Home's widest.
const UNMEASURED = 1200;

/**
 * How far up each row moves: rows a hidden card's box covered and no card shown does close up, so a
 * card hidden with its view leaves no blank band. Only what's drawn moves, never what's saved.
 */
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

/**
 * Each card in reading order with its size. Wide, a card takes its box on 12 columns; narrower, it
 * takes the whole width at its phone height, so the cards stack as they read.
 */
const homeLayout = (
  cards: readonly HomeCard[],
  hidden: readonly HomeCard[],
  measured: number,
  remembered: readonly number[],
) => {
  const width = measured || UNMEASURED;
  const wide = width >= HOME_WIDE;
  const column = wide ? (width - 11 * HOME_GAP) / 12 : (width + HOME_GAP) / 12 - HOME_GAP;
  const cell = { width: column + HOME_GAP, height: HOME_ROW + HOME_GAP };

  const placed = placeHomeCards(cards);
  const lift = closeUp(placed, hidden);

  return {
    wide,
    cards: inReadingOrder(placed).map((card, index) => ({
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
            remembered: remembered[index],
          }) satisfies HomeCardSize,
    })),
  };
};

type HomeGridProps = Omit<ComponentProps<'div'>, 'children'> & {
  cards: readonly HomeCard[];
  /** The cards hidden with their view, whose rows close up when nothing else is in them. */
  hiddenCards?: readonly HomeCard[];
  /** Its cards are the real ones, so how tall each stacked card is gets kept. */
  remember?: boolean;
  children: (card: HomeCard, size: HomeCardSize) => ReactNode;
};

/** Home's cards on its grid, in reading order, so Tab, Vim's panes and screen readers follow it. */
export const HomeGrid: FC<HomeGridProps> = ({
  cards,
  hiddenCards = [],
  remember = false,
  children,
  ...props
}) => {
  const [width, setWidth] = useState(0);
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const layout = homeLayout(cards, hiddenCards, width, useHomeShape().cards);

  useRememberCardHeights(remember && width && !layout.wide ? element : null);

  // Its width before the first paint and on every resize, so the cards know their cells' size.
  const measure = (grid: HTMLDivElement) => {
    const read = () => setWidth(grid.getBoundingClientRect().width);

    setElement(grid);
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
