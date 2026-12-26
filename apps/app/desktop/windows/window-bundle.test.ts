import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const APP = resolve(import.meta.dir, '../..');
const SERVER_FILES = ['src/server/settings/machine-settings.ts'];

const external = /^electrobun(?:\/|$)/;

test('the Windows window holds no backend, macOS or Linux code, and needs nothing beside it', async () => {
  const outdir = await mkdtemp(join(tmpdir(), 'visor-windows-bundle-'));

  try {
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, 'main.ts')],
      outdir,
      target: 'bun',
      metafile: true,
      plugins: [
        {
          name: 'external-electrobun',
          setup: (build) => {
            build.onResolve({ filter: external }, ({ path }) => ({ path, external: true }));
          },
        },
      ],
    });

    expect(result.success).toBe(true);

    const inputs = Object.keys(result.metafile?.inputs ?? {}).map((input) =>
      resolve(input).replace(`${APP}${sep}`, ''),
    );

    expect(inputs).toContain('desktop/windows/setup/flow.ts');
    expect(inputs.filter((input) => input.startsWith('src/server/'))).toEqual(SERVER_FILES);
    expect(
      inputs.filter(
        (input) => input.startsWith('desktop/') && !input.startsWith('desktop/windows/'),
      ),
    ).toEqual([]);

    const imported = Object.values(result.metafile?.outputs ?? {}).flatMap(({ imports }) =>
      imports.map(({ path }) => path),
    );

    expect(
      imported.filter(
        (path) => path !== 'bun' && !path.startsWith('node:') && !external.test(path),
      ),
    ).toEqual([]);
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
});
