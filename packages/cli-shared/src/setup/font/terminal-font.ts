import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { runCapture } from '@visor/cli-shared/process/shell';

import bold from './JetBrainsMonoNerdFontMono-Bold.ttf' with { type: 'file' };
import regular from './JetBrainsMonoNerdFontMono-Regular.ttf' with { type: 'file' };

const FILES = {
  'JetBrainsMonoNerdFontMono-Regular.ttf': regular,
  'JetBrainsMonoNerdFontMono-Bold.ttf': bold,
};

const NAME = 'JetBrainsMonoNFM-Regular';
const NERD_FONT = /NF|Nerd/;
const FONT = 'font name of current settings of front window';

const TRIES = 10;
const BETWEEN_TRIES_MS = 500;

const tellTerminal = async (what: string) => {
  const { exitCode, stdout } = await runCapture('osascript', [
    '-e',
    `tell application "Terminal" to ${what}`,
  ]);

  return exitCode === 0 ? stdout.trim() : undefined;
};

const install = async () => {
  const fonts = join(homedir(), 'Library/Fonts');

  for (const [name, path] of Object.entries(FILES)) {
    const target = join(fonts, name);

    if (!existsSync(target)) await Bun.write(target, Bun.file(path));
  }
};

// oxlint-disable-next-line visor/comments -- Terminal draws only some icons from a font that is installed but not chosen
/** Apple's Terminal, which draws an icon only when the font it's set to has it. */
export const terminalFont = {
  lacksIcons: async () => {
    const font = await tellTerminal(`get ${FONT}`);

    return font !== undefined && !NERD_FONT.test(font);
  },
  useNerdFont: async () => {
    await install();

    // oxlint-disable-next-line visor/comments -- measured on macOS 27.3, half a second to a second after the copy
    // macOS takes a moment to list a new font, and until then Terminal keeps the old one.
    for (let tries = 0; tries < TRIES; tries += 1) {
      await tellTerminal(`set ${FONT} to "${NAME}"`);

      if ((await tellTerminal(`get ${FONT}`)) === NAME) return;

      await sleep(BETWEEN_TRIES_MS);
    }

    throw new Error('Choose JetBrainsMono Nerd Font Mono in Terminal, Settings, Profiles.');
  },
};
