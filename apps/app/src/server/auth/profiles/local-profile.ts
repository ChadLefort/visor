import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, rename } from 'node:fs/promises';

import { isMissing } from '@visor/shared/fs-errors';
import { isLoopbackHost } from '@visor/shared/network';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { eq } from 'drizzle-orm';

import { openOwnedStore } from '~/server/database/owned-store';
import type { OwnedStore } from '~/server/database/owned-store';
import { account, owner, secrets, user } from '~/server/database/schema';
import { createSqliteFacade } from '~/server/database/sqlite-facade';
import { privateFilePath, privateStat } from '~/server/files/private-files';
import { initializeSettings } from '~/server/settings/repository';
import { defaultSettings, parseSettings } from '~/server/settings/settings';

import { createAuthEngine } from '../engine';
import { enrollLocalDevice } from '../local-device';
import type { DeviceOptions } from '../local-device';
import { validateLocalOwnerName } from '../policy';
import type { LocalOwnerName } from '../policy';

const validatePasswordlessSettings = (input: SettingsValues = defaultSettings()) => {
  const settings = parseSettings(input);

  if (!isLoopbackHost(new URL(settings.origin).hostname) || !isLoopbackHost(settings.host)) {
    throw new Error('A passwordless owner requires an exact loopback bind and origin.');
  }

  return settings;
};

const startLocalAuth = (store: OwnedStore, origin: string, secret: string, name: LocalOwnerName) =>
  store.access.run(async () => {
    const initialized = createAuthEngine({ store, origin, secret, bootstrap: name });

    await initialized.session(new Headers());

    return initialized;
  });

const createdOwner = (store: OwnedStore, id: string) => {
  const created = store.db
    .select({ id: user.id, username: user.username, name: user.name })
    .from(user)
    .where(eq(user.id, id))
    .get();

  if (!created?.username) throw new Error('Named owner creation did not complete.');

  return { id: created.id, username: created.username, name: created.name };
};

export const hasAccounts = ({ db }: Pick<OwnedStore, 'db'>) =>
  [user, owner, account].some((table) => db.select().from(table).limit(1).get());

const setAsideCredential = async (device: DeviceOptions) => {
  const { uid } = await device.identity();

  try {
    const canonical = await privateFilePath(device.credential, uid);

    await privateStat(canonical, 'file', uid);

    const replaced = `${canonical}.replaced-${randomBytes(16).toString('hex')}`;

    await rename(canonical, replaced);

    return { canonical, replaced };
  } catch (error) {
    if (!isMissing(error)) throw error;

    return undefined;
  }
};

export const initializePasswordlessOwner = async (
  store: OwnedStore,
  input: {
    device: DeviceOptions;
    owner: LocalOwnerName;
    settings?: SettingsValues;
  },
) => {
  const name = validateLocalOwnerName(input.owner);
  const settings = validatePasswordlessSettings(input.settings);
  const secret = randomBytes(48).toString('base64url');
  const auth = await startLocalAuth(store, settings.origin, secret, name);
  let moved: { canonical: string; replaced: string } | undefined;
  let credential: { remove: () => Promise<void> } | undefined;

  try {
    return await createSqliteFacade(store.connection, store.access).transaction(async () => {
      if (hasAccounts(store)) {
        throw new Error('Existing accounts cannot be claimed by local setup.');
      }

      const result = await auth.bootstrap();

      store.db.insert(owner).values({ singleton: 1, userId: result.id }).run();
      store.db
        .insert(secrets)
        .values({ name: 'betterAuth', value: secret })
        .onConflictDoUpdate({ target: secrets.name, set: { value: secret } })
        .run();
      await initializeSettings(store, settings);
      moved = await setAsideCredential(input.device);
      credential = await enrollLocalDevice(store, result.id, input.device);

      return createdOwner(store, result.id);
    });
  } catch (error) {
    if (credential) await credential.remove();

    if (moved) await rename(moved.replaced, moved.canonical);

    throw error;
  }
};

type BootstrapInput = {
  database: string;
  device: DeviceOptions;
  owner: LocalOwnerName;
  settings?: SettingsValues;
  onCompromised?: () => void;
  allowUpgrade?: boolean;
};

export const openBootstrappedStore = async (input: BootstrapInput) => {
  validateLocalOwnerName(input.owner);
  validatePasswordlessSettings(input.settings);

  const identity = await input.device.identity();
  const database = await privateFilePath(input.database, identity.uid, true);

  const fresh = await open(
    database,
    constants.O_CREAT | constants.O_EXCL | constants.O_RDWR | constants.O_NOFOLLOW,
    0o600,
  );

  const created = await fresh.stat();

  await fresh.close();

  const store = await openOwnedStore({
    database,
    onCompromised: input.onCompromised,
    allowUpgrade: input.allowUpgrade,
  });

  try {
    const current = await lstat(store.path);

    if (created.dev !== current.dev || created.ino !== current.ino) {
      throw new Error('Fresh profile identity changed. Existing profiles cannot be claimed.');
    }

    const principal = await initializePasswordlessOwner(store, input);

    return { store, principal };
  } catch (error) {
    await store.close();
    throw error;
  }
};
