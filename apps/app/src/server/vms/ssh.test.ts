import { describe, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { vmSshCommand } from './ssh';

describe('vmSshCommand', () => {
  test('builds an exec ssh command pointing at devvm ssh_config', () => {
    const command = vmSshCommand('test-chambers-vm');

    expect(command).toContain('exec ssh -F ');
    expect(command).toContain('devvm/ssh_config');
    expect(command).toContain("'test-chambers-vm'");
  });

  test('shell-quotes the vm alias safely', () => {
    const command = vmSshCommand("vm'with'quotes");

    expect(command).toContain(String.raw`'vm'\''with'\''quotes'`);
  });

  test('opens a login shell in the directory it is given', async () => {
    const directory = await realpath(await mkdtemp(join(tmpdir(), "visor-it's-")));
    const shell = join(directory, 'shell');

    try {
      await writeFile(shell, '#!/bin/sh\necho "$1 $PWD"\n', { mode: 0o755 });

      const command = vmSshCommand('test-chambers-vm', directory).replace('exec ssh', 'ssh');
      const ssh = 'ssh() { for last; do :; done; /bin/sh -c "$last"; }';

      const ran = Bun.spawnSync(['/bin/sh', '-c', `${ssh}; ${command}`], {
        cwd: tmpdir(),
        env: { PATH: '/usr/bin:/bin', SHELL: shell },
      });

      expect(ran.stdout.toString()).toBe(`-l ${directory}\n`);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
