import { within } from './diff-window';

type LineCursor = { file: string; at: number; from?: number };

export type LineCursorState = {
  lineCursor?: LineCursor;
  placeCursor: (cursor?: LineCursor) => void;
};

type SetCursor = (change: Partial<LineCursorState>) => void;

export const createLineCursor = (set: SetCursor): LineCursorState => ({
  placeCursor: (lineCursor) => set({ lineCursor }),
});

export const pickedLines = (cursor: LineCursor | undefined, file: string, count: number) => {
  const here = cursor?.file === file ? cursor : undefined;
  const at = within(0, here?.at ?? 0, count - 1);
  const from = here?.from === undefined ? undefined : within(0, here.from, count - 1);

  return { at, from, first: Math.min(at, from ?? at), last: Math.max(at, from ?? at) };
};
