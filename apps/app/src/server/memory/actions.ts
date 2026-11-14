import type { MemoryFiles } from '@visor/shared/memory';
import { WorkflowControlError } from '@visor/shared/responses';

import { MEMORY_LIMITS, type MemoryStore } from '@/server/memory/files';

export const createMemoryActions = (files: MemoryStore) => ({
  read: async () => ({
    ...(await files.readAll()),
    folder: files.folder,
    limits: { ...MEMORY_LIMITS },
  }),
  save: async (input: Partial<MemoryFiles>) => {
    try {
      for (const file of ['soul', 'memory', 'user'] as const) {
        const text = input[file];

        if (text !== undefined) await files.update(file, () => text);
      }
    } catch (error) {
      throw new WorkflowControlError(
        'invalid-request',
        error instanceof Error ? error.message : 'Memory could not be saved.',
      );
    }

    return files.readAll();
  },
});
