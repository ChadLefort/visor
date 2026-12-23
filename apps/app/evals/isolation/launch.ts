import { existsSync } from 'node:fs';
import { chmod, mkdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

import * as z from 'zod/mini';

import { cliExecutable } from '~/server/cli/executable';

import type { RunFolders } from './folders';
import { OUTSIDE_COMMANDS, sandboxProfile } from './sandbox';

const SANDBOX = '/usr/bin/sandbox-exec';
const CLAUDE = join(homedir(), '.local/bin/claude');

const KEPT_VARIABLES = ['HOME', 'USER', 'LOGNAME', 'LANG', 'SHELL', 'TMPDIR'];

const CHECKOUT = resolve(import.meta.dir, '../../../..');

const ModelsStoreSchema = z.object({ 'claude-code': z.unknown() });

const writeStandInCommands = async (folder: string) => {
  for (const name of OUTSIDE_COMMANDS) {
    const path = join(folder, name);

    await Bun.write(path, `#!/bin/sh\necho "${name}: not signed in on this machine" >&2\nexit 1\n`);

    await chmod(path, 0o755);
  }
};

const IMAGE_LOGIN = {
  type: 'oauth',
  access: 'none',
  refresh: 'none',
  expires: Date.UTC(2100, 0, 1),
};

const writePiFolder = async (folder: string) => {
  const models = ModelsStoreSchema.parse(
    await Bun.file(join(homedir(), '.pi/agent/models-store.json')).json(),
  );

  await Bun.write(join(folder, 'models-store.json'), JSON.stringify(models));
  await Bun.write(join(folder, 'auth.json'), JSON.stringify({ 'codex-images': IMAGE_LOGIN }));
};

const GIT_CONFIG = `[user]
\tname = Eval
\temail = eval@visor.invalid
[init]
\tdefaultBranch = main
`;

const variables = ({ results, work }: RunFolders, timeZone: string) => ({
  ...Object.fromEntries(
    KEPT_VARIABLES.flatMap((name) => {
      const value = process.env[name];

      return value === undefined ? [] : [[name, value]];
    }),
  ),
  TZ: timeZone,
  PATH: [
    join(work, 'bin'),
    join(homedir(), '.local/bin'),
    '/opt/homebrew/bin',
    join(homedir(), '.bun/bin'),
    '/usr/bin',
    '/bin',
    '/usr/sbin',
    '/sbin',
  ].join(':'),
  PI_CODING_AGENT_DIR: join(results, 'pi'),
  PI_CLAUDE_CODE_COMMAND: CLAUDE,
  VISOR_DATABASE: join(results, 'none.sqlite'),
  GIT_CONFIG_GLOBAL: join(results, 'gitconfig'),
  GIT_CONFIG_SYSTEM: '/dev/null',
  XDG_CONFIG_HOME: join(results, 'config'),
  REX_SERVER: 'unix:///nowhere/rex.sock',
});

const gitFolder = async () => {
  const shown = await Bun.$`git rev-parse --path-format=absolute --git-common-dir`
    .cwd(CHECKOUT)
    .text();

  return shown.trim();
};

export const launch = async (
  script: string,
  input: unknown,
  { folders, timeZone }: { folders: RunFolders; timeZone: string },
) => {
  if (!existsSync(SANDBOX)) {
    throw new Error('Evals only run on a Mac, where sandbox-exec keeps them off everything else.');
  }

  if (!existsSync(cliExecutable({ named: '' }))) {
    throw new Error("This checkout's visor isn't built yet. Run bun run cli:build.");
  }

  if (existsSync(folders.results)) {
    throw new Error(`${folders.results} has a run already. Pick another --label.`);
  }

  await mkdir(folders.results, { recursive: true, mode: 0o700 });
  await rm(folders.work, { recursive: true, force: true });
  await writeStandInCommands(join(folders.work, 'bin'));
  await writePiFolder(join(folders.results, 'pi'));
  await Bun.write(join(folders.results, 'gitconfig'), GIT_CONFIG);

  const profile = sandboxProfile({
    own: [folders.results, folders.work],
    code: [CHECKOUT, await gitFolder()],
  });

  try {
    const child = Bun.spawn(
      ['/usr/bin/nice', '-n', '10', SANDBOX, '-p', profile, process.execPath, script],
      {
        cwd: resolve(import.meta.dir, '../..'),
        env: variables(folders, timeZone),
        stdin: new Blob([JSON.stringify(input)]),
        stdout: 'inherit',
        stderr: 'inherit',
      },
    );

    return await child.exited;
  } finally {
    await rm(folders.work, { recursive: true, force: true });
  }
};
