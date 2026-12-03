import type { PiForkInput, PiForkPreparation } from '@visor/shared/chats/pi-handoff';

import { PiForkRejected } from './artifacts';
import type { PiForkArtifacts } from './artifacts';
import type { PiForkSource } from './context';

// The existing authenticated HTTP boundary supplies ownerId, never a client-selected owner.
export const createPiForkActions = (input: {
  artifacts: PiForkArtifacts;
  capture: (ticketKey: string) => Promise<PiForkSource>;
}) => ({
  prepare: async (ticketKey: string): Promise<PiForkPreparation> => {
    const source = await input.capture(ticketKey);

    return { checkpointId: source.checkpointId };
  },
  create: async (ownerId: string, ticketKey: string, value: PiForkInput) => {
    try {
      return await input.artifacts.create(ownerId, ticketKey, value, () =>
        input.capture(ticketKey),
      );
    } catch (error) {
      if (error instanceof PiForkRejected) return error.rejection;

      throw error;
    }
  },
  download: async (ownerId: string, ticketKey: string, forkId: string) => {
    const artifact = await input.artifacts.read(ownerId, ticketKey, forkId);

    return { filename: `${artifact.fork.ticketKey}-pi-context.jsonl`, jsonl: artifact.jsonl };
  },
  command: (ownerId: string, ticketKey: string, forkId: string) =>
    input.artifacts.command(ownerId, ticketKey, forkId),
});

export type PiForkActions = ReturnType<typeof createPiForkActions>;
