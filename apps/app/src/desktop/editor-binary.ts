import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { absoluteDirectories, installDirectories } from '~/server/setup/search-path';

const APP_CLIS: Readonly<Record<string, string | undefined>> = {
  code: 'Visual Studio Code.app/Contents/Resources/app/bin/code',
  zed: 'Zed.app/Contents/MacOS/cli',
  MultiplexerLinks: 'Multiplexer Links.app/Contents/MacOS/MultiplexerLinks',
};

const executable = (path: string) =>
  access(path, constants.X_OK).then(
    () => true,
    () => false,
  );

type BinaryDiscovery = {
  home?: string;
  path?: string;
  executable?: (path: string) => Promise<boolean>;
};

export const resolveEditorBinary = async (
  binary: string,
  {
    home = homedir(),
    path = process.env.PATH ?? '',
    executable: exists = executable,
  }: BinaryDiscovery = {},
) => {
  if (binary.startsWith('/')) return binary;

  const candidates = [...installDirectories(home), ...absoluteDirectories(path)].map((directory) =>
    join(directory, binary),
  );

  const bundle = APP_CLIS[binary];

  if (bundle) candidates.push(join(home, 'Applications', bundle), join('/Applications', bundle));

  for (const candidate of candidates) {
    if (await exists(candidate)) return candidate;
  }

  throw new Error(
    `Could not find ${binary}. Install the app or its CLI on this computer, then try again.`,
  );
};
