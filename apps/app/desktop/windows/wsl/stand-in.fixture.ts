import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { createWsl } from './command';

export const standInDistro = async (programs: Record<string, string> = {}) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-wsl-'));
  const home = join(root, 'home');
  const bin = join(root, 'bin');
  const holdPid = join(root, 'hold.pid');

  await mkdir(home);
  await mkdir(bin);

  await Promise.all(
    Object.entries(programs).map(([name, body]) =>
      writeFile(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 }),
    ),
  );

  const wsl = createWsl([
    '/bin/sh',
    '-c',
    `user=root
    while [ "$1" != --exec ]; do [ "$1" != --user ] || user=$2; shift; done
    shift
    [ "$1" != cat ] || echo $$ >${singleQuote(holdPid)}
    HOME=${singleQuote(home)} PATH=${singleQuote(bin)}:/usr/bin:/bin STAND_IN_USER=$user exec "$@"`,
    'wsl',
  ]);

  return {
    wsl,
    home,
    root,
    holding: async () => {
      const pid = Number(await Bun.file(holdPid).text());

      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    },
    remove: () => rm(root, { recursive: true, force: true }),
  };
};
