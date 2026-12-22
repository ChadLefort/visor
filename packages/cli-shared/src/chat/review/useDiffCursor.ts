import { useHex } from '@visor/cli-shared/theme/colors';
import type { CodeComment } from '@visor/shared/code/comments';
import { useEffect } from 'react';

import { pickedLines } from '../screen/line-cursor';
import type { LineCursorState } from '../screen/line-cursor';
import { useChat, useChatStore } from '../screen/store';
import type { DiffCard } from '../threads/diff-cards';
import { isCommented } from './diff-lines';
import type { DiffLine } from './diff-lines';
import { diffWindow, within } from './diff-window';
import type { DiffPlace } from './diff-window';
import { paintLines } from './drawn-lines';

type DiffCursorOptions = DiffPlace & {
  file: string;
  lines: readonly DiffLine[];
  comments: readonly CodeComment[];
  cards: readonly DiffCard[];
};

const usePaint = ({ pieces, file, lines, comments, cards }: Omit<DiffCursorOptions, 'box'>) => {
  const hex = useHex();
  const cursor = useChat((state) => state.lineCursor);

  useEffect(() => {
    const { first, last } = pickedLines(cursor, { file, count: lines.length, cards });

    for (const [start, diff] of pieces.current) {
      paintLines(diff, {
        hex,
        lines: lines.slice(start),
        picked: (index) => start + index >= first && start + index <= last,
        commented: (line) => isCommented(line, comments),
      });
    }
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

type PickedLines = ReturnType<typeof pickedLines>;

const cardAfter = (cards: readonly DiffCard[], { at, card }: PickedLines, by: 1 | -1) => {
  if (card) return cards.at((cards.findIndex(({ id }) => id === card.id) + by) % cards.length);

  const next =
    by > 0
      ? cards.find((each) => (each.at ?? -1) > at)
      : cards.findLast((each) => (each.at ?? -1) < at);

  return next ?? cards.at(by > 0 ? 0 : -1);
};

type ArrivingOptions = Pick<DiffCursorOptions, 'box' | 'file'>;

const useArriving = ({ box, file }: ArrivingOptions) => {
  const cursor = useChat((state) => state.lineCursor);
  const arriving = cursor?.file === file && cursor.at === undefined ? cursor.card : undefined;

  useEffect(() => {
    if (arriving) box.current?.scrollChildIntoView(arriving);
  }, [box, cursor, arriving]);

  return (id: string) => (id === arriving ? () => box.current?.scrollChildIntoView(id) : undefined);
};

type CardStepsOptions = Pick<DiffCursorOptions, 'box' | 'file' | 'cards'> & {
  now: () => PickedLines;
  place: LineCursorState['placeCursor'];
};

const cardSteps = ({ box, file, cards, now, place }: CardStepsOptions) => {
  const choose = ({ id, at }: DiffCard) => place({ file, at, card: id });

  return {
    choose,
    step: (by: 1 | -1) => () => {
      const next = cardAfter(cards, now(), by);

      if (!next) return;

      choose(next);
      box.current?.scrollChildIntoView(next.id);
    },
  };
};

type LinePointerOptions = {
  lineAt: (y: number) => number | undefined;
  now: () => { at: number; from?: number };
  place: (at: number, from?: number) => void;
};

const linePointer = ({ lineAt, now, place }: LinePointerOptions) => ({
  pressAt: (y: number) => {
    const line = lineAt(y);

    if (line !== undefined) place(line);
  },
  dragTo: (y: number) => {
    const line = lineAt(y);
    const { at, from = at } = now();

    if (line !== undefined && line !== at) place(line, from);
  },
});

export const useDiffCursor = ({ box, ...shown }: DiffCursorOptions) => {
  const { pieces, file, lines, cards } = shown;
  const store = useChatStore();
  const spot = { file, count: lines.length, cards };

  usePaint(shown);

  const view = diffWindow({ box, pieces });
  const now = () => pickedLines(store.getState().lineCursor, spot);
  const arrived = useArriving({ box, file });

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
    moves,
    pick,
    cardIn: ({ lineCursor }: LineCursorState) => pickedLines(lineCursor, spot).card,
    ...cardSteps({ box, now, cards, place: store.getState().placeCursor, file }),
    arrived,
    picked: () => {
      const { first, last } = now();

      return lines.slice(first, last + 1);
    },
    letGo: () => {
      const { at, from } = now();

      if (from !== undefined) place(at);

      return from !== undefined;
    },
    ...linePointer({ lineAt: view.lineAt, now, place }),
  };
};
