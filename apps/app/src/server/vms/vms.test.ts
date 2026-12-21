import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { createVms } from './vms';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fakeCli = async (desktop: boolean) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'vm-desktop-')));
  const folder = join(root, 'vm');
  const binary = join(root, 'visor');
  const starts = join(root, 'starts');

  const vm = {
    name: 'devvm-vm-1a2b',
    folder,
    running: true,
    clone: false,
    network: 'allowlist',
    image: desktop ? 'desktop' : 'base',
    desktop,
  };

  const reply = (result: unknown) => singleQuote(JSON.stringify({ ok: true, result }));

  await Bun.write(
    binary,
    [
      '#!/bin/sh',
      'case "$2" in',
      `  list) cat > /dev/null; printf '%s\\n' ${reply([vm])} ;;`,
      `  stop) cat > /dev/null; printf '%s\\n' ${reply({ stopped: true })} ;;`,
      `  desktop) echo started >> ${singleQuote(starts)}`,
      `    printf '%s\\n' ${reply({ host: '127.0.0.1', port: 5901, password: 'abcdefgh' })}`,
      '    exec cat > /dev/null ;;',
      'esac',
      '',
    ].join('\n'),
  );
  await chmod(binary, 0o755);

  const named = process.env.VISOR_CLI_PATH;

  process.env.VISOR_CLI_PATH = binary;
  cleanup.push(async () => {
    if (named === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = named;

    await rm(root, { recursive: true, force: true });
  });

  const started = async () =>
    (await readFile(starts, 'utf8').catch(() => '')).split('\n').filter(Boolean).length;

  return { vms: createVms(root), folder, started };
};

test("a VM's desktop starts one relay for every caller, and a new one once the VM stops", async () => {
  const { vms, folder, started } = await fakeCli(true);
  const [first, second] = await Promise.all([vms.desktop(folder), vms.desktop(folder)]);

  expect(first).toEqual({ host: '127.0.0.1', port: 5901, password: 'abcdefgh' });
  expect(second).toEqual(first);
  expect(await started()).toBe(1);

  await vms.act('stop', folder);
  await vms.desktop(folder);

  expect(await started()).toBe(2);

  await vms.act('stop', folder);
});

test('a VM without the desktop layer is refused without starting a relay', async () => {
  const { vms, folder, started } = await fakeCli(false);

  await expect(vms.desktop(folder)).rejects.toThrow('devvm layer add desktop');
  expect(await started()).toBe(0);
});
