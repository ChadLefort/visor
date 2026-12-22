import { useHex } from '@visor/cli-shared/theme/colors';
import type { CodeComment } from '@visor/shared/code/comments';
import { useEffect } from 'react';

import { useChat, useChatStore } from '../screen/store';
import { isCommented } from './diff-lines';
import type { DiffLine } from './diff-lines';
import { diffWindow, within } from './diff-window';
import type { DiffPlace } from './diff-window';
import { paintLines } from './drawn-lines';
import { pickedLines } from './line-cursor';

type DiffCursorOptions = DiffPlace & {
  file: string;
  lines: readonly DiffLine[];
  comments: readonly CodeComment[];
};

const usePaint = ({ diff, file, lines, comments }: Omit<DiffCursorOptions, 'box'>) => {
  const hex = useHex();
  const cursor = useChat((state) => state.lineCursor);

  useEffect(() => {
    if (!diff.current) return;

    const { first, last } = pickedLines(cursor, file, lines.length);

    paintLines(diff.current, {
      hex,
      lines,
      picked: (index) => index >= first && index <= last,
      commented: (line) => isCommented(line, comments),
    });
  });
};

type CursorMovesOptions = {
  by: (count: number) => void;
  go: (line: number) => void;
  half: () => number;
  end: number;
};

const cursorMoves = ({ by, go, half, end }: CursorMovesOptions): Record<string, () => void> => {
  const down = () => by(1);
  const up = () => by(-1);
  const halfDown = () => by(half());
  const halfUp = () => by(-half());

  return {
    j: down,
    down,
    k: up,
    up,
    d: halfDown,
    'ctrl+d': halfDown,
    u: halfUp,
    'ctrl+u': halfUp,
    g: () => go(0),
    G: () => go(end),
  };
};

export const useDiffCursor = ({ box, ...shown }: DiffCursorOptions) => {
  const { diff, file, lines } = shown;
  const store = useChatStore();

  usePaint(shown);

  const view = diffWindow({ box, diff });
  const now = () => pickedLines(store.getState().lineCursor, file, lines.length);

  const place = (at: number, from?: number) => store.getState().placeCursor({ file, at, from });

  const go = (line: number) => {
    const next = within(0, line, lines.length - 1);

    place(next, now().from);
    view.reveal(next);
  };

  const moves = cursorMoves({
    by: (count) => go(view.nearest(now().at) + count),
    go,
    half: view.half,
    end: lines.length - 1,
  });

  const pick = () => {
    const { at, from } = now();

    place(at, from === undefined ? at : undefined);
  };

  return {
    moves: { ...moves, v: pick },
    picked: () => {
      const { first, last } = now();

      return lines.slice(first, last + 1);
    },
    letGo: () => {
      const { at, from } = now();

      if (from !== undefined) place(at);

      return from !== undefined;
    },
    pressAt: (y: number) => {
      const line = view.lineAt(y);

      if (line !== undefined) place(line);
    },
    dragTo: (y: number) => {
      const line = view.lineAt(y);
      const { at, from = at } = now();

      if (line !== undefined && line !== at) place(line, from);
    },
  };
};
