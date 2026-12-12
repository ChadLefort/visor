import { dirname, join } from 'node:path';

import { DESKTOP_RUNTIME } from './desktop-runtime';

export const isCompiled = (main = Bun.main) => main.startsWith('/$bunfs/');

// oxlint-disable-next-line visor/comments -- a compiled Bun executable runs only its own entry, never another script
// A compiled build uses the Bun beside it: the one the app ships, or in a checkout the link its
// build leaves to the Bun that built it.
export const bunExecutable = (main = Bun.main, executable = process.execPath) =>
  isCompiled(main) ? join(dirname(executable), DESKTOP_RUNTIME.helpers.bun) : executable;
