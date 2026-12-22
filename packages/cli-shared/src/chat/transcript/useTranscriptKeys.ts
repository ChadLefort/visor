import type { KeyEvent, ScrollBoxRenderable } from '@opentui/core';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { TicketStage } from '@visor/shared/chats/ticket';
import type { RefObject } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat, useChatStore } from '../screen/store';
import { reportedBy } from './MessageRow';
import { foldsForAll, opens } from './transcript-rows';
import type { TranscriptRow } from './transcript-rows';

type TranscriptMovesOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  stops: readonly TranscriptRow[];
  current?: TranscriptRow;
};

type TranscriptKeysOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  rows: readonly TranscriptRow[];
  stages?: readonly TicketStage[];
  agents: readonly StageAgentProgress[];
};

const READ_LINES = 3;

const placeOf = ({ content, viewport }: ScrollBoxRenderable, id: string) => {
  const child = content.findDescendantById(id);

  return child
    ? { above: child.y < viewport.y, below: child.y >= viewport.y + viewport.height }
    : undefined;
};

const useTranscriptMoves = ({ box, stops, current }: TranscriptMovesOptions) => {
  const store = useChatStore();

  const step = (by: 1 | -1) => {
    const view = box.current;

    if (!view) return;

    const isAhead = (row: TranscriptRow) => {
      const where = placeOf(view, row.id);

      return by > 0 ? where?.below : where?.above;
    };

    const next =
      current && isAhead(current) ? current : stops[(current ? stops.indexOf(current) : -1) + by];

    const end = view.scrollTop + view.viewport.height >= view.scrollHeight;

    if (!next && by > 0 && end) return store.getState().focus('composer');

    if (!next || isAhead(next)) return view.scrollBy(by * READ_LINES);

    store.getState().select('transcript', next.id);
    view.scrollChildIntoView(next.id);
  };

  const jump = (row: TranscriptRow | undefined, to: number) => {
    store.getState().select('transcript', row?.id);
    box.current?.scrollTo(to);
  };

  return { step, jump };
};

export const useTranscriptKeys = ({ box, rows, stages, agents }: TranscriptKeysOptions) => {
  const store = useChatStore();
  const stops = rows.filter((row) => opens(row, stages));
  const chosen = useChat((state) => state.selected.transcript);
  const current = stops.find(({ id }) => id === chosen) ?? stops.at(-1);

  const activate = (row: TranscriptRow) => {
    const { fold, openAgent, focus, select } = store.getState();

    focus('transcript');
    select('transcript', row.id);

    const agent = row.type === 'message' ? reportedBy(row.message, agents) : undefined;

    if (agent) return openAgent(agent.id);

    if (!row.open) box.current?.scrollChildIntoView(row.id);

    fold({ [row.id]: !row.open });
  };

  const toEnd = () => box.current?.scrollTo(Number.POSITIVE_INFINITY);

  const { step, jump } = useTranscriptMoves({ box, stops, current });

  const actions: Record<string, () => void> = {
    j: () => step(1),
    down: () => step(1),
    k: () => step(-1),
    up: () => step(-1),
    g: () => jump(stops[0], 0),
    G: () => jump(stops.at(-1), Number.POSITIVE_INFINITY),
    d: () => box.current?.scrollBy(0.5, 'viewport'),
    u: () => box.current?.scrollBy(-0.5, 'viewport'),
    pagedown: () => box.current?.scrollBy(1, 'viewport'),
    pageup: () => box.current?.scrollBy(-1, 'viewport'),
    O: () => store.getState().fold(foldsForAll(rows)),
    return: () => {
      if (current) activate(current);
    },
  };

  const aliases: Record<string, string> = {
    o: 'return',
    l: 'return',
    'ctrl+d': 'd',
    'ctrl+u': 'u',
  };

  usePaneKeys('transcript', (event: KeyEvent) => {
    const key = keyName(event);
    const run = actions[aliases[key] ?? key];

    run?.();

    return run !== undefined;
  });

  return { activate, toEnd, current: current?.id };
};
