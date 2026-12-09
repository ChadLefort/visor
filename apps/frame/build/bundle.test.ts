import { afterAll, beforeAll, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildFrame } from './bundle';
import { cssViolations, jsViolations } from './compat';
import { measureBuild } from './measure';

const BUDGETS = { initialJs: 100 * 1024, initialCss: 5 * 1024 } as const;

let outDir = '';
let measured: Awaited<ReturnType<typeof measureBuild>>;

beforeAll(async () => {
  outDir = await mkdtemp(join(tmpdir(), 'visor-frame-build-'));
  await buildFrame(outDir);
  measured = await measureBuild(outDir);
}, 120_000);

afterAll(() => rm(outDir, { recursive: true, force: true }));

it('builds a page at /frame/ with hashed assets the WebView can cache for good', async () => {
  const html = await Bun.file(join(outDir, 'index.html')).text();

  expect(measured.initial.length).toBeGreaterThan(0);

  for (const path of [...measured.scripts, ...measured.styles]) {
    expect(path).toMatch(/^assets\/[\w-]+-[\w-]{8}\.(?:js|css)$/);
  }

  expect(html).not.toMatch(/https?:\/\//);
  expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  expect(await Bun.file(join(outDir, 'Roboto-OFL.txt')).exists()).toBe(true);
});

it("ships no CSS or JS the frame can't use", async () => {
  for (const path of measured.styles) {
    expect({ path, found: cssViolations(await Bun.file(join(outDir, path)).text()) }).toEqual({
      path,
      found: [],
    });
  }

  for (const path of measured.scripts) {
    expect({ path, found: jsViolations(await Bun.file(join(outDir, path)).text()) }).toEqual({
      path,
      found: [],
    });
  }
});

// The runner's NODE_ENV is `test`; the page is still the one a release ships.
it('builds for production under a test runner, with no development JSX or paths from this machine', async () => {
  for (const path of measured.scripts) {
    const script = await Bun.file(join(outDir, path)).text();

    expect({ path, development: script.includes('jsxDEV') }).toEqual({ path, development: false });
    expect({ path, local: script.includes(import.meta.dir.split('/apps/')[0] ?? '') }).toEqual({
      path,
      local: false,
    });
  }

  expect(process.env.NODE_ENV).toBe('test');
});

it("keeps the initial JS and CSS within the frame's budgets", () => {
  expect(measured.initialJs).toBeLessThanOrEqual(BUDGETS.initialJs);
  expect(measured.initialCss).toBeLessThanOrEqual(BUDGETS.initialCss);
});
