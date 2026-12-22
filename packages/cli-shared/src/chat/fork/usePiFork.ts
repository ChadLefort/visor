import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import {
  PiForkCommandSchema,
  PiForkPreparationSchema,
  PiForkResultSchema,
} from '@visor/shared/chats/pi-handoff';
import type { PiForkInput } from '@visor/shared/chats/pi-handoff';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { useRef } from 'react';

export const usePiFork = (chat: string) => {
  const { chats } = useApp();
  const request = useRef<PiForkInput>(undefined);
  const path = `${ticketPath(chat)}/pi-fork`;

  const prepared = async () => {
    const { checkpointId } = await chats.get(path, PiForkPreparationSchema);

    return { requestId: crypto.randomUUID(), checkpointId };
  };

  return useMutation({
    mutationFn: async () => {
      const asked = request.current ?? (await prepared());

      request.current = asked;

      const result = await chats.post(path, asked, PiForkResultSchema);

      if ('kind' in result) {
        request.current = undefined;

        return undefined;
      }

      const { command } = await chats.get(
        `${path}/${encodeURIComponent(result.id)}/command`,
        PiForkCommandSchema,
      );

      return { messages: result.messageCount, command };
    },
  });
};
