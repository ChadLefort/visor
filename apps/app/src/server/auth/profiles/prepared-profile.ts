import { lstat } from 'node:fs/promises';

import { isMissing } from '@visor/shared/fs-errors';
import type { SettingsValues } from '@visor/shared/settings/settings';

import { openOwnedStore } from '~/server/database/owned-store';
import { createSettingsRepository } from '~/server/settings/repository';
import { parseSettings } from '~/server/settings/settings';

import type { DeviceOptions } from '../local-device';
import type { LocalOwnerName } from '../policy';
import { assertSafeBinding, openProfileAuthentication } from '../service';
import { hasAccounts, initializePasswordlessOwner, openBootstrappedStore } from './local-profile';

type LocalProfileInput = {
  database: string;
  device?: DeviceOptions;
  freshOwner?: LocalOwnerName;
  initialSettings?: SettingsValues;
  onCompromised?: () => void;
  allowUpgrade?: boolean;
};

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
  await using opening = new AsyncDisposableStack();
  const store = await openLocalStore(input);

  opening.defer(() => store.close());

  if (input.freshOwner && input.device && !hasAccounts(store)) {
    await initializePasswordlessOwner(store, {
      device: input.device,
      owner: input.freshOwner,
      settings: input.initialSettings,
    });
  }

  const settings = await createSettingsRepository(store);

  opening.defer(() => settings.close());

  const configuration = {
    ...parseSettings((await settings.read()).settings),
    database: store.path,
  };

  const auth = await openProfileAuthentication(store, configuration.origin, {
    device: input.device,
  });

  opening.defer(() => auth.close());

  const metadata = await auth.metadata();

  if (!metadata.passwordConfigured && metadata.localTrust !== 'enabled') {
    throw new Error(
      'This profile has no password and does not trust this computer. Set one with visor auth reset-password.',
    );
  }

  assertSafeBinding(configuration, metadata);

  const opened = opening.move();
  let closing: Promise<void> | undefined;

  return {
    store,
    settings,
    configuration,
    auth,
    metadata,
    close: () => (closing ??= opened.disposeAsync()),
  };
};

export type PreparedLocalProfile = Awaited<ReturnType<typeof prepareLocalProfile>>;
