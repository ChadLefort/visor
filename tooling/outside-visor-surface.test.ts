import { expect, test } from 'bun:test';
import { join } from 'node:path';

import fallow from '../.fallowrc.jsonc';

const root = join(import.meta.dir, '..');

// The packages' entries; the app's are duplicate names kept on purpose.
const surface: { file: string; exports: string[] }[] = fallow.ignoreExports.filter(
  ({ file }: { file: string }) => file.startsWith('packages/'),
);

/** Whether `source` exports `name`, by declaration or in an export list. */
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

test('the surface outside visors build on stays listed', () => {
  expect(surface.map(({ file }) => file)).toContain('packages/cli-shared/src/cli/visor.ts');
});

// Outside visors load these at run time, by `await import()` or by file path, so they're easy to
// miss when reading their imports.
test('keeps what outside visors load at run time', () => {
  const named = (file: string) => surface.find((entry) => entry.file === file)?.exports ?? [];

  expect(named('packages/cli-shared/src/managed/workspaces/maintenance.ts')).toContain(
    'acquireWorkspaceMaintenance',
  );
  expect(named('packages/cli-shared/src/features/ai-usage/json.ts')).toContain('queryUsageJson');
});

// An outside visor's tests, shell setup and build reach these by path in this checkout.
test.each([
  'apps/app/src/test-setup.ts',
  'apps/cli/bin/visor-wrapper.sh',
  'apps/cli/tooling/build.ts',
])('%s is where outside visors look for it', async (path) => {
  expect(await Bun.file(join(root, path)).exists()).toBe(true);
});

// Removing one breaks a visor built outside this repository, which nothing here would notice.
test.each(surface)('$file still exports what outside visors import', async ({ file, exports }) => {
  const source = await Bun.file(join(root, file)).text();

  expect(exports.filter((name) => !exportsName(source, name))).toEqual([]);
});
