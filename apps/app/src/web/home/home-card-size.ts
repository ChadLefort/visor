import type { CardSize } from '@visor/shared/frame-cards';
import { createContext, use } from 'react';

/**
 * Home's grid in px, as home.css draws it: rows 46 tall with 16 between rows and columns, so a list
 * card six rows tall is as tall as Home's cards were on three columns.
 */
export const HOME_ROW = 46;

export const HOME_GAP = 16;

/** The room the grid needs for its 12 columns; narrower, Home stacks its cards in reading order. */
export const HOME_WIDE = 752;

/**
 * A card's place: its size in cells, the cells' pitch in px, its area on the grid if it has one,
 * whether it's stacked in reading order and where its height there is kept, and whether it's drawn
 * to look at only, with nothing in it to press or focus.
 */
export type HomeCardSize = Required<CardSize> & {
  area?: string;
  stacked?: boolean;
  /** Stacked, the remembered-heights list its height is kept under. */
  remember?: string;
  inert?: boolean;
};

/** How tall a card `h` rows tall is, in px. */
export const cardHeight = ({ h }: Pick<CardSize, 'h'>) => h * HOME_ROW + (h - 1) * HOME_GAP;

// Lines of the card's 14 px and 12 px text, at the body's 1.55.
const LINE = 21.7;
const SMALL_LINE = 18.6;
// A card's 1 px border and 20 px padding each side, its header's line and the 12 px under it.
const CHROME = 42 + LINE + 12;

/** The px under a card's header. */
export const roomIn = (size: Pick<CardSize, 'h'>) => Math.max(0, cardHeight(size) - CHROME);

// Touch rows are at least 44 px tall (home.css).
const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 44 : 0;

/** A row's height in px: one line, a title over a detail, or a todo beside its check box. */
const ROWS = { line: 12 + LINE, detail: 12 + LINE + SMALL_LINE, todo: 38 };

export type HomeRowKind = keyof typeof ROWS;

/** How tall a row of `kind` is on this device, in px. */
export const rowHeight = (kind: HomeRowKind) => Math.max(ROWS[kind], TOUCH);

/** How many whole rows, 4 px apart, fit in `room` px. */
const rowsIn = (room: number, kind: HomeRowKind) =>
  Math.max(0, Math.floor((room + 4) / (rowHeight(kind) + 4)));

/** How many rows fit under a card's header. */
export const rowsThatFit = (size: Pick<CardSize, 'h'>, kind: HomeRowKind) =>
  rowsIn(roomIn(size), kind);

/**
 * Whether a reading, like the time or the weather now, sits on one line: one row tall, where its
 * card names itself only to screen readers, or with too little room under its header to stack.
 */
export const inlineReading = (size: Pick<CardSize, 'h'>) => size.h === 1 || roomIn(size) < 62;

// The add field's height and the 12 px above it.
const CAPTURE = 48 + 12;

/** Whether Todos' add field fits under its header, and how many rows fit with it. */
export const todosRoom = (room: number) => {
  const capture = room >= CAPTURE - 12;

  return { capture, rows: rowsIn(capture ? room - CAPTURE : room, 'todo') };
};

// The grid's cells at Home's widest, 1200 px, for a card drawn outside it.
const WIDEST = { width: (1200 + HOME_GAP) / 12, height: HOME_ROW + HOME_GAP };

/** Each card's size, which Home's grid sets for the card it lays out. */
export const HomeCardSizeContext = createContext<HomeCardSize>({ w: 4, h: 6, cell: WIDEST });

export const useHomeCardSize = () => use(HomeCardSizeContext);

/** A size in cells, on the widest grid's cells unless it names its own. */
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
