import { existsSync } from 'node:fs';
import { join } from 'node:path';

const UPGRADE = 'brew upgrade --cask visor';

export const homebrewUpgrade = (
  version: string,
  { program = process.execPath, caskroom = '/opt/homebrew/Caskroom' } = {},
) =>
  program.includes('.app/Contents/') && existsSync(join(caskroom, 'visor', version))
    ? UPGRADE
    : undefined;
