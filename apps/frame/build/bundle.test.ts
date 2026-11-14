import { afterAll, beforeAll, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BUDGETS, buildFrame, measureBuild } from './bundle';
import { cssViolations, jsViolations } from './compat';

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

  for (const path of [...measured.scripts, ...measured.styles])
    expect(path).toMatch(/^assets\/[\w-]+-[\w-]{8}\.(?:js|css)$/);

  expect(html).not.toMatch(/https?:\/\//);
  expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  expect(await Bun.file(join(outDir, 'Roboto-OFL.txt')).exists()).toBe(true);
});

it("ships no CSS or JS the frame can't use", async () => {
  for (const path of measured.styles)
    expect({ path, found: cssViolations(await Bun.file(join(outDir, path)).text()) }).toEqual({
      path,
      found: [],
    });

  for (const path of measured.scripts)
    expect({ path, found: jsViolations(await Bun.file(join(outDir, path)).text()) }).toEqual({
      path,
      found: [],
    });
});

it("keeps the initial JS and the CSS within the frame's budgets", () => {
  expect(measured.initialJs).toBeLessThanOrEqual(BUDGETS.initialJs);
  expect(measured.css).toBeLessThanOrEqual(BUDGETS.css);
});
