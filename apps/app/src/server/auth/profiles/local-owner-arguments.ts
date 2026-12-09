import { strictArguments } from '~/server/cli/arguments';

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
