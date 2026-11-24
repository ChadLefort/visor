import type { CardSize } from '@visor/shared/frame-cards';
import { createContext, use } from 'react';

/** Home's grid in px, as home.css draws it: rows 46 tall with 16 between rows and columns. */
export const HOME_ROW = 46;

export const HOME_GAP = 16;

/** The room the grid needs for its 12 columns; narrower, Home stacks its cards in reading order. */
export const HOME_WIDE = 752;

export type HomeCardSize = Required<CardSize> & {
  area?: string;
  stacked?: boolean;
  /** The remembered-heights list a stacked card keeps its height under. */
  remember?: string;
  /** Drawn to look at only, with nothing to press or focus. */
  inert?: boolean;
};

export const cardHeight = ({ h }: Pick<CardSize, 'h'>) => h * HOME_ROW + (h - 1) * HOME_GAP;

// Lines of the card's 14 px and 12 px text, at the body's 1.55.
const LINE = 21.7;
const SMALL_LINE = 18.6;
// A card's 1 px border and 20 px padding each side, its header's line and the 12 px under it.
const CHROME = 42 + LINE + 12;

export const roomIn = (size: Pick<CardSize, 'h'>) => Math.max(0, cardHeight(size) - CHROME);

// Touch rows are at least 44 px tall (home.css).
const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 44 : 0;

const ROWS = { line: 12 + LINE, detail: 12 + LINE + SMALL_LINE, todo: 38 };

export type HomeRowKind = keyof typeof ROWS;

export const rowHeight = (kind: HomeRowKind) => Math.max(ROWS[kind], TOUCH);

/** How many whole rows, 4 px apart, fit in `room` px. */
const rowsIn = (room: number, kind: HomeRowKind) =>
  Math.max(0, Math.floor((room + 4) / (rowHeight(kind) + 4)));

export const rowsThatFit = (size: Pick<CardSize, 'h'>, kind: HomeRowKind) =>
  rowsIn(roomIn(size), kind);

/** A reading sits on one line when one row tall (its card names itself only to screen readers) or short of room to stack. */
export const inlineReading = (size: Pick<CardSize, 'h'>) => size.h === 1 || roomIn(size) < 62;

// The add field's height and the 12 px above it.
const CAPTURE = 48 + 12;

export const todosRoom = (room: number) => {
  const capture = room >= CAPTURE - 12;

  return { capture, rows: rowsIn(capture ? room - CAPTURE : room, 'todo') };
};

// The grid's cells at Home's widest, 1200 px, for a card drawn outside it.
const WIDEST = { width: (1200 + HOME_GAP) / 12, height: HOME_ROW + HOME_GAP };

export const HomeCardSizeContext = createContext<HomeCardSize>({ w: 4, h: 6, cell: WIDEST });

export const useHomeCardSize = () => use(HomeCardSizeContext);

export const sizeOf = ({
  w,
  h,
  cell,
  area,
  stacked,
  remember,
}: CardSize & Pick<HomeCardSize, 'area' | 'stacked' | 'remember'>): HomeCardSize => ({
  w,
  h,
  cell: cell ?? WIDEST,
  area,
  stacked,
  remember,
});
