import { defineDoc } from '@earendil-works/pi-durable';
import { parseRequest } from '@visor/shared/responses';
import { ListenInputSchema } from '@visor/shared/speech';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { FeatureContext } from '@/server/runtime/feature-context';

/** Whether replies offer Visor's voice in the app, for every device on this instance. */
const ListenDoc = defineDoc<{ enabled: boolean }>({
  kind: 'durable.listen',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ enabled: false }),
});

export const readListen = async ({ harness, root, context }: FeatureContext) =>
  (await harness().snapshot(ListenDoc, root().id, context))?.enabled === true;

export const parseListen = (input: unknown) =>
  parseRequest(ListenInputSchema, input, 'Say whether Listen is on.');

export const saveListen = async (store: FeatureContext, { enabled }: { enabled: boolean }) => {
  const root = store.root();

  await root.commit(async (tx) => {
    (await tx.doc(ListenDoc, root.id)).enabled = enabled;
  }, store.context);

  return readListen(store);
};
