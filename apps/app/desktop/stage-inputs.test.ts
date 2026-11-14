import { expect, test } from 'bun:test';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { API } from 'typescript/async';

import { stageInputs } from './stage-manifest';

test('stages the complete app and desktop TypeScript config inheritance chain', async () => {
  const project = await mkdtemp(join(tmpdir(), 'pi-stage-config-'));
  const source = join(import.meta.dir, '../../..');
  await using api = new API();

  try {
    for (const input of await stageInputs(source)) {
      const path = input.endsWith('.json') ? input : join(input, 'tsconfig.json');

      if (!(await Bun.file(join(source, path)).exists())) continue;

      await mkdir(dirname(join(project, path)), { recursive: true });
      await copyFile(join(source, path), join(project, path));
    }

    for (const directory of ['apps/app/src', 'apps/app/desktop']) {
      await mkdir(join(project, directory), { recursive: true });
      await writeFile(join(project, directory, 'fixture.ts'), 'export {};');
    }

    for (const path of ['apps/app/tsconfig.json', 'apps/app/desktop/tsconfig.json']) {
      const config = await api.parseConfigFile(join(project, path));

      expect(config.errors).toEqual([]);
      expect(config.options.strict).toBe(true);
      expect(config.options.noEmit).toBe(true);
    }
  } finally {
    await rm(project, { recursive: true, force: true });
  }
});
