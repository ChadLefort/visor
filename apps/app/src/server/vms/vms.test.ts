import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { noProjectFiles } from '~/server/project-files/project-files.fixture';

import { putDevvmOnPath } from './devvm.fixture';
import { createVms } from './vms';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fakeCli = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'vm-desktop-')));
  const folder = join(root, 'vm');
  const binary = join(root, 'visor');
  const starts = join(root, 'starts');
  const refusing = join(root, 'refusing');

  const reply = (result: unknown) => singleQuote(JSON.stringify({ ok: true, result }));

  await Bun.write(
    binary,
    [
      '#!/bin/sh',
      'case "$2" in',
      `  stop) cat > /dev/null; printf '%s\\n' ${reply({ stopped: true })} ;;`,
      `  desktop) echo started >> ${singleQuote(starts)}`,
      `    if [ -e ${singleQuote(refusing)} ]; then`,
      `      printf '%s\\n' ${singleQuote(JSON.stringify({ ok: false, error: 'No desktop yet.' }))}`,
      '      exit 1',
      '    fi',
      `    printf '%s\\n' ${reply({ host: '127.0.0.1', port: 5901, password: 'abcdefgh' })}`,
      '    exec cat > /dev/null ;;',
      'esac',
      '',
    ].join('\n'),
  );
  await chmod(binary, 0o755);

  const { PATH, VISOR_CLI_PATH: named } = process.env;

  process.env.VISOR_CLI_PATH = binary;
  await putDevvmOnPath(root);
  cleanup.push(async () => {
    process.env.PATH = PATH;

    if (named === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = named;

    await rm(root, { recursive: true, force: true });
  });

  const started = async () =>
    (await readFile(starts, 'utf8').catch(() => '')).split('\n').filter(Boolean).length;

  return {
    vms: createVms({
      projectFiles: noProjectFiles,
      tickets: { grantOf: async () => undefined },
      chatInVm: async () => undefined,
      wake: async () => {},
      deleteVm: async () => ({ removed: true }),
    }),
    folder,
    refusing,
    started,
  };
};

test("a VM's desktop starts one relay for every caller, and a new one once the VM stops", async () => {
  const { vms, folder, started } = await fakeCli();
  const [first, second] = await Promise.all([vms.desktop(folder), vms.desktop(folder)]);

  expect(first).toEqual({ host: '127.0.0.1', port: 5901, password: 'abcdefgh' });
  expect(second).toEqual(first);
  expect(await started()).toBe(1);

  await vms.act('stop', folder);
  await vms.desktop(folder);

  expect(await started()).toBe(2);

  await vms.act('stop', folder);
});

test('a desktop the CLI refuses says why, and the next open tries again', async () => {
  const { vms, folder, refusing } = await fakeCli();

  await Bun.write(refusing, '');
  await expect(vms.desktop(folder)).rejects.toThrow('No desktop yet.');

  await rm(refusing);
  expect(await vms.desktop(folder)).toMatchObject({ port: 5901 });

  await vms.act('stop', folder);
});

test("a visor that can't answer about VMs says so instead of failing on its output", async () => {
  const { vms } = await fakeCli();

  await expect(vms.list()).rejects.toThrow("didn't answer about VMs");
});
