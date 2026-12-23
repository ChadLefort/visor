import type * as z from 'zod/mini';

import { passedWord, receivedWord } from '~/server/workflow/owners-word';

import type { GuestMessageSchema } from './guest-route';
import type { SavedStarts } from './saved-starts';

export type GuestMessage = z.infer<typeof GuestMessageSchema>;

type Options = {
  saved: SavedStarts;
  send: (vm: string, message: GuestMessage) => Promise<void>;
};

export const createFollowUps = ({ saved, send }: Options) => {
  const { starts, put, forget } = saved;

  return {
    keep: async ({ key, word, ...message }: GuestMessage) => {
      const start = starts.get(key);

      if (!start) return false;

      const { error: _error, followUps = [], ...kept } = start;
      const known = followUps.some(({ requestId }) => requestId === message.requestId);
      const next = { ...message, ...(word ? { said: receivedWord(word) } : {}) };

      await put({ ...kept, followUps: known ? followUps : [...followUps, next] });

      return true;
    },
    deliver: async (key: string, vm: string) => {
      for (;;) {
        const next = starts.get(key)?.followUps?.[0];

        if (!next) return forget(key);

        const { said, ...message } = next;

        await send(vm, { ...message, key, ...(said ? { word: passedWord(said) } : {}) });

        const start = starts.get(key);

        if (start) await put({ ...start, followUps: start.followUps?.slice(1) });
      }
    },
  };
};

export type FollowUps = ReturnType<typeof createFollowUps>;
