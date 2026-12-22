import type { KeyEvent, ScrollBoxRenderable } from '@opentui/core';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { RefObject } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneMoves } from '../keys/keys';
import { leaderMove, pressMove, STEPS, withoutHints, writeMove } from '../keys/moves';
import type { PaneMove } from '../keys/moves';
import { messageLinks } from '../links/message-links';
import { useChat, useChatStore } from '../screen/store';
import type { ChatPane, ChatState } from '../screen/store';
import { nextStop } from '../window/next-stop';
import { scrollKeys } from '../window/scroll-keys';
import type { Earlier } from './EarlierMessages';
import { currentStop } from './transcript-rows';
import type { TranscriptRow } from './transcript-rows';
import { useRowMoves } from './useRowMoves';
import type { RowOpensOptions } from './useRowOpens';
import { useTurns } from './useTurns';

type TranscriptKeysOptions = RowOpensOptions & {
  speaker?: StageAgentProgress;
  earlier?: Earlier;
  below: ChatPane;
};

type TranscriptStepsOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  placeNow: () => ReturnType<typeof currentStop>;
  earlier?: Earlier;
  below: ChatPane;
};

const READ_LINES = 3;

const useTranscriptSteps = ({ box, placeNow, earlier, below }: TranscriptStepsOptions) => {
  const store = useChatStore();

  const step = (by: 1 | -1) => {
    const view = box.current;

    if (!view) return;

    const { stops, current } = placeNow();
    const next = nextStop(view, { stops: stops.map(({ id }) => id), current: current?.id, by });
    const end = view.scrollTop + view.viewport.height >= view.scrollHeight;

    if (next) {
      store.getState().select('transcript', next);
      view.scrollChildIntoView(next);
    } else if (by > 0 && end) store.getState().focus(below);
    else view.scrollBy(by * READ_LINES);
  };

  const jump = (row: TranscriptRow | undefined, to: number) => {
    store.getState().select('transcript', row?.id);
    box.current?.scrollTo(to);
  };

  const scrolls: Record<string, () => void> = {
    ...scrollKeys(box),
    j: () => step(1),
    down: () => step(1),
    k: () => step(-1),
    up: () => step(-1),
    g: () => {
      if (earlier?.error) earlier.show();

      jump(placeNow().stops[0], 0);
    },
    G: () => jump(placeNow().stops.at(-1), Number.POSITIVE_INFINITY),
  };

  return scrolls;
};

export const useTranscriptKeys = (options: TranscriptKeysOptions) => {
  const { box, rows, source, speaker, earlier, below } = options;
  const store = useChatStore();
  const chosen = useChat((state) => state.selected.transcript);
  const { activate, movesOf, stopOf } = useRowMoves(options);
  const linked = messageLinks(source.messages).length > 0;

  const placeIn = ({ selected }: ChatState) => currentStop(rows, source, selected.transcript);
  const placeNow = () => placeIn(store.getState());
  const scrolls = useTranscriptSteps({ box, placeNow, earlier, below });

  const {
    turns,
    toTurn,
    moves: turnMoves,
  } = useTurns({
    box,
    source,
    currentRow: () => placeNow().current?.id,
  });

  const rowMoves = (state: ChatState): PaneMove[] => {
    const { current } = placeIn(state);

    return [
      ...(current ? movesOf(current) : []),
      { key: 'b', label: linked ? 'Links' : undefined, run: () => state.open('links') },
    ];
  };

  const write = (state: ChatState) =>
    writeMove({
      write: () => {
        if (speaker?.council) state.closeAgent();

        state.write();
      },
    });

  usePaneMoves(
    'transcript',
    (state) => [
      STEPS,
      ...(speaker ? withoutHints(rowMoves(state)) : rowMoves(state)),
      leaderMove(state),
      write(state),
      ...turnMoves(state),
    ],
    (event: KeyEvent) => {
      const key = keyName(event);

      if (key === 'o' || key === 'l') return pressMove(rowMoves(store.getState()), 'enter');

      scrolls[key]?.();

      return Object.hasOwn(scrolls, key);
    },
  );

  return {
    activate,
    stopOf,
    turns,
    toTurn,
    toEnd: () => box.current?.scrollTo(Number.POSITIVE_INFINITY),
    current: currentStop(rows, source, chosen).current?.id,
  };
};
