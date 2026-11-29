import { mkdir, realpath } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { hashKey } from '~/server/auth/key-hash';
import type { LocalIdentity } from '~/server/auth/local-device';
import { readOsIdentityProvider } from '~/server/auth/os-identity';
import { localUsername } from '~/server/auth/policy';
import { prepareLocalProfile } from '~/server/auth/profiles/prepared-profile';
import { privateFilePath, privateStat } from '~/server/files/private-files';
import { defaultSettings } from '~/server/settings/settings';

export const prepareDesktopProfile = async (
  input: { profilePath: string; onCompromised: () => void },
  platform: {
    identity?: () => Promise<LocalIdentity>;
    owner?: () => { username: string; name: string };
  } = {},
) => {
  if (!isAbsolute(input.profilePath) || /\p{Cc}/u.test(input.profilePath)) {
    throw new Error('Desktop requires an explicit absolute private profile directory.');
  }

  const uid = process.getuid?.();

  if (uid === undefined) throw new Error('Desktop requires an OS filesystem owner.');

  await mkdir(input.profilePath, { recursive: true, mode: 0o700 });
  await privateStat(input.profilePath, 'directory', uid);

  const root = await realpath(input.profilePath);
  const database = await privateFilePath(join(root, 'profiles/local.sqlite'), uid, true);
  let identity: ReturnType<typeof readOsIdentityProvider> | undefined;

  return prepareLocalProfile({
    database,
    device: {
      credential: join(root, 'devices', `${hashKey(database)}.json`),
      identity:
        platform.identity ?? (async () => (await (identity ??= readOsIdentityProvider()))()),
    },
    freshOwner: (
      platform.owner ??
      (() => {
        const { username } = userInfo();

        return { username: localUsername(username), name: username };
      })
    )(),
    initialSettings: {
      ...defaultSettings(),
      port: 4312,
      origin: 'http://127.0.0.1:4312',
    },
    onCompromised: input.onCompromised,
  });
};
