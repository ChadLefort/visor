import { join } from 'node:path';

import { findCommand } from '~/server/processes/search-path';
import type { CommandLookup } from '~/server/processes/search-path';
import { homeDirectory } from '~/server/runtime/home';

const APP_CLIS: Readonly<Record<string, string | undefined>> = {
  code: 'Visual Studio Code.app/Contents/Resources/app/bin/code',
  zed: 'Zed.app/Contents/MacOS/cli',
  MultiplexerLinks: 'Multiplexer Links.app/Contents/MacOS/MultiplexerLinks',
};

export const resolveEditorBinary = async (binary: string, lookup: CommandLookup = {}) => {
  if (binary.startsWith('/')) return binary;

  const home = lookup.home ?? homeDirectory();
  const bundle = APP_CLIS[binary];
  const bundles = bundle ? [join(home, 'Applications', bundle), join('/Applications', bundle)] : [];
  const found = await findCommand(binary, { ...lookup, home }, bundles);

  if (found) return found;

  throw new Error(
    `Could not find ${binary}. Install the app or its CLI on this computer, then try again.`,
  );
};
