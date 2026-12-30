import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { temporaryDirectories } from '@visor/testing/temporary/temporary.fixture';

import config from '../electrobun.config';

const temporary = temporaryDirectories('visor-window-bundle-');

// The stage's workspace copy links node_modules to the checkout, so a bundled package would carry
// the checkout's path into Bun's source comment.
test("the window's code bundles no installed package", async () => {
  const outdir = await temporary();

  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, '..', config.build.bun.entrypoint)],
    outdir,
    target: 'bun',
    metafile: true,
    external: config.build.bun.external,
    plugins: [
      {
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
});
