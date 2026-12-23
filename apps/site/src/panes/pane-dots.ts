import { gridAt } from '../dither/dither';
import type { Inks } from '../dither/inks';
import { blend, ease } from '../dither/shapes';
import type { Cells } from '../pictures/cells';
import type { Arrange } from '../pictures/develop';
import type { Layout } from './panes-timeline';

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const CHAT: Rect = { left: 0.0443, top: 0.053, right: 0.4215, bottom: 0.99 };
const BROWSER: Rect = { left: 0.4275, top: 0.053, right: 0.9945, bottom: 0.629 };
const TERMINAL: Rect = { left: 0.4275, top: 0.638, right: 0.9945, bottom: 0.99 };

const RAIL_BROWSER = { x: 0.022, y: 0.5 };
const DROP = { x: 0.7, y: 0.42 };

const CURSOR = [
  '#........',
  '##.......',
  '#o#......',
  '#oo#.....',
  '#ooo#....',
  '#oooo#...',
  '#ooooo#..',
  '#oooooo#.',
  '#oooo####',
  '#oo#o#...',
  '#o##oo#..',
  '##..#o#..',
  '.....#...',
];

const LABEL = { left: 7, top: 10, width: 46, height: 11 };

const cellsOf = (rect: Rect, { columns, rows }: Cells): Rect => ({
  left: Math.round(rect.left * columns),
  top: Math.round(rect.top * rows),
  right: Math.round(rect.right * columns),
  bottom: Math.round(rect.bottom * rows),
});

const inside = ({ left, top, right, bottom }: Rect, x: number, y: number) =>
  x >= left && x < right && y >= top && y < bottom;

const onEdge = ({ left, top, right, bottom }: Rect, x: number, y: number) =>
  x === left || x === right - 1 || y === top || y === bottom - 1;

const draggedAt = (u: number, v: number, inks: Inks) => {
  const mark = CURSOR[v]?.[u];

  if (mark === '#') return inks.shade;

  if (mark === 'o') return inks.text;

  const across = u - LABEL.left;
  const down = v - LABEL.top;

  if (across < 0 || down < 0 || across >= LABEL.width || down >= LABEL.height) return undefined;

  const edge =
    across === 0 || down === 0 || across === LABEL.width - 1 || down === LABEL.height - 1;

  if (edge || Math.abs(Math.hypot(across - 7, down - 5) - 3) < 0.6) return inks.hot;

  return down > 3 && down < 7 && across > 13 && across < 40 && gridAt(u, v) < 0.7
    ? inks.text
    : inks.shade;
};

export const arrangePanes = (cells: Cells, inks: Inks, layout: Layout): Arrange => {
  const { columns, rows } = cells;
  const [chat, browser, terminal] = [CHAT, BROWSER, TERMINAL].map((rect) => cellsOf(rect, cells));

  if (!chat || !browser || !terminal) return (x, y) => y * columns + x;

  const { right, bottom } = terminal;
  const chatNow = { ...chat, right: Math.round(blend(right, chat.right, layout.browser)) };

  const browserNow = {
    ...browser,
    left: chatNow.right + browser.left - chat.right,
    bottom: Math.round(blend(bottom, browser.bottom, layout.terminal)),
  };

  const terminalNow = {
    ...terminal,
    top: Math.round(blend(bottom + 2, terminal.top, layout.terminal)),
  };

  const panes = [
    { from: chat, now: chatNow, line: inks.hot },
    { from: browser, now: browserNow, line: inks.line },
    { from: terminal, now: terminalNow, line: inks.line },
  ];

  const along = layout.drag === undefined ? undefined : ease(layout.drag * 1.25);

  const held = along !== undefined && {
    x: Math.round(blend(RAIL_BROWSER.x, DROP.x, along) * columns),
    y: Math.round(blend(RAIL_BROWSER.y, DROP.y, along) * rows),
  };

  const drop = { ...browser, bottom };

  return (x, y) => {
    const dragged = held && draggedAt(x - held.x, y - held.y, inks);

    if (dragged) return dragged;

    if (along !== undefined && along > 0.6 && inside(drop, x, y)) {
      if (onEdge(drop, x, y) || gridAt(x, y) < 0.1) return inks.hot;
    }

    for (const { from, now, line } of panes) {
      if (!inside(now, x, y)) continue;

      if (onEdge(now, x, y)) return line;

      const column = from.left + x - now.left;
      const row = from.top + y - now.top;

      if (column >= from.right - 1 || row >= from.bottom - 1) return cells.paper;

      return row * columns + column;
    }

    return y * columns + x;
  };
};
