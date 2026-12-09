import type { CardSize } from '@visor/shared/frame/frame-cards';
import { HOME_GRID } from '@visor/shared/home/home-cards';
import { coarsePointer } from '@visor/ui/responsive/media-query';
import { createContext, use } from 'react';

/** Home's grid in px, as home.css draws it. */
export const HOME_ROW = 46;

export const HOME_GAP = 16;

/** The room the grid needs for its 12 columns; narrower, Home stacks its cards in reading order. */
export const HOME_WIDE = 752;

export const HOME_WIDEST = 1200;

export const homeCell = (width: number) => ({
  width: (width + HOME_GAP) / HOME_GRID.columns,
  height: HOME_ROW + HOME_GAP,
});

export type HomeCardSize = Required<CardSize> & {
  area?: string;
  stacked?: boolean;
  remember?: string;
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
const TOUCH = coarsePointer() ? 44 : 0;

const ROWS = { line: 12 + LINE, detail: 12 + LINE + SMALL_LINE, todo: 38 };

export type HomeRowKind = keyof typeof ROWS;

export const rowHeight = (kind: HomeRowKind) => Math.max(ROWS[kind], TOUCH);

const rowsIn = (room: number, kind: HomeRowKind) =>
  Math.max(0, Math.floor((room + 4) / (rowHeight(kind) + 4)));

export const rowsThatFit = (size: Pick<CardSize, 'h'>, kind: HomeRowKind) =>
  rowsIn(roomIn(size), kind);

export const inlineReading = (size: Pick<CardSize, 'h'>) => size.h === 1 || roomIn(size) < 62;

// The add field's height and the 12 px above it.
const CAPTURE = 48 + 12;

export const todosRoom = (room: number) => {
  const capture = room >= CAPTURE - 12;

  return { capture, rows: rowsIn(capture ? room - CAPTURE : room, 'todo') };
};

const WIDEST = homeCell(HOME_WIDEST);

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
