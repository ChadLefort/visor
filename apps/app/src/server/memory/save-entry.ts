import { entriesOf } from '@visor/shared/agents/memory';
import type { MemoryEntryChange } from '@visor/shared/agents/memory';

import type { FeatureContext } from '~/server/runtime/feature-context';

import { forgetVerdicts, MemoryDoc } from './documents';
import type { MemoryStore } from './files';

export type EntrySaves = FeatureContext & { files: MemoryStore };

export const saveEntry = async (
  { files, root, context }: EntrySaves,
  { id, ...change }: MemoryEntryChange,
  check: (entries: string[]) => void = () => {},
) => {
  if (change.text !== undefined) await files.checkEntry(change.text);

  const saved = await files.change(id, (entries) => {
    check(entries);

    return change;
  });

  await root().commit(
    async (tx) => forgetVerdicts(await tx.doc(MemoryDoc, root().id), id, entriesOf(saved)),
    context,
  );
};
