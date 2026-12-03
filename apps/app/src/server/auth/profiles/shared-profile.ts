import { mkdir, realpath } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/build/desktop-runtime';

import { BACKEND_PORT } from '~/lib/ports.server';
import { hashKey } from '~/server/auth/key-hash';
import { sharedProfilePaths } from '~/server/database/profile-paths';
import { privateFilePath, privateStat } from '~/server/files/private-files';
import { defaultSettings } from '~/server/settings/settings';

import type { LocalIdentity } from '../local-device';
import { readOsIdentityProvider } from '../os-identity';
import { localUsername } from '../policy';
import { prepareLocalProfile } from './prepared-profile';

const deviceCredentialPath = (credentials: string, canonicalDatabase: string) =>
  join(credentials, `${hashKey(canonicalDatabase)}.json`);

// oxlint-disable-next-line visor/comments
// Every profile on this machine keeps its device key in the shared profile's credentials directory.
export const sharedDeviceCredential = (canonicalDatabase: string) =>
  deviceCredentialPath(sharedProfilePaths().credentials, canonicalDatabase);

// oxlint-disable-next-line visor/comments
// The profile's private directory and its credentials directory, owned by this user and nobody else.
const privateProfileRoot = async (path: string) => {
  if (!isAbsolute(path) || /\p{Cc}/u.test(path)) {
    throw new Error('Shared profiles require an absolute private directory.');
  }

  const uid = process.getuid?.();

  if (uid === undefined) {
    throw new Error('Shared profiles require an OS filesystem owner.');
  }

  await mkdir(path, { recursive: true, mode: 0o700 });
  await privateStat(path, 'directory', uid);

  const root = await realpath(path);
  const credentials = join(root, 'credentials');

  await mkdir(credentials, { recursive: true, mode: 0o700 });
  await privateStat(credentials, 'directory', uid);

  return { root, credentials, uid };
};

const osOwner = () => {
  const { username } = userInfo();

  return { username: localUsername(username), name: username };
};

export const prepareSharedProfile = async (
  input: {
    root?: string;
    port?: number;
    onCompromised?: () => void;
    onLocalRevoked?: () => void;
  } = {},
  platform: {
    identity?: () => Promise<LocalIdentity>;
    owner?: () => { username: string; name: string };
  } = {},
) => {
  const { root, credentials, uid } = await privateProfileRoot(
    input.root ?? sharedProfilePaths().root,
  );

  const database = await privateFilePath(join(root, PROFILE_DATABASE), uid);
  let identity: ReturnType<typeof readOsIdentityProvider> | undefined;

  return prepareLocalProfile({
    database,
    device: {
      credential: deviceCredentialPath(credentials, database),
      identity:
        platform.identity ?? (async () => (await (identity ??= readOsIdentityProvider()))()),
    },
    freshOwner: (platform.owner ?? osOwner)(),
    initialSettings: {
      ...defaultSettings(),
      port: input.port ?? BACKEND_PORT,
      origin: `http://127.0.0.1:${input.port ?? BACKEND_PORT}`,
      setupComplete: false,
    },
    onCompromised: input.onCompromised,
    onLocalRevoked: input.onLocalRevoked,
  });
};
