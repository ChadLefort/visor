import { useKeyboard } from '@opentui/react';
import { useApp } from '@visor/cli-shared/app/context';
import { API_PATHS } from '@visor/shared/api/api-paths';
import type { Ticket } from '@visor/shared/chats/ticket';
import { CompletionViewResultSchema } from '@visor/shared/home/completion-views';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import type { InFront } from './useInFront';

export const useSeen = (chat: Ticket | undefined, { inFront, reported }: InFront) => {
  const { chats } = useApp();
  const [opened] = useState(() => Date.now());
  const acted = useRef(opened);
  const told = useRef<string>(undefined);
  const hadReport = useRef(reported);
  const key = chat?.key;
  const unseen = chat?.unseenCompletion ? chat.completion : undefined;

  const tell = () => {
    if (!key || !unseen || told.current === unseen.id) return;

    told.current = unseen.id;
    chats
      .post(API_PATHS.seen, { key, completion: unseen.id }, CompletionViewResultSchema)
      .catch(() => {
        told.current = undefined;
      });
  };

  const look = useEffectEvent(() => {
    const isFirstReport = reported && !hadReport.current;

    const isWatched = reported
      ? inFront || isFirstReport
      : unseen && Date.parse(unseen.at) <= acted.current;

    hadReport.current = reported;

    if (isWatched) tell();
  });

  useEffect(() => look(), [key, unseen?.id, inFront, reported]);

  const act = () => {
    acted.current = Date.now();

    if (!reported) tell();
  };

  useKeyboard(act);

  return act;
};
