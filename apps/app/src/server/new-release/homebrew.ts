import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const homebrewUpgrade = (
  version: string,
  { program = process.execPath, caskroom = '/opt/homebrew/Caskroom' } = {},
) => {
  if (program.includes('/Caskroom/visor-cli/')) return 'brew upgrade --cask visor-cli';

  return program.includes('.app/Contents/') && existsSync(join(caskroom, 'visor', version))
    ? 'brew upgrade --cask visor'
    : undefined;
};
