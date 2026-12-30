import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { noProjectFiles } from '~/server/project-files/project-files.fixture';

import { putDevvmOnPath } from './devvm.fixture';
import { createVms } from './vms';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const vmsWithSilentCli = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'vms-')));
  const binary = join(root, 'visor');

  await Bun.write(binary, '#!/bin/sh\n');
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

  return createVms({
    projectFiles: noProjectFiles,
    tickets: { grantOf: async () => undefined },
    chatInVm: async () => undefined,
    wake: async () => {},
    deleteVm: async () => ({ removed: true }),
  });
};

test("a visor that can't answer about VMs says so instead of failing on its output", async () => {
  const vms = await vmsWithSilentCli();

  await expect(vms.list()).rejects.toThrow("didn't answer about VMs");
});
