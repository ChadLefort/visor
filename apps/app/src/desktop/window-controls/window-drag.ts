import * as z from 'zod/mini';

export const WindowEdgeSchema = z.enum(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']);

export const WindowDragSchema = z.union([z.literal('move'), WindowEdgeSchema]);

type WindowEdge = z.infer<typeof WindowEdgeSchema>;

type WindowDrag = z.infer<typeof WindowDragSchema>;

type Point = { x: number; y: number };

type Frame = Point & { width: number; height: number };

type DraggedWindow = {
  getFrame: () => Frame;
  setFrame: (x: number, y: number, width: number, height: number) => void;
  setPosition: (x: number, y: number) => void;
  isMaximized: () => boolean;
  unmaximize: () => void;
  isFullScreen: () => boolean;
};

export type Pointer = { at: () => Point; held: () => boolean };

const FOLLOW_MS = 1000 / 60;

const SMALLEST = { width: 400, height: 300 };

const resized = (from: Frame, edge: WindowEdge, by: Point): Frame => {
  const pulls = (side: string) => edge.includes(side);
  const wider = pulls('e') ? by.x : pulls('w') ? -by.x : 0;
  const taller = pulls('s') ? by.y : pulls('n') ? -by.y : 0;
  const width = Math.max(SMALLEST.width, from.width + wider);
  const height = Math.max(SMALLEST.height, from.height + taller);

  return {
    x: pulls('w') ? from.x + from.width - width : from.x,
    y: pulls('n') ? from.y + from.height - height : from.y,
    width,
    height,
  };
};

// oxlint-disable-next-line visor/comments -- how Chromium and X11 window managers treat a window without a title bar
/**
 * Moves and resizes the window while the button is held. A window manager asked to do it can't,
 * because Chromium holds the pointer from the press on, and it gives an undecorated window no edges
 * to pull.
 */
export const createWindowDrag = (window: DraggedWindow, pointer: Pointer) => {
  let following: ReturnType<typeof setInterval> | undefined;

  const mover = (from: Frame, start: Point) => {
    const across = (start.x - from.x) / from.width;
    const down = start.y - from.y;

    if (window.isMaximized()) window.unmaximize();

    return ({ x, y }: Point) => {
      if (window.isMaximized()) return;

      window.setPosition(Math.round(x - across * window.getFrame().width), Math.round(y - down));
    };
  };

  const resizer = (from: Frame, start: Point, edge: WindowEdge) => (at: Point) => {
    const next = resized(from, edge, { x: at.x - start.x, y: at.y - start.y });

    window.setFrame(next.x, next.y, next.width, next.height);
  };

  return (drag: WindowDrag) => {
    clearInterval(following);

    if (window.isFullScreen()) return;

    const start = pointer.at();
    const from = window.getFrame();
    const follow = drag === 'move' ? mover(from, start) : resizer(from, start, drag);
    let last = start;

    following = setInterval(() => {
      const at = pointer.at();

      if (at.x !== last.x || at.y !== last.y) {
        last = at;
        follow(at);
      }

      if (!pointer.held()) clearInterval(following);
    }, FOLLOW_MS);
  };
};
