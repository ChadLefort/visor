import { findCommand } from '~/server/processes/search-path';
import type { CommandLookup } from '~/server/processes/search-path';

export const resolveEditorBinary = async (binary: string, lookup: CommandLookup = {}) => {
  if (binary.startsWith('/')) return binary;

  const found = await findCommand(binary, lookup);

  if (found) return found;

  throw new Error(
    `Could not find ${binary}. Install the app or its CLI on this computer, then try again.`,
  );
};
