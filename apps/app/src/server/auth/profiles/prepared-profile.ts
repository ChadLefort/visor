import { lstat } from 'node:fs/promises';

import { isMissing } from '@visor/shared/fs-errors';
import type { SettingsValues } from '@visor/shared/settings/settings';

import { openOwnedStore } from '~/server/database/owned-store';
import { createSettingsRepository } from '~/server/settings/repository';
import { parseSettings } from '~/server/settings/settings';

import type { DeviceOptions } from '../local-device';
import type { LocalOwnerName } from '../policy';
import { assertSafeBinding, openProfileAuthentication } from '../service';
import { bootstrapLocalProfile } from './local-profile';

type LocalProfileInput = {
  database: string;
  device?: DeviceOptions;
  freshOwner?: LocalOwnerName;
  initialSettings?: SettingsValues;
  onLocalRevoked?: () => void;
  onCompromised?: () => void;
  allowUpgrade?: boolean;
};

// A first run creates the profile, which needs the OS owner and where the device proof goes.
const ensureLocalProfile = async (input: LocalProfileInput) => {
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

    await bootstrapLocalProfile({
      database: input.database,
      device: input.device,
      owner: input.freshOwner,
      settings: input.initialSettings,
    });
  }
};

export const prepareLocalProfile = async (input: LocalProfileInput) => {
  await ensureLocalProfile(input);

  const store = await openOwnedStore({
    database: input.database,
    onCompromised: input.onCompromised,
    allowUpgrade: input.allowUpgrade,
  });

  try {
    const settings = await createSettingsRepository(store);

    const configuration = {
      ...parseSettings((await settings.read()).settings),
      database: store.path,
    };

    const auth = await openProfileAuthentication(store, configuration.origin, {
      device: input.device,
      onLocalRevoked: input.onLocalRevoked,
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
