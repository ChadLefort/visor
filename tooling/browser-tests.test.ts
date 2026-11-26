import { expect, it } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');

const tracked = (...patterns: string[]) => {
  const listed = Bun.spawnSync(
    ['git', 'ls-files', '--cached', '--others', '--exclude-standard', ...patterns],
    { cwd: root },
  );

  return listed.stdout
    .toString()
    .split('\n')
    .filter((file) => Boolean(file) && existsSync(resolve(root, file)));
};

const PLAYWRIGHT = Bun.resolveSync('@playwright/test', root);

const TRANSPILERS = {
  ts: new Bun.Transpiler({ loader: 'ts' }),
  tsx: new Bun.Transpiler({ loader: 'tsx' }),
};

const local = (file: string) =>
  file.startsWith(`${root}/`) && !file.includes('/node_modules/') && /\.tsx?$/.test(file);

// What a source file loads when it runs, resolved: type-only imports are gone once it's transpiled,
// and a package outside the checkout ends the trace there.
const importsOf = (file: string) => {
  const transpiler = file.endsWith('.tsx') ? TRANSPILERS.tsx : TRANSPILERS.ts;
  const directory = dirname(file);

  return transpiler.scanImports(readFileSync(file, 'utf8')).flatMap(({ path }) => {
    if (path.startsWith('bun:') || path.startsWith('node:')) return [];

    try {
      return [Bun.resolveSync(path, directory)];
    } catch {
      return [];
    }
  });
};

/**
 * Every file that reaches Playwright through any chain of the checkout's own imports, from
 * `starts`. Each file is read once: the graph is walked forward from the starts, then back from
 * Playwright.
 */
const reachingPlaywright = (starts: readonly string[]) => {
  const importers = new Map<string, string[]>();
  const seen = new Set<string>();
  const queue = [...starts];

  for (let file = queue.pop(); file; file = queue.pop()) {
    if (seen.has(file)) continue;

    seen.add(file);

    for (const imported of importsOf(file)) {
      importers.set(imported, [...(importers.get(imported) ?? []), file]);

      if (local(imported) && !seen.has(imported)) queue.push(imported);
    }
  }

  const reaching = new Set<string>();
  const back = [PLAYWRIGHT];

  for (let file = back.pop(); file; file = back.pop())
    for (const importer of importers.get(file) ?? [])
      if (!reaching.has(importer)) {
        reaching.add(importer);
        back.push(importer);
      }

  return reaching;
};

it('keeps Playwright out of bun’s tests, however many imports away', () => {
  const tests = tracked('*.test.ts', '*.test.tsx').map((file) => resolve(root, file));
  const harness = resolve(root, 'packages/testing/src/browser.browser.ts');

  expect(tests.length).toBeGreaterThan(0);

  const reaching = reachingPlaywright([harness, ...tests]);

  expect(reaching.has(harness)).toBe(true);
  expect(tests.filter((file) => reaching.has(file))).toEqual([]);
});

it('names browser tests one way, so none goes unrun and bun’s runner never picks one up', () => {
  const browserTests = tracked('*.browser.ts');

  expect(browserTests.length).toBeGreaterThan(0);
  // The browser config runs `*.browser.ts` only, so a `.tsx` one would never run.
  expect(tracked('*.browser.tsx', '*.browser.js', '*.browser.jsx')).toEqual([]);
  // Bun runs `.test.`, `_test`, `.spec.` and `_spec` files.
  expect(browserTests.filter((file) => /(?:[._]test|[._]spec)\./.test(file))).toEqual([]);
});
