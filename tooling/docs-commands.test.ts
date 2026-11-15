import { expect, test } from 'bun:test';
import { join } from 'node:path';

import * as z from 'zod/mini';

const root = join(import.meta.dir, '..');

const ManifestSchema = z.object({ scripts: z.optional(z.record(z.string(), z.string())) });

const scriptsIn = async (folder: string) =>
  Object.keys(
    ManifestSchema.parse(await Bun.file(join(root, folder, 'package.json')).json()).scripts ?? {},
  );

// What a reader is told to run, in the contributor docs, the agents' notes, the READMEs and the
// published docs.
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

// `bun run name`, or `bun run --cwd folder name`, up to the name's last word character.
const COMMAND = /bun run (?:--cwd (\S+) )?([a-z][\w:-]*\w)/g;

test('finds the pages it checks', () => {
  expect(pages).toContain('AGENTS.md');
  expect(pages.some((page) => page.startsWith('apps/site/src/content/'))).toBe(true);
});

// A command that no longer exists is the first thing a stranger following the docs runs into.
test('every bun run command the docs name is a script', async () => {
  const missing: string[] = [];

  for (const page of pages) {
    const text = await Bun.file(join(root, page)).text();

    for (const [, folder = '.', name = ''] of text.matchAll(COMMAND)) {
      const scripts = await scriptsIn(folder).catch((): string[] => []);

      if (!scripts.includes(name))
        missing.push(`${page}: bun run ${folder === '.' ? '' : `--cwd ${folder} `}${name}`);
    }
  }

  expect(missing).toEqual([]);
});
