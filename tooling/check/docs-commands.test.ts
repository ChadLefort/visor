import { expect, test } from 'bun:test';
import { join } from 'node:path';

import * as z from 'zod/mini';

const root = join(import.meta.dir, '../..');

const ManifestSchema = z.object({ scripts: z.optional(z.record(z.string(), z.string())) });

const scriptsIn = async (directory: string) =>
  Object.keys(
    ManifestSchema.parse(await Bun.file(join(root, directory, 'package.json')).json()).scripts ??
      {},
  );

const PAGES = [
  'AGENTS.md',
  'README.md',
  'docs/**/*.md',
  '{apps,packages}/*/README.md',
  'apps/site/src/content/**/*.{md,mdx}',
];

const pages = (
  await Promise.all(
    PAGES.map((pattern) => Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: root }))),
  )
)
  .flat()
  .sort();

const COMMAND = /bun run (?:--cwd (\S+) )?([a-z][\w:-]*\w)/g;

test('finds the pages it checks', () => {
  expect(pages).toContain('AGENTS.md');
  expect(pages.some((page) => page.startsWith('apps/site/src/content/'))).toBe(true);
});

test('every bun run command the docs name is a script', async () => {
  const missing: string[] = [];

  for (const page of pages) {
    const text = await Bun.file(join(root, page)).text();

    for (const [, directory = '.', name = ''] of text.matchAll(COMMAND)) {
      const scripts = await scriptsIn(directory).catch((): string[] => []);

      if (!scripts.includes(name)) {
        missing.push(`${page}: bun run ${directory === '.' ? '' : `--cwd ${directory} `}${name}`);
      }
    }
  }

  expect(missing).toEqual([]);
});
