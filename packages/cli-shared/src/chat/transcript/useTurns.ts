import type { ScrollBoxRenderable } from '@opentui/core';
import type { PaneMove } from '@visor/cli-shared/navigation/moves';
import { conversationTurns, turnPreview } from '@visor/shared/transcript/conversation-turns';
import type { RefObject } from 'react';

import { useChatStore } from '../screen/store';
import type { ChatState } from '../screen/store';
import type { TranscriptSource } from './transcript-rows';
import { userLine } from './user-text';

type TurnsOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  source: Pick<TranscriptSource, 'messages' | 'stages'>;
  currentRow: () => string | undefined;
};

export type Turn = { id: string; label: string };

const turnsIn = ({ messages, stages }: TurnsOptions['source']) =>
  conversationTurns(messages, stages).flatMap(({ index, kind, lead, text }): Turn[] => {
    const message = messages[index];
    const label = kind === 'user' ? turnPreview(userLine(text)) : `${lead}${turnPreview(text)}`;

    return message ? [{ id: `message-${message.id}`, label }] : [];
  });

const placedIn = ({ content, viewport }: ScrollBoxRenderable, id: string) => {
  const row = content.findDescendantById(id);

  return row ? row.y - viewport.y : undefined;
};

export const useTurns = ({ box, source, currentRow }: TurnsOptions) => {
  const store = useChatStore();
  const turns = turnsIn(source);

  const placed = () => {
    const view = box.current;

    if (!view) return { reading: 0, tops: [] };

    const row = currentRow();
    const at = row === undefined ? undefined : placedIn(view, row);

    return {
      reading: at !== undefined && at >= 0 && at < view.viewport.height ? at : 0,
      tops: turns.flatMap(({ id }) => {
        const top = placedIn(view, id);

        return top === undefined ? [] : [{ id, top }];
      }),
    };
  };

  const toTurn = (id: string) => {
    const view = box.current;
    const top = view && placedIn(view, id);

    if (!view || top === undefined || top === null) return;

    store.getState().select('transcript', id);
    view.scrollTo(view.scrollTop + top);
  };

  const step = (by: 1 | -1) => () => {
    const { reading, tops } = placed();

    const next =
      by > 0 ? tops.find(({ top }) => top > reading) : tops.findLast(({ top }) => top < reading);

    if (next) toTurn(next.id);
  };

  const choose = ({ open }: ChatState) => {
    const { reading, tops } = placed();

    open('turns', tops.findLast(({ top }) => top <= reading)?.id);
  };

  const moves = (state: ChatState): PaneMove[] =>
    turns.length
      ? [
          { key: ']]', label: 'Next turn', run: step(1) },
          { key: '[[', label: 'Previous turn', run: step(-1) },
          { key: 't', label: 'Turns', run: () => choose(state) },
        ]
      : [];

  return { turns, toTurn, moves };
};
