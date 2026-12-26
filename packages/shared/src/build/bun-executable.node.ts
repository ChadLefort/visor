import { dirname, join } from 'node:path';

import { daemonArguments, DESKTOP_RUNTIME } from './desktop-runtime';
import { TERMINAL_PACKAGE } from './terminal-package.node';

const BACKGROUND = `/${TERMINAL_PACKAGE.background}`;

export const isCompiled = (main = Bun.main) => main.startsWith('/$bunfs/');

// oxlint-disable-next-line visor/comments -- a compiled Bun executable runs only its own entry, never another script
// A compiled build uses the Bun beside it: the one the app ships, or in a checkout the link its
// build leaves to the Bun that built it. A terminal download started at login runs as Visor, whose
// folder can't go on a PATH: there, `visor` would find it.
export const bunExecutable = (main = Bun.main, executable = process.execPath) => {
  if (isCompiled(main)) return join(dirname(executable), DESKTOP_RUNTIME.helpers.bun);

  return executable.endsWith(BACKGROUND)
    ? join(executable.slice(0, -BACKGROUND.length), TERMINAL_PACKAGE.bun)
    : executable;
};

// oxlint-disable-next-line visor/comments -- Bun runs a program file without telling it which one
/**
 * The file of the compiled backend `executable` runs: itself in a checkout, and in the app the
 * program in its resources, which is found from the app's Bun.
 */
export const compiledBackend = (executable = process.execPath) =>
  executable.endsWith(`/${DESKTOP_RUNTIME.daemonBinary}`)
    ? executable
    : join(dirname(executable), '../Resources/app', DESKTOP_RUNTIME.daemonProgram);

export const compiledBackendArguments = (executable = process.execPath) =>
  daemonArguments(compiledBackend(executable)) ?? [];
