import { parseRequest } from '@visor/shared/responses';
import { ListenInputSchema } from '@visor/shared/speech';

import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

/** Whether replies offer Visor's voice in the app, for every device on this instance. */
const listen = ownerDoc<{ enabled: boolean }>('durable.listen', () => ({ enabled: false }));

export const readListen = async (store: FeatureContext) =>
  (await listen.read(store))?.enabled === true;

export const parseListen = (input: unknown) =>
  parseRequest(ListenInputSchema, input, 'Say whether Listen is on.');

export const saveListen = async (store: FeatureContext, { enabled }: { enabled: boolean }) => {
  await listen.write(store, (doc) => {
    doc.enabled = enabled;
  });

  return readListen(store);
};
