import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { DESKTOP_RUNTIME } from './desktop-runtime';

export type TerminalPlatform = 'macos-arm64' | 'linux-arm64' | 'linux-x64';

export const terminalPackageName = (version: string, platform: TerminalPlatform) =>
  `Visor-Terminal-${version}-${platform}.tar.gz`;

export const TERMINAL_PACKAGE = {
  directory: 'visor',
  visor: 'visor',
  bun: 'bun',
  // oxlint-disable-next-line visor/comments -- macOS names a login item after its program's file, so this is Bun again; beside `visor` it would be the same file, as Macs ignore case
  background: `bin/${DESKTOP_RUNTIME.helpers.background}`,
  app: 'apps/app',
  build: 'apps/app/build.json',
  backendCli: 'apps/app/src/server/local-backend/cli.ts',
} as const;

// oxlint-disable-next-line visor/comments -- Homebrew's Caskroom folder is named for the version and goes with it, which would strand a backend that starts at login
export const HOMEBREW_TERMINAL = { cask: 'visor-cli', directory: 'lib/visor' } as const;

// oxlint-disable-next-line visor/comments -- the Windows app and the backend it runs in WSL are two programs on two systems
/**
 * Where the Windows app unpacks its Linux builds in a distro, and what lies beside them: a named
 * pipe it reads while Visor runs, where the backend asks it to update, and the files in which it
 * says how much it has downloaded and why it couldn't.
 */
export const WINDOWS_BUILDS = {
  directory: '.local/share/visor-windows',
  requests: '.requests',
  update: 'update',
  failure: '.update-failure',
  progress: '.update-progress',
} as const;

// oxlint-disable-next-line visor/comments -- the unpacked download around `from`: laid out like a checkout, but it records its build and has no Git history or build tools
export const unpackedDownload = (from: string) => {
  for (let root = from; ; root = dirname(root)) {
    if (existsSync(join(root, TERMINAL_PACKAGE.build))) return root;

    if (dirname(root) === root) return undefined;
  }
};
