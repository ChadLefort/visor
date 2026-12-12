import { dirname, join } from 'node:path';

import { bunExecutable } from '@visor/shared/build/bun-executable.node';

import { capture } from '~/server/processes/capture';
import { safeEnvironment } from '~/server/processes/environment';

const FORMAT_TIMEOUT_MS = 5000;

// With only what it needs from the environment, since a project's `prettier.config.js` is code.
const runBun = async (args: string[], cwd: string, input?: string) => {
  const { code, stdout } = await capture([bunExecutable(), ...args], {
    cwd,
    env: safeEnvironment(),
    input,
    stderr: 'ignore',
    timeout: FORMAT_TIMEOUT_MS,
  });

  return code === 0 ? stdout : undefined;
};

/**
 * The text as the project's formatter would have it. A project that doesn't say how it's formatted
 * is left alone, since Bun's defaults could rewrite every line of it. So is what can't be formatted,
 * like a language Bun doesn't know or code that doesn't parse yet, which still has to save.
 */
export const formatCodeText = async (directory: string, path: string, text: string) => {
  try {
    const settings = await runBun(['fmt', '--doctor'], dirname(join(directory, path)));

    if (!settings?.startsWith('Using ')) return text;

    const formatted = await runBun(
      ['fmt', `--stdin-filepath=${path}`, '--end-of-line=auto'],
      directory,
      text,
    );

    return formatted || text;
  } catch {
    // Formatting is optional; a formatter failure must preserve the original text.

    return text;
  }
};
