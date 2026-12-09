import { lstat, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';

import { lazyOsIdentity } from '../os-identity';
import { prepareLocalProfile } from './prepared-profile';
import { prepareSharedProfile, sharedDeviceCredential } from './shared-profile';

// Explicit database overrides must already be initialized; copied profiles are never enrolled.
export const prepareWebLocalProfile = async (input: {
  database?: string;
  onCompromised?: () => void;
}) => {
  if (!input.database) {
    return prepareSharedProfile({ onCompromised: input.onCompromised });
  }

  const database = resolve(input.database);

  let exists = true;

  try {
    await lstat(database);
  } catch (error) {
    if (!isMissing(error)) throw error;

    exists = false;
  }

  const canonicalDatabase = exists ? await realpath(database) : database;

  const device = {
    credential: sharedDeviceCredential(canonicalDatabase),
    identity: lazyOsIdentity(),
  };

  return prepareLocalProfile({
    database,
    device,
    onCompromised: input.onCompromised,
  });
};
