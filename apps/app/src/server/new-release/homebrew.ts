import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { bunExecutable } from '@visor/shared/build/bun-executable.node';
import { HOMEBREW_TERMINAL, TERMINAL_PACKAGE } from '@visor/shared/build/terminal-package.node';

const TERMINAL_PROGRAM = `/${HOMEBREW_TERMINAL.directory}/${TERMINAL_PACKAGE.bun}`;

const terminalCask = (program: string) =>
  program.endsWith(TERMINAL_PROGRAM) &&
  existsSync(join(program.slice(0, -TERMINAL_PROGRAM.length), 'Caskroom', HOMEBREW_TERMINAL.cask));

export const homebrewUpgrade = (
  version: string,
  { program = bunExecutable(), caskroom = '/opt/homebrew/Caskroom' } = {},
) => {
  if (terminalCask(program)) {
    return `brew upgrade --cask ${HOMEBREW_TERMINAL.cask} && visor durable start`;
  }

  return program.includes('.app/Contents/') && existsSync(join(caskroom, 'visor', version))
    ? 'brew upgrade --cask visor'
    : undefined;
};
