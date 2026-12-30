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

// oxlint-disable-next-line visor/comments -- Apple's Terminal draws some icons only when the font it's set to has them, not from one that is just installed
export const terminalFont = {
  lacksIcons: async () => {
    const font = await tellTerminal(`get ${FONT}`);

    return font !== undefined && !NERD_FONT.test(font);
  },
  useNerdFont: async () => {
    await install();

    // oxlint-disable-next-line visor/comments -- macOS lists a new font 0.5 to 1 second after the copy (measured on 27.3), and until then Terminal keeps the old one
    for (let tries = 0; tries < TRIES; tries += 1) {
      await tellTerminal(`set ${FONT} to "${NAME}"`);

      if ((await tellTerminal(`get ${FONT}`)) === NAME) return;

      await sleep(BETWEEN_TRIES_MS);
    }

    throw new Error('Choose JetBrainsMono Nerd Font Mono in Terminal, Settings, Profiles.');
  },
};
