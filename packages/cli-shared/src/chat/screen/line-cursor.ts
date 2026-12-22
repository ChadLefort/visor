export type LineCursor = { file: string; at?: number; from?: number; card?: string };

export type LineCursorState = {
  lineCursor?: LineCursor;
  placeCursor: (cursor?: LineCursor) => void;
};

type SetCursor = (change: Partial<LineCursorState>) => void;

export const createLineCursor = (set: SetCursor): LineCursorState => ({
  placeCursor: (lineCursor) => set({ lineCursor }),
});
