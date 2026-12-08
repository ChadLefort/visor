import { expect, test } from 'bun:test';
import { join } from 'node:path';

import fallow from '../.fallowrc.jsonc';

const root = join(import.meta.dir, '..');

// The packages' entries; the app's are duplicate names kept on purpose.
const surface: { file: string; exports: string[] }[] = fallow.ignoreExports.filter(
  ({ file }: { file: string }) => file.startsWith('packages/'),
);

const exportsName = (source: string, name: string) =>
  new RegExp(
    `export\\s+(?:declare\\s+)?(?:async\\s+)?(?:const|let|function\\*?|class|type|interface|enum)\\s+${name}\\b`,
  ).test(source) ||
  [...source.matchAll(/export\s+(?:type\s+)?\{([^}]*)\}/g)].some(([, list = '']) =>
    list.split(',').some(
      (item) =>
        item
          .trim()
          .split(/\s+as\s+/)
          .at(-1) === name,
    ),
  );

test.each([
  'apps/app/src/test-setup.ts',
  'apps/cli/bin/visor-wrapper.sh',
  'apps/cli/tooling/build.ts',
])('%s is where outside visors look for it', async (path) => {
  expect(await Bun.file(join(root, path)).exists()).toBe(true);
});

test.each(surface)('$file still exports what outside visors import', async ({ file, exports }) => {
  const source = await Bun.file(join(root, file)).text();

  expect(exports.filter((name) => !exportsName(source, name))).toEqual([]);
});
