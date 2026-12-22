import type { KeyEvent, ScrollBoxRenderable } from '@opentui/core';
import type { StageAgentProgress } from '@visor/shared/agents/stage-agents';
import type { RefObject } from 'react';

import { useOpenCard, useRetryHandOff } from '../cards/useOpenCard';
import { useOpenImage } from '../images/useOpenImage';
import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useQuote } from '../quote/useQuote';
import { useOpenRun } from '../runs/useOpenRun';
import { joinDrafts } from '../screen/drafts';
import { useChat, useChatStore } from '../screen/store';
import type { ChatPane } from '../screen/store';
import { nextStop } from '../window/next-stop';
import { scrollKeys } from '../window/scroll-keys';
import type { Earlier } from './EarlierMessages';
import { reportedBy } from './MessageRow';
import { currentStop, foldsForAll, messageOpens } from './transcript-rows';
import type { TranscriptRow, TranscriptSource } from './transcript-rows';

type TranscriptMovesOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  stops: readonly TranscriptRow[];
  current?: TranscriptRow;
  below: ChatPane;
};

type TranscriptKeysOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  rows: readonly TranscriptRow[];
  source: TranscriptSource;
  agents: readonly StageAgentProgress[];
  earlier?: Earlier;
  below: ChatPane;
};

const READ_LINES = 3;
const OPENS: ReadonlySet<string> = new Set(['o', 'l']);

const carriesOn = (row: TranscriptRow, rows: readonly TranscriptRow[]) => {
  const run = row.type === 'message' ? row.message.run?.key : undefined;
  const carry = rows.find((each) => each.type === 'carry-on' && (each === row || each.run === run));

  return carry?.type === 'carry-on' ? carry.run : undefined;
};

const useTranscriptMoves = ({ box, stops, current, below }: TranscriptMovesOptions) => {
  const store = useChatStore();

  const step = (by: 1 | -1) => {
    const view = box.current;

    if (!view) return;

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

  return { step, jump };
};

const useActivate = ({
  box,
  rows,
  source,
  agents,
}: Pick<TranscriptKeysOptions, 'box' | 'rows' | 'source' | 'agents'>) => {
  const store = useChatStore();
  const openRun = useOpenRun();
  const openImage = useOpenImage();
  const openCard = useOpenCard(rows.some(({ type }) => type === 'card'));

  const fix = (message: string) => {
    const { key = '', drafts, draft, write } = store.getState();

    draft(key, joinDrafts(drafts[key], message));
    write();
  };

  const activate = (row: TranscriptRow) => {
    const { fold, openAgent, focus, select, open } = store.getState();

    focus('transcript');
    select('transcript', row.id);

    if (row.type === 'carry-on') return open('carry-on', row.run);

    if (row.type === 'fix') return fix(row.fix);

    if (row.type === 'image') return openImage(row.image, row.index);

    if (row.type === 'card') return openCard(row.card);

    if (row.type === 'message' && row.message.run) return openRun(row.message.run);

    const agent = row.type === 'message' ? reportedBy(row.message, agents) : undefined;

    if (agent) return openAgent(agent.id);

    if (row.type === 'message' && !messageOpens(row.message, source.stages)) return;

    if (!row.open) box.current?.scrollChildIntoView(row.id);

    fold({ [row.id]: !row.open });
  };

  return { activate, fix };
};

type RowActionsOptions = Pick<TranscriptKeysOptions, 'rows' | 'source'> & {
  current?: TranscriptRow;
  activated: ReturnType<typeof useActivate>;
};

const useRowActions = ({ current, rows, source, activated }: RowActionsOptions) => {
  const store = useChatStore();
  const quote = useQuote();
  const retry = useRetryHandOff();
  const { activate, fix } = activated;

  const actions: Record<string, () => void> = {
    return: () => {
      if (current) activate(current);
    },
    c: () => {
      const run = current && carriesOn(current, rows);

      if (run) store.getState().open('carry-on', run);
    },
    r: () => {
      if (source.quotes) quote(current);
    },
    v: () => {
      if (current?.type === 'tool') store.getState().open('output', current.id);
    },
    m: () => {
      if (current?.type !== 'card' || current.card.kind !== 'failed') return;

      const { id, model } = current.card.handOff;

      if (model) retry(id, true);
    },
    f: () => {
      if (current?.type === 'finding' || current?.type === 'fix') fix(current.fix);
    },
  };

  return actions;
};

export const useTranscriptKeys = ({
  box,
  rows,
  source,
  agents,
  earlier,
  below,
}: TranscriptKeysOptions) => {
  const store = useChatStore();
  const chosen = useChat((state) => state.selected.transcript);
  const { stops, current } = currentStop(rows, source, chosen);

  const activated = useActivate({ box, rows, source, agents });

  const toEnd = () => box.current?.scrollTo(Number.POSITIVE_INFINITY);

  const { step, jump } = useTranscriptMoves({ box, stops, current, below });

  const onCurrent = useRowActions({ current, rows, source, activated });

  const actions: Record<string, () => void> = {
    ...scrollKeys(box),
    ...onCurrent,
    j: () => step(1),
    down: () => step(1),
    k: () => step(-1),
    up: () => step(-1),
    g: () => {
      if (earlier?.error) earlier.show();

      jump(stops[0], 0);
    },
    G: () => jump(stops.at(-1), Number.POSITIVE_INFINITY),
    O: () => store.getState().fold(foldsForAll(rows)),
    b: () => store.getState().open('links'),
  };

  usePaneKeys('transcript', (event: KeyEvent) => {
    const key = keyName(event);
    const run = actions[OPENS.has(key) ? 'return' : key];

    run?.();

    return run !== undefined;
  });

  return { activate: activated.activate, toEnd, current: current?.id };
};
