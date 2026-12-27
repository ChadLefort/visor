import type { OwnedStore } from '~/server/database/owned-store';
import { createSecretRows } from '~/server/database/secret-rows';

import { parsePushConfig, withoutDevices } from './config';

export const PUSH_ROW = 'push';

export const forgetStoredDevices = async (store: OwnedStore) => {
  const row = createSecretRows(store)(PUSH_ROW);
  const stored = await row.read();

  if (stored !== undefined) await row.write(withoutDevices(parsePushConfig(stored)));
};
