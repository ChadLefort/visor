import { ownerDoc } from '~/server/database/owner-doc';
import type { FeatureContext } from '~/server/runtime/feature-context';

const listen = ownerDoc<{ enabled: boolean }>('durable.listen', () => ({ enabled: false }));

export const readListen = async (store: FeatureContext) =>
  (await listen.read(store))?.enabled === true;

export const saveListen = async (store: FeatureContext, { enabled }: { enabled: boolean }) => {
  await listen.write(store, (doc) => {
    doc.enabled = enabled;
  });

  return readListen(store);
};
