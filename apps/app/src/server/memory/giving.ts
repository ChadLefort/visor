import { entriesOf } from '@visor/shared/agents/memory';
import type { MemoryEntryChange } from '@visor/shared/agents/memory';
import { RequestError } from '@visor/shared/responses';

import { ProjectsDoc } from '~/server/chats/projects';

import { entryHash, MemoryDoc, memoryOn, possiblyOutdated } from './documents';
import type { GivenMemory } from './given';
import { saveEntry } from './save-entry';
import type { EntrySaves } from './save-entry';

export type MemoryPlace = Pick<GivenMemory, 'id' | 'folders' | 'budget'>;

const WATCHED = new Set([MemoryDoc.definition.kind, ProjectsDoc.definition.kind]);

export const createMemoryGiving = (options: EntrySaves) => {
  const { files, harness, root, context } = options;
  const readState = () => harness().snapshot(MemoryDoc, root().id, context);

  return {
    read: async (places: readonly MemoryPlace[]): Promise<GivenMemory[]> => {
      const state = await readState();

      return Promise.all(
        places.map(async (place) => {
          const { id } = place;

          if (id === 'soul') {
            return { ...place, on: true, text: await files.read(id), outdated: [] };
          }

          const on = memoryOn(state, id);
          const text = on ? await files.read(id) : '';

          const outdated = entriesOf(text)
            .filter((entry) => possiblyOutdated(state, id, entry))
            .map(entryHash);

          return { ...place, on, text, outdated };
        }),
      );
    },
    save: async (change: MemoryEntryChange) => {
      if (!memoryOn(await readState(), change.id)) {
        throw new RequestError('invalid-request', 'The owner switched that memory off.');
      }

      await saveEntry(options, change);
    },
    watch: (changed: () => void) => {
      const stop = files.watch(changed);

      const observation = harness().observeCommits({
        advance: ({ changes }) => {
          if (
            changes.some((change) => change.type === 'document' && WATCHED.has(change.record.kind))
          ) {
            changed();
          }
        },
        end: () => {},
      });

      return () => {
        stop();
        observation.detach();
      };
    },
  };
};

export type MemoryGiving = ReturnType<typeof createMemoryGiving>;
