import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import config from '../electrobun.config';

// The stage's workspace copy links node_modules to the checkout, so a bundled package would carry
// the checkout's path into Bun's source comment.
test("the window's code bundles no installed package", async () => {
  const outdir = await mkdtemp(join(tmpdir(), 'visor-window-bundle-'));

  try {
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, '..', config.build.bun.entrypoint)],
      outdir,
      target: 'bun',
      metafile: true,
      external: config.build.bun.external,
      plugins: [
        {
          // Electrobun bundles its own API from the devkit, which needn't be prepared here.
          name: 'external-electrobun',
          setup(build) {
            build.onResolve({ filter: /^electrobun(?:\/|$)/ }, ({ path }) => ({
              path,
              external: true,
            }));
          },
        },
      ],
    });

    expect(result.success).toBe(true);

    const inputs = Object.keys(result.metafile?.inputs ?? {});

    expect(inputs).toContainEqual(expect.stringMatching(/(?:^|\/)desktop\/window-setup\.ts$/));
    expect(inputs).toContainEqual(expect.stringMatching(/(?:^|\/)src\/desktop\/instances\.ts$/));
    expect(inputs.filter((input) => input.includes('node_modules/'))).toEqual([]);
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
});
