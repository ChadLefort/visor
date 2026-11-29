import { isAbsolute } from 'node:path';
import { createInterface } from 'node:readline/promises';

import { strictArguments } from '~/server/cli/arguments';
import { privateFilePath } from '~/server/files/private-files';
import { reportCommandFailure } from '~/server/logging/logging';

import { readOsIdentityProvider } from '../os-identity';
import { enrollExistingLocalOwner } from './offline-enrollment';
import { sharedDeviceCredential } from './shared-profile';

const LOCAL_OWNER_USAGE = `Visor private offline owner enrollment

bun src/server/auth/profiles/local-owner.ts --profile /absolute/profile.sqlite --backup /absolute/private/backup.sqlite [options]

--credential /absolute/private/device.json  Device key outside SQLite (default: the shared profile's credentials)
--help                                    No profile, identity or credential access

Trusts this machine as the owner's device for a profile copied from another one. A TTY confirmation is mandatory. Existing accounts are never claimed. The profile is backed up before it opens. No server or browser is started. Never pass passwords or tokens as options.
`;

const OWNER_OPTIONS = {
  profile: { type: 'string' },
  credential: { type: 'string' },
  backup: { type: 'string' },
} as const;

export const parseLocalOwnerArguments = (args: string[]) => {
  if (args.length === 1 && args[0] === '--help') return null;

  const { values } = strictArguments({
    args,
    options: OWNER_OPTIONS,
    invalid: 'Invalid offline owner arguments.',
  });

  if (Object.values(values).some((value) => value.length > 4096)) {
    throw new Error('Invalid offline owner arguments.');
  }

  const { profile, backup, credential } = values;

  if (!profile || !backup) throw new Error('Choose an explicit profile and backup destination.');

  return { profile, backup, credential };
};

const enroll = async (
  args: NonNullable<ReturnType<typeof parseLocalOwnerArguments>>,
  authorize: () => Promise<boolean>,
) => {
  const uid = process.getuid?.();

  if (uid === undefined) throw new Error('OS owner is unavailable.');

  if (!isAbsolute(args.profile)) throw new Error('An absolute profile is required.');

  const identity = await readOsIdentityProvider();
  const canonical = await privateFilePath(args.profile, uid);

  const device = {
    credential: args.credential ?? sharedDeviceCredential(canonical),
    identity,
  };

  await enrollExistingLocalOwner({ database: canonical, backup: args.backup, device, authorize });
  console.log('Private local owner operation completed. No server was started.');
};

const main = async () => {
  const args = parseLocalOwnerArguments(process.argv.slice(2));

  if (!args) {
    console.log(LOCAL_OWNER_USAGE);

    return;
  }

  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Offline authorization requires a private TTY.');
  }

  const prompt = createInterface({ input: process.stdin, output: process.stdout });

  const authorize = async () =>
    (await prompt.question(
      'Type ENROLL THIS DEVICE to authorize this explicit private operation: ',
    )) === 'ENROLL THIS DEVICE';

  try {
    await enroll(args, authorize);
  } finally {
    prompt.close();
  }
};

if (import.meta.main) {
  void main().catch((error: unknown) =>
    reportCommandFailure(
      'local-owner',
      'Private local owner operation failed. Check the documented flags and private profile ownership; no server was started.',
      error,
    ),
  );
}
