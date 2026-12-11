import { lstat } from 'node:fs/promises';

import { isMissing } from '@visor/shared/fs-errors';
import type { SettingsValues } from '@visor/shared/settings/settings';

import { openOwnedStore } from '~/server/database/owned-store';
import { createSettingsRepository } from '~/server/settings/repository';
import { parseSettings } from '~/server/settings/settings';

import type { DeviceOptions } from '../local-device';
import type { LocalOwnerName } from '../policy';
import { assertSafeBinding, openProfileAuthentication } from '../service';
import { openBootstrappedStore } from './local-profile';

type LocalProfileInput = {
  database: string;
  device?: DeviceOptions;
  freshOwner?: LocalOwnerName;
  initialSettings?: SettingsValues;
  onCompromised?: () => void;
  allowUpgrade?: boolean;
};

// A first run creates the profile, which needs the OS owner and where the device proof goes.
const openLocalStore = async (input: LocalProfileInput) => {
  try {
    await lstat(input.database);
  } catch (error) {
    if (!isMissing(error)) throw error;

    if (!input.freshOwner || !input.device) {
      throw new Error(
        'Fresh local setup requires the explicit OS owner and private device credential location.',
        { cause: error },
      );
    }

    const { store } = await openBootstrappedStore({
      database: input.database,
      device: input.device,
      owner: input.freshOwner,
      settings: input.initialSettings,
      onCompromised: input.onCompromised,
      allowUpgrade: input.allowUpgrade,
    });

    return store;
  }

  return openOwnedStore({
    database: input.database,
    onCompromised: input.onCompromised,
    allowUpgrade: input.allowUpgrade,
  });
};

export const prepareLocalProfile = async (input: LocalProfileInput) => {
  const store = await openLocalStore(input);

  try {
    const settings = await createSettingsRepository(store);

    const configuration = {
      ...parseSettings((await settings.read()).settings),
      database: store.path,
    };

    const auth = await openProfileAuthentication(store, configuration.origin, {
      device: input.device,
    });

    const metadata = await auth.metadata();

    if (!metadata.passwordConfigured && metadata.localTrust !== 'enabled') {
      throw new Error('This passwordless profile requires explicit offline device recovery.');
    }

    assertSafeBinding(configuration, metadata);

    return {
      store,
      settings,
      configuration,
      auth,
      metadata,
      close: async () => {
        settings.close();
        auth.close();
        await store.close();
      },
    };
  } catch (error) {
    await store.close();
    throw error;
  }
};

export type PreparedLocalProfile = Awaited<ReturnType<typeof prepareLocalProfile>>;
